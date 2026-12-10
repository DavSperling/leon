import { and, eq, isNull, sql } from 'drizzle-orm';
import { linesOf } from '@/lib/fiche-view';
import type { TenantContext } from '@/server/auth/tenant-context';
import { loadMyConnections } from '@/server/connectors/connections';
import { gmailClient } from '@/server/connectors/gmail/client';
import { gmailConnector } from '@/server/connectors/gmail/connector';
import { replyRaw } from '@/server/connectors/gmail/reply';
import { googleHttp } from '@/server/connectors/google';
import { ConnectorHttpError, maybeDone } from '@/server/connectors/http';
import { ensureFreshTokens } from '@/server/connectors/oauth';
import { graphClient } from '@/server/connectors/outlook/client';
import { outlookConnector } from '@/server/connectors/outlook/connector';
import { connectorHttp } from '@/server/connectors/pipedream';
import { sources } from '@/server/db/schema/memory';
import { brouillons } from '@/server/db/schema/portrait';
import { withTenant } from '@/server/db/with-tenant';
import { logError } from '@/server/log';
import { hasBlank } from './brouillon-prompt';
import { readFiche } from './fiche';
import { MESSAGE, ownAddresses, SENT_MAIL_DAYS, TEAM } from './sent-mails';
import { relanceRecipients } from './unanswered-mails';

// Le dépôt d'un brouillon dans les brouillons Gmail de la personne, en réponse dans le fil, juste après qu'un passage
// l'a écrit (brouillons.ts) : la réponse à un mail reçu (« Brouillons de réponse ») comme la relance de son mail resté
// sans réponse (« Relances », 0089). Puis son retrait : quand elle l'écarte dans Leon (withdrawBrouillon) ; et, quand
// elle ne l'a ni envoyé ni écarté, au passage qui suit le moment où il devient inutile : le fil d'une relance a bougé,
// ou elle a répondu elle-même au mail reçu (withdrawStale). Ce sont les seules écritures de Leon dans une boîte : un
// brouillon de plus, puis ce même brouillon de moins, ou ce brouillon envoyé quand elle clique « Envoyer » et le
// confirme (sendBrouillon) ; et le mail reçu mis à la corbeille de Gmail, ou dans les Éléments supprimés d'Outlook,
// quand elle clique « Supprimer » et le confirme (trashMail). Rien d'autre n'y est envoyé, supprimé ni modifié d'ici ;
// une discussion a ses propres écritures, elles aussi sur son clic (discussion/mail-actions.ts).
//
// Un brouillon est déposé si, et seulement si :
// - il est complet : son texte ne porte aucun blanc entre crochets (hasBlank). Un brouillon incomplet reste dans Leon
//   seulement, d'où il ne peut pas partir par erreur ;
// - son fil est un fil Gmail relevé par une connexion Gmail qu'elle a branchée elle-même (par l'appli Google de Leon, ou
//   par Pipedream) et qui n'est pas en pause (loadMyConnections) : ni le fil d'un collègue, ni une boîte branchée par un autre ;
// - il n'est pas déjà déposé (0081) ;
// - à l'instant du dépôt, elle dit toujours oui à l'agent de sa sorte, « Brouillons de réponse » pour une réponse,
//   « Relances » pour une relance (un oui à l'un ne dépose jamais la sorte de l'autre), et n'a pas écarté ce
//   brouillon : c'est son oui qui autorise Leon à écrire dans sa boîte, et un passage dure plusieurs minutes après
//   l'avoir lu (brouillons.ts) ;
// - il a au moins un destinataire en « à » (plus bas) ;
// - chez Gmail, au même instant, personne n'a écrit dans le fil après le message auquel il répond (client.ts,
//   replyHeaders) : le mail reçu attend toujours sa réponse, ou son mail relancé est toujours sans réponse. Leon ne
//   relève sa boîte que quelques fois par jour, et un brouillon déposé dans un fil qui a bougé y resterait.
// shortcut: Gmail seulement, un brouillon sur un fil Outlook reste dans Leon ; à déposer par Microsoft Graph quand
// l'agent doit servir les boîtes Outlook.
//
// Deux requêtes, donc deux crédits par brouillon déposé quand la boîte passe par le proxy de Pipedream : la lecture du fil (s'il attend
// toujours, et les en-têtes du message auquel répondre), puis la création du brouillon. Hors de toute transaction. Les
// destinataires sont fixés ici, d'après le mail, jamais par le modèle ni par l'appelant :
// - une réponse va à l'auteur du mail reçu, à qui elle a déjà écrit, ou l'inconnu dont elle a voulu une réponse
//   (waiting-mails.ts), sans copie ;
// - une relance va aux destinataires de son mail relancé (unanswered-mails.ts, relanceRecipients) : en « à », ceux
//   qu'il avait en « à », sans ses adresses à elle ; en copie, ceux qu'il avait en copie, sans elle ni ceux déjà en
//   « à ». Sans copie cachée, que Leon ne connaît pas. Personne en « à » : rien n'est déposé, et ce n'est pas un échec.
//   Quand le mail reçu demande qu'on lui réponde à une autre adresse que celle de son expéditeur (Reply-To : le
//   formulaire de contact d'un site, une assistante), rien n'est déposé, et ce n'est pas un échec : la réponse écrite à
//   l'expéditeur n'arriverait pas à la bonne personne. Le brouillon reste à copier dans Leon.
// shortcut: Leon ne répond pas à l'adresse de Reply-To (une adresse d'expéditeur imitée y enverrait la réponse à un
// autre) et une réponse ne met personne en copie ; à revoir si ces brouillons restés dans Leon gênent.
//
// Un dépôt qui échoue (Pipedream non configuré ou injoignable, accès refusé, fil supprimé entre-temps, réponse
// inattendue) ne lève pas : le brouillon reste dans Leon, non déposé, l'échec est journalisé sans rien de capté, et
// l'état de la connexion n'est pas touché.
// shortcut: une seule tentative, à l'écriture du brouillon, pour ne pas payer une requête à chaque passage ; un dépôt
// manqué ne se rattrape pas, à retenter (une fois, plus tard) si les journaux en montrent souvent.

