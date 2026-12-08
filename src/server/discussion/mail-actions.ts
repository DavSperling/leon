import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { type ActionError, actionTool } from '@/lib/actions';
import { linesOf } from '@/lib/fiche-view';
import type { TenantContext } from '@/server/auth/tenant-context';
import { loadMyConnections } from '@/server/connectors/connections';
import type { gmailClient } from '@/server/connectors/gmail/client';
import { newRaw, replyRaw, replySubject } from '@/server/connectors/gmail/reply';
import { ConnectorAuthError, ConnectorHttpError } from '@/server/connectors/http';
import { OAuthRefusedError } from '@/server/connectors/oauth';
import { sources, turns } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import type { AgentTool } from '@/server/llm/llm';
import { gmailOf, outlookOf, signed } from '@/server/portrait/brouillon-depot';
import { readFiche } from '@/server/portrait/fiche';
import { errorCode, given, type Params, safeLine, validParams } from './github-actions';
import type { LiveDeps } from './github-live';
import type { GithubToolDeps } from './github-tool';
import type { ActionRow, Outcome } from './proposed-actions';
import { connected, noConnection, offer, proposes, refusedBy } from './ticket-actions';

// Envoyer un mail ou mettre un fil à la corbeille depuis une discussion, comme depuis l'accueil, par le circuit des
// actions (ticket-actions.ts) et avec ses règles : l'outil ne fait que PROPOSER, la carte montre exactement ce qui part
// (destinataires, objet, texte signé), et seul le clic de l'utilisateur l'exécute, une fois, dans l'heure, avec sa
// propre boîte (gmailOf, outlookOf : branchée par lui, pas en pause). Un fil se désigne par sa source Leon, et seulement
// un fil que sa boîte a relevé : jamais celui d'un collègue.
// - Envoyer : Gmail seulement, en réponse dans un fil (au dernier message ; à son auteur, ou à ses destinataires
//   quand il est d'elle) ou en nouveau mail. Le modèle peut donner les destinataires ; la carte les montre.
// - Supprimer : le fil entier, à la corbeille de Gmail (trente jours) ou dans les Éléments supprimés d'Outlook.
// shortcut: pas d'envoi par Outlook (Mail.Send est déjà accordé) ; à ajouter par Graph (…/reply, sendMail) quand une
// boîte Outlook sert pour de vrai.
// shortcut: un nouveau mail part de la première boîte Gmail branchée ; à choisir quand quelqu'un en branche deux.

export type Mailbox = 'gmail' | 'outlook';
const MAILBOXES: Mailbox[] = ['gmail', 'outlook'];
const LABEL: Record<Mailbox, string> = { gmail: 'Gmail', outlook: 'Outlook' };
type LastMessage = Awaited<ReturnType<ReturnType<typeof gmailClient>['lastMessage']>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Les boîtes que l'utilisateur a branchées lui-même : seules elles ont leurs outils.
export const myMailboxes = (ctx: TenantContext): Promise<Mailbox[]> => connected(ctx, MAILBOXES);

// Un fil que Leon a relevé dans une de ces connexions (celles de l'utilisateur), ou null.
async function myThread(
  ctx: TenantContext,
  sourceId: string,
  box: Mailbox,
  connectionIds: Array<string | null>,
) {
  if (!UUID.test(sourceId)) return null;
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .select({
        externalId: sources.externalId,
        connectionId: sources.connectionId,
        title: sources.title,
      })
      .from(sources)
      .where(and(eq(sources.id, sourceId.toLowerCase()), eq(sources.kind, box))),
  );
  const thread = /^thread:(.+)$/.exec(row?.externalId ?? '')?.[1];
  if (!row?.connectionId || !thread || !connectionIds.includes(row.connectionId)) return null;
  return { thread, connectionId: row.connectionId, title: row.title };
}

// Les messages d'un fil Outlook que Leon a relevés (tours « message:<id> », coupés ou non).
async function outlookMessages(ctx: TenantContext, sourceId: string): Promise<string[]> {
  const rows = await withTenant(ctx, (tx) =>
    tx.select({ externalId: turns.externalId }).from(turns).where(eq(turns.sourceId, sourceId)),
  );
  const ids = rows.flatMap((row) => /^message:([^:#]+)/.exec(row.externalId)?.[1] ?? []);
  return [...new Set(ids)];
}

const NOT_MINE = (label: string) =>
  `Ce fil n’est pas un fil ${label} relevé par une boîte que l’utilisateur a branchée lui-même : rien n’est proposé. Donne l’attribut id d’une <source> ${label} rendue pendant cette réponse.`;
const adresses = (what: string) => z.array(z.string().max(254)).max(10).nullish().describe(what);
const lower = (addresses: string[]) => addresses.map((address) => address.trim().toLowerCase());

const EnvoyerInput = z.object({
  source: z
    .string()
    .max(64)
    .nullish()
    .describe(
      'Le fil auquel répondre : l’attribut id de sa <source>, un fil Gmail rendu pendant cette réponse. Sans lui, un nouveau mail.',
    ),
  a: adresses(
    'Les adresses des destinataires. Pour une réponse, laisse vide : Leon répond à l’auteur du dernier message du fil, ou à ses destinataires si c’est l’utilisateur qui l’a écrit.',
  ),
  cc: adresses('Les adresses en copie, seulement si l’utilisateur en demande.'),
  objet: z
    .string()
    .max(256)
    .nullish()
    .describe(
      'L’objet d’un nouveau mail. Pour une réponse, laisse vide : « Re: » et l’objet du fil.',
    ),
  texte: z
    .string()
    .min(1)
    .max(20_000)
    .describe(
      'Le texte du mail tel qu’il partira, de la salutation à la formule de fin, sans objet ni signature : Leon ajoute la signature de l’utilisateur.',
    ),
});

const SupprimerInput = z.object({
  source: z
    .string()
    .max(64)
    .describe(
      'Le fil à supprimer : l’attribut id de sa <source>, un fil Gmail ou Outlook rendu pendant cette réponse.',
    ),
});

export function mailTools(
  ctx: TenantContext,
  deps: GithubToolDeps,
  boxes: readonly Mailbox[],
): AgentTool[] {
  const envoyer: AgentTool<z.infer<typeof EnvoyerInput>> = {
    name: 'envoyer_mail',
    description: `Propose d’envoyer un mail depuis la boîte Gmail de l’utilisateur : une réponse dans un fil (source), ou un nouveau mail (a et objet). Quand il te demande d’écrire, de préparer ou d’envoyer un mail, passe par cet outil : la carte montre le mail, il l’envoie d’un clic. ${proposes('Gmail')}`,
    input: EnvoyerInput,
    async run(input) {
      const { discussionId } = deps;
      if (!discussionId) return 'Une action ne se propose que dans une discussion.';
      const mine = await loadMyConnections(ctx, 'gmail');
      const [first] = mine;
      if (!first) return noConnection('Gmail');
      let to = lower(input.a ?? []);
      let cc = lower(input.cc ?? []);
      let subject = input.objet?.trim() ?? '';
      let connectionId = first.id;
      let source: string | undefined;
      if (input.source) {
        const thread = await myThread(
          ctx,
          input.source,
          'gmail',
          mine.map((one) => one.id),
        );
        if (!thread) return NOT_MINE('Gmail');
        connectionId = thread.connectionId;
        source = input.source.toLowerCase();
        const connection = mine.find((one) => one.id === connectionId) ?? first;
        let last: LastMessage;
        try {
          const client = await gmailOf(ctx, connectionId, deps);
          if (!client) return refusedBy('Gmail', connection, null);
          last = await client.lastMessage(thread.thread);
        } catch (error) {
          if (error instanceof OAuthRefusedError || error instanceof ConnectorAuthError) {
            return refusedBy('Gmail', connection, error);
          }
          if (error instanceof ConnectorHttpError && error.status === 404) last = null;
          else throw error;
        }
        if (!last) return 'Gmail ne rend plus aucun message de ce fil : rien n’est proposé.';
        if (to.length === 0) {
          // Son dernier message à elle (une relance) : à ses destinataires, sans elle ; sinon, à son auteur.
          const others = (addresses: string[]) => addresses.filter((one) => one !== last.from);
          to = last.sent ? others(last.to) : last.from ? [last.from] : [];
          if (last.sent && cc.length === 0) cc = others(last.cc);
        }
        subject = replySubject(last.subject);
      } else if (to.length === 0 || subject === '') {
        return 'Un nouveau mail demande ses destinataires (a) et son objet : rien n’est proposé.';
      }
      if (to.length === 0) return 'Aucun destinataire à qui répondre : donne-les (a).';
      const [signature] = linesOf(await readFiche(ctx), 'signature');
      return offer(ctx, deps, {
        discussionId,
        connectionId,
        kind: 'gmail.envoyer',
        prepared: given({
          to: to.join(','),
          cc: cc.length > 0 ? cc.join(',') : undefined,
          subject: safeLine(subject, 256),
          body: signed(input.texte, signature?.valeur.texte),
          source,
        }),
        tag: 'gmail',
        summary: (p) => `envoyer le mail « ${p.subject} » à ${p.to}`,
      });
    },
  };

  const supprimer: AgentTool<z.infer<typeof SupprimerInput>> = {
    name: 'supprimer_mail',
    description: `Propose de mettre un fil de mails entier à la corbeille de la boîte Gmail ou Outlook de l’utilisateur, d’où il peut le reprendre. ${proposes('Gmail ou Outlook')}`,
    input: SupprimerInput,
    async run({ source }) {
      const { discussionId } = deps;
      if (!discussionId) return 'Une action ne se propose que dans une discussion.';
      for (const box of boxes) {
        const mine = await loadMyConnections(ctx, box);
        const thread = await myThread(
          ctx,
          source,
          box,
          mine.map((one) => one.id),
        );
        if (!thread) continue;
        return offer(ctx, deps, {
          discussionId,
          connectionId: thread.connectionId,
          kind: `${box}.supprimer`,
          prepared: {
            source: source.toLowerCase(),
            subject: safeLine(thread.title ?? '', 256) || '(sans objet)',
          },
          tag: box,
          summary: (p) => `mettre à la corbeille le fil « ${p.subject} » de sa boîte ${LABEL[box]}`,
        });
      }
      return NOT_MINE(boxes.map((box) => LABEL[box]).join(' ou '));
    },
  };

  return [...(boxes.includes('gmail') ? [envoyer] : []), ...(boxes.length > 0 ? [supprimer] : [])];
}

const failed = (error: ActionError): Outcome => ({ url: null, error });

// Le clic : envoyer ou mettre à la corbeille avec la boîte de la proposition, si elle est toujours à lui. Rien du texte
// de Gmail ni de Microsoft n'est gardé.
export async function executeMailAction(
  ctx: TenantContext,
  row: ActionRow,
  deps: LiveDeps,
): Promise<Outcome> {
  if (!validParams(row.kind, row.params)) return failed('echec');
  const p = row.params as Params;
  const box = actionTool(row.kind) as Mailbox;
  try {
    const thread = p.source ? await myThread(ctx, p.source, box, [row.connectionId]) : null;
    if (p.source && !thread) return failed('introuvable');
    if (row.kind === 'outlook.supprimer') {
      const client = await outlookOf(ctx, row.connectionId, deps);
      if (!client) return failed('connexion');
      const ids = await outlookMessages(ctx, p.source);
      if (ids.length === 0) return failed('introuvable');
      for (const id of ids) await client.trashMessage(id);
      return { url: null, error: null };
    }
    const client = await gmailOf(ctx, row.connectionId, deps);
    if (!client) return failed('connexion');
    if (row.kind === 'gmail.supprimer') {
      // `source` est exigé : le fil est là.
      if (thread) await client.trashThread(thread.thread);
      return { url: null, error: null };
    }
    const mail = {
      to: p.to.split(','),
      cc: p.cc ? p.cc.split(',') : [],
      subject: p.subject,
      text: p.body,
    };
    let raw: string | null;
    if (thread) {
      // Relu au clic : le fil a pu bouger depuis la proposition, la réponse suit son dernier message.
      const last = await client.lastMessage(thread.thread);
      if (!last) return failed('introuvable');
      raw = replyRaw({ ...mail, messageId: last.messageId, references: last.references });
    } else {
      raw = newRaw(mail);
    }
    if (raw === null) return failed('refus');
    const threadId = await client.sendMessage(raw, thread?.thread ?? null);
    return {
      url: `https://mail.google.com/mail/#all/${encodeURIComponent(threadId)}`,
      error: null,
    };
  } catch (error) {
    return failed(errorCode(error, row.id, `action.${box}`));
  }
}