type Deps = { fetchImpl?: typeof fetch }; // tests

// Sa boîte Gmail, celle qui a relevé le fil : une connexion qu'elle a branchée elle-même, et qui n'est
// pas en pause. Null sinon : ni la boîte d'un collègue, ni une autre de ses boîtes. Aussi pour les mails d'une
// discussion (discussion/mail-actions.ts).
export async function gmailOf(ctx: TenantContext, connectionId: string | null, deps: Deps) {
  const connection = (await loadMyConnections(ctx, 'gmail')).find((one) => one.id === connectionId);
  if (!connection) return null;
  // Par l'appli Google de Leon, chaque requête porte son jeton, renouvelé s'il expire, comme avant une relève (sync.ts).
  const fresh = await ensureFreshTokens(ctx, connection, gmailConnector, deps);
  const config = gmailConnector.configSchema.safeParse(fresh);
  return config.success
    ? gmailClient(
        googleHttp(config.data, connectorHttp('gmail', gmailConnector, config.data, deps)),
      )
    : null;
}

// Sa boîte Outlook, aux mêmes conditions que gmailOf : branchée par elle, pas en pause, celle qui a relevé le fil.
export async function outlookOf(ctx: TenantContext, connectionId: string | null, deps: Deps) {
  const connection = (await loadMyConnections(ctx, 'outlook')).find(
    (one) => one.id === connectionId,
  );
  if (!connection) return null;
  const fresh = await ensureFreshTokens(ctx, connection, outlookConnector, deps);
  const config = outlookConnector.configSchema.safeParse(fresh);
  return config.success
    ? graphClient(config.data, connectorHttp('outlook', outlookConnector, config.data, deps))
    : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Gmail n'ajoute sa signature qu'aux mails écrits dans son interface (documentation de l'API, `sendAs.signature`) : un
// brouillon déposé par Leon, puis envoyé par « Envoyer », partait sans elle. Leon y met celle de sa fiche, telle qu'elle
// l'a peut-être corrigée (retirée : rien), sous la ligne « -- » que Gmail écrit lui-même en texte brut. La relecture de
// ses envois coupe à cette ligne (own-text.ts) : un brouillon envoyé tel quel n'y devient pas une retouche.
export const signed = (texte: string, signature: string | undefined): string =>
  signature ? `${texte}\n\n-- \n${signature}` : texte;

// Rend true quand le brouillon `id` est déposé.
export async function depositBrouillon(
  ctx: TenantContext,
  id: string,
  deps: Deps = {},
): Promise<boolean> {
  try {
    const own = ownAddresses(ctx, new Date(Date.now() - SENT_MAIL_DAYS * DAY_MS));
    const relance = relanceRecipients(sql`m.recipients_to`, sql`m.recipients_cc`, sql`o.addresses`);
    const { rows } = await withTenant(ctx, (tx) =>
      tx.execute<{
        message: string;
        texte: string;
        kind: string;
        thread: string;
        connectionId: string | null;
        relance: boolean;
        to: string[];
        cc: string[];
      }>(sql`
        select b.message, b.texte, s.kind, s.external_id as thread, s.connection_id as "connectionId",
               b.sorte = 'relance' as relance,
               case when b.sorte = 'relance' then ${relance.to}
                    else array[lower(m.author_email)] end as "to",
               case when b.sorte = 'relance' then ${relance.cc} else '{}'::text[] end as cc
        from brouillons b
        join sources s on s.tenant_id = b.tenant_id and s.id = b.source_id
        join reponses_agent r on r.tenant_id = b.tenant_id and r.user_id = b.user_id and r.oui
          and r.agent = case when b.sorte = 'relance' then 'relance' else 'brouillon-reponse' end
        -- Un seul tour de son message : un mail coupé a le même auteur et les mêmes destinataires sur chacun.
        cross join lateral (
          select t.author_email, t.recipients_to, t.recipients_cc
          from turns t
          where t.tenant_id = b.tenant_id and t.source_id = b.source_id
            and substring(t.external_id from ${MESSAGE}) = b.message
          limit 1
        ) m
        cross join (select ${own} as addresses) o
        where b.tenant_id = ${ctx.tenantId} and b.user_id = ${ctx.userId} and b.id = ${id}
          and b.texte is not null and b.brouillon_gmail is null and b.ecarte_le is null`),
    );
    const [row] = rows;
    if (!row?.texte || hasBlank(row.texte) || row.kind !== 'gmail') return false;
    // Une relance dont aucun destinataire en « à » n'est quelqu'un d'autre qu'elle : rien à déposer.
    if (row.to.length === 0) return false;
    const messageId = /^message:(.+)$/.exec(row.message)?.[1];
    const threadId = /^thread:(.+)$/.exec(row.thread)?.[1];
    if (!messageId || !threadId) return false;
    const client = await gmailOf(ctx, row.connectionId, deps);
    if (!client) return false;
    const headers = await client.replyHeaders(threadId, messageId);
    // Depuis la relève, le fil a bougé (une réponse, un autre mail) ou le message n'y est plus : rien à déposer, et ce
    // n'est pas un échec. De même quand le mail reçu demande une réponse ailleurs qu'à son expéditeur.
    if (!headers || (!row.relance && headers.elsewhere)) return false;
    const [signature] = linesOf(await readFiche(ctx), 'signature');
    const raw = replyRaw({
      ...headers,
      to: row.to,
      cc: row.cc,
      text: signed(row.texte, signature?.valeur.texte),
    });
    // Un message sans identifiant, ou une adresse qui n'en est pas une : pas de réponse dans le fil.
    if (raw === null) throw new ConnectorHttpError(null, 'Unexpected response');
    const brouillonGmail = await client.createDraft(threadId, raw);
    await withTenant(ctx, (tx) =>
      tx
        .update(brouillons)
        .set({ brouillonGmail })
        .where(
          and(
            eq(brouillons.tenantId, ctx.tenantId),
            eq(brouillons.userId, ctx.userId),
            eq(brouillons.id, id),
          ),
        ),
    );
    // Elle a pu l'écarter pendant le dépôt (deux requêtes, quelques secondes) : son « Écarter » n'avait alors rien vu
    // à retirer. Un brouillon écarté ne reste pas dans sa boîte : il en repart aussitôt. Sans cela, rien à retirer.
    return !(await withdrawBrouillon(ctx, id, deps));
  } catch (error) {
    // Des identifiants seulement : les erreurs du client HTTP portent un message fixe, jamais une réponse de Gmail.
    logError('brouillons.deposit_failed', error, { userId: ctx.userId, brouillonId: id });
    return false;
  }
}

// Retire de Gmail le brouillon que Leon y a déposé, une fois qu'elle l'a écarté dans Leon (discardBrouillon) : un
// brouillon écarté ne doit plus pouvoir partir de sa boîte. La suppression est définitive, même si elle l'a retouché
// dans Gmail entre-temps. Seul un brouillon écarté, à elle, et déposé par Leon est supprimé : jamais un autre message.
// « Envoyer », depuis l'accueil, après sa confirmation : le brouillon déposé part de sa boîte Gmail, tel qu'il y est
// (elle a pu le retoucher dans Gmail). Seulement le sien, non écarté, déposé, et par la boîte qui l'a déposé
// (gmailOf). Le seul envoi de Leon : rien ne part sans ce geste. Envoyé, Leon oublie l'identifiant du brouillon Gmail :
// un second clic ne trouve plus rien à envoyer. Rend 'envoye', 'introuvable' (rien à envoyer d'ici : pas à elle,
// écarté, jamais déposé, déjà envoyé) ou 'echec' (sa boîte débranchée ou en pause, Gmail qui refuse, ou le brouillon
// qui n'y est plus), journalisé sans rien de capté.
// Juste avant l'envoi, le fil est relu chez Gmail, comme au dépôt (replyHeaders, un crédit) : Leon ne connaît sa boîte
// que telle qu'à la dernière relève, et l'accueil a pu être chargé avant. Quelqu'un a écrit dans le fil après le
// message auquel le brouillon répond (on lui a répondu, elle a répondu depuis Gmail) : 'bouge', rien ne part et rien
// n'est touché, ni dans Leon ni dans Gmail ; c'est à elle de relire le fil.
// Gmail ne répond pas à l'envoi (délai, panne) : 'incertain', le mail est peut-être parti. Elle regarde ses messages
// envoyés ; un second clic relit le fil, et rend 'bouge' s'il y est.
// L'envoi posé (envoye_le, 0088), la ligne quitte l'accueil aussitôt.
export async function sendBrouillon(
  ctx: TenantContext,
  id: string,
  deps: Deps = {},
): Promise<'envoye' | 'introuvable' | 'bouge' | 'incertain' | 'echec'> {
  const mine = and(
    eq(brouillons.tenantId, ctx.tenantId),
    eq(brouillons.userId, ctx.userId),
    eq(brouillons.id, id),
  );
  try {
    const [row] = await withTenant(ctx, (tx) =>
      tx
        .select({
          brouillonGmail: brouillons.brouillonGmail,
          ecarteLe: brouillons.ecarteLe,
          envoyeLe: brouillons.envoyeLe,
          message: brouillons.message,
          thread: sources.externalId,
          connectionId: sources.connectionId,
        })
        .from(brouillons)
        .innerJoin(
          sources,
          and(eq(sources.tenantId, brouillons.tenantId), eq(sources.id, brouillons.sourceId)),
        )
        .where(mine),
    );
    if (!row || row.ecarteLe || row.envoyeLe || row.brouillonGmail === null) return 'introuvable';
    const client = await gmailOf(ctx, row.connectionId, deps);
    const messageId = /^message:(.+)$/.exec(row.message)?.[1];
    const threadId = /^thread:(.+)$/.exec(row.thread)?.[1];
    if (!client || !messageId || !threadId) return 'echec';
    if (!(await client.replyHeaders(threadId, messageId))) return 'bouge';
    try {
      await client.sendDraft(row.brouillonGmail);
    } catch (error) {
      if (!maybeDone(error)) throw error;
      logError('brouillons.send_uncertain', error, { userId: ctx.userId, brouillonId: id });
      return 'incertain';
    }
    // Le mail est parti : la base qui refuse de le noter ne doit pas lui faire lire « échec », elle le renverrait à la
    // main. La ligne reste à l'accueil jusqu'à la relève, qui voit son mail dans le fil ; un second clic rend 'bouge'.
    try {
      await withTenant(ctx, (tx) =>
        tx.update(brouillons).set({ brouillonGmail: null, envoyeLe: sql`now()` }).where(mine),
      );
    } catch (error) {
      logError('brouillons.sent_not_recorded', error, { userId: ctx.userId, brouillonId: id });
    }
    return 'envoye';
  } catch (error) {
    logError('brouillons.send_failed', error, { userId: ctx.userId, brouillonId: id });
    return 'echec';
  }
}

// « Supprimer », depuis l'accueil, après sa confirmation : le mail reçu auquel la ligne répond part à la corbeille de sa
// boîte Gmail, où il reste trente jours, ou dans les Éléments supprimés de sa boîte Outlook, d'où elle peut le reprendre.
// Seulement un mail reçu, jamais le sien (la ligne d'une relance), d'une ligne à elle qu'elle n'a pas écartée, dans un
// fil Gmail ou Outlook, par la boîte qui l'a relevé (gmailOf, outlookOf). Rend 'supprime', 'introuvable' (rien à
// supprimer d'ici) ou 'echec' (sa boîte débranchée ou en pause, Gmail ou Microsoft qui refuse), journalisé sans rien de
// capté. Rien ne change dans Leon ici : sa ligne s'écarte ensuite, comme par « Écarter » (settings/actions.ts), et le
// mail reste dans la mémoire de Leon, qui ne suit pas les suppressions de sa boîte.
export async function trashMail(
  ctx: TenantContext,
  id: string,
  deps: Deps = {},
): Promise<'supprime' | 'introuvable' | 'echec'> {
  try {
    const [row] = await withTenant(ctx, (tx) =>
      tx
        .select({
          message: brouillons.message,
          kind: sources.kind,
          connectionId: sources.connectionId,
        })
        .from(brouillons)
        .innerJoin(
          sources,
          and(eq(sources.tenantId, brouillons.tenantId), eq(sources.id, brouillons.sourceId)),
        )
        .where(
          and(
            eq(brouillons.tenantId, ctx.tenantId),
            eq(brouillons.userId, ctx.userId),
            eq(brouillons.id, id),
            eq(brouillons.sorte, 'reponse'),
            isNull(brouillons.ecarteLe),
          ),
        ),
    );
    const messageId = /^message:(.+)$/.exec(row?.message ?? '')?.[1];
    const mailbox = row?.kind === 'gmail' ? gmailOf : row?.kind === 'outlook' ? outlookOf : null;
    if (!row || !mailbox || !messageId) return 'introuvable';
    const client = await mailbox(ctx, row.connectionId, deps);
    if (!client) return 'echec';
    await client.trashMessage(messageId);
    return 'supprime';
  } catch (error) {
    logError('brouillons.trash_failed', error, { userId: ctx.userId, brouillonId: id });
    return 'echec';
  }
}

// Rend true quand il ne reste rien de Leon dans sa boîte pour ce brouillon (rien n'y était déposé, il vient d'être
// supprimé, ou il n'y était déjà plus). Rend false quand il y reste : sa boîte débranchée ou en pause, ou une
// suppression qui échoue, journalisée sans rien de capté. L'écran le lui dit alors.
// shortcut: une seule tentative, comme le dépôt ; un brouillon resté dans Gmail ne se retire plus d'ici.
export async function withdrawBrouillon(
  ctx: TenantContext,
  id: string,
  deps: Deps = {},
): Promise<boolean> {
  try {
    const mine = and(
      eq(brouillons.tenantId, ctx.tenantId),
      eq(brouillons.userId, ctx.userId),
      eq(brouillons.id, id),
    );
    const [row] = await withTenant(ctx, (tx) =>
      tx
        .select({
          brouillonGmail: brouillons.brouillonGmail,
          ecarteLe: brouillons.ecarteLe,
          connectionId: sources.connectionId,
        })
        .from(brouillons)
        .innerJoin(
          sources,
          and(eq(sources.tenantId, brouillons.tenantId), eq(sources.id, brouillons.sourceId)),
        )
        .where(mine),
    );
    if (!row?.ecarteLe) return false;
    if (row.brouillonGmail === null) return true;
    const client = await gmailOf(ctx, row.connectionId, deps);
    if (!client) return false;
    await client.deleteDraft(row.brouillonGmail);
    await withTenant(ctx, (tx) => tx.update(brouillons).set({ brouillonGmail: null }).where(mine));
    return true;
  } catch (error) {
    logError('brouillons.withdraw_failed', error, { userId: ctx.userId, brouillonId: id });
    return false;
  }
}

// Retire de Gmail ses brouillons devenus inutiles, au début de chaque passage de l'agent (brouillons.ts), sans appel au
// modèle et quel que soit le plafond du jour : déposés par Leon, ni envoyés ni écartés, et inutiles d'après la base
// relevée par Leon :
// - une relance, dès que son fil a bougé depuis son mail (son message relancé n'est plus le dernier du fil : un
//   destinataire a répondu, ou elle a récrit). Restée dans Gmail après une réponse, elle pourrait partir sans raison ;
// - une réponse, dès qu'elle a répondu elle-même, sans lui : un de ses mails envoyés dans le fil après le mail reçu, à
//   son auteur, en « à » ou en copie (comme la réponse que lit preferences.ts). Restée dans Gmail, elle pourrait partir
//   en double. Un autre mail de l'auteur, ou son transfert à un collègue, ne la rend pas inutile : elle reste dans
//   Gmail, où elle a pu la retoucher.
// Une requête par brouillon, deleteDraft de l'identifiant que Leon a déposé et de lui seul, puis Leon l'oublie ; un
// brouillon qui n'y est plus (elle l'a envoyé ou supprimé) compte comme retiré. Sa boîte débranchée ou en pause : rien
// n'est tenté. Un échec est journalisé sans rien de capté, et n'arrête ni les suivants ni le passage.
// shortcut: un brouillon dont le retrait échoue garde son identifiant, et le passage suivant le retente (une requête
// par passage tant qu'il échoue) ; à borner si les journaux en montrent qui durent.
// shortcut: le passage ne tourne que pour qui dit oui à l'un des agents (requestBrouillons) : après son non aux deux,
// un brouillon déposé reste dans Gmail même devenu inutile ; à retirer aussi à la relève si cela se voit.
// shortcut: une réponse courte d'elle (« bien reçu, je reviens vers vous ») retire aussi le brouillon, même retouché
// dans Gmail pour plus tard ; à relire chez Gmail (a-t-il changé depuis le dépôt ?) si des personnes le regrettent.
export async function withdrawStale(ctx: TenantContext, deps: Deps = {}): Promise<void> {
  const { rows } = await withTenant(ctx, (tx) =>
    tx.execute<{ id: string; brouillonGmail: string; connectionId: string | null }>(sql`
      select b.id, b.brouillon_gmail as "brouillonGmail", s.connection_id as "connectionId"
      from brouillons b
      join sources s on s.tenant_id = b.tenant_id and s.id = b.source_id
      cross join lateral (
        select substring(t.external_id from ${MESSAGE}) as message
        from turns t
        where t.tenant_id = b.tenant_id and t.source_id = b.source_id
        order by t.ts desc, substring(t.external_id from ${MESSAGE}) desc
        limit 1
      ) l
      where b.tenant_id = ${ctx.tenantId} and b.user_id = ${ctx.userId}
        and b.brouillon_gmail is not null and b.envoye_le is null and b.ecarte_le is null
        and l.message is distinct from b.message
        and (b.sorte = 'relance' or exists (
          select 1 from turns m
          join turns t on t.tenant_id = m.tenant_id and t.source_id = m.source_id
          where m.tenant_id = b.tenant_id and m.source_id = b.source_id
            and substring(m.external_id from ${MESSAGE}) = b.message
            and t.author_side = ${TEAM} and t.ts > m.ts
            and lower(m.author_email) = any(t.recipients_to || t.recipients_cc)))`),
  );
  for (const row of rows) {
    try {
      const client = await gmailOf(ctx, row.connectionId, deps);
      if (!client) continue;
      await client.deleteDraft(row.brouillonGmail);
      await withTenant(ctx, (tx) =>
        tx
          .update(brouillons)
          .set({ brouillonGmail: null })
          .where(
            and(
              eq(brouillons.tenantId, ctx.tenantId),
              eq(brouillons.userId, ctx.userId),
              eq(brouillons.id, row.id),
            ),
          ),
      );
    } catch (error) {
      logError('brouillons.stale_withdraw_failed', error, {
        userId: ctx.userId,
        brouillonId: row.id,
      });
    }
  }
}
