import { and, eq, sql } from 'drizzle-orm';
import { type RetraitRequest, type SessionFactsPayload, TEXTE_MAX } from '@/capture/api-contract';
import { maskSecrets } from '@/capture/mask-secrets';
import {
  errorToolName,
  factText,
  HOME_OR_VARIABLE,
  recheckCommand,
  type SessionFacts,
} from '@/capture/session-facts';
import type { CodeSessionKind } from '@/capture/turn';
import type { TenantContext } from '@/server/auth/tenant-context';
import { enReprise } from '@/server/db/retry';
import { apiTokens } from '@/server/db/schema/api-tokens';
import { organizations } from '@/server/db/schema/auth';
import { sources } from '@/server/db/schema/memory';
import { type Tx, withTenant } from '@/server/db/with-tenant';
import { CAPTURE_REPRISES, recordProject, upsertSource } from './ingest-turns';

// Un chemin absolu (Unix ou Windows) ou une URL (`schéma:`, qui couvre aussi la lettre de lecteur `C:`) sort du dépôt.
// Un caractère de contrôle (saut de ligne compris) ou invisible est refusé partout : l'affichage l'efface (oneLine), et
// « ​/Users/x » se lirait « /Users/x ».
const OUTSIDE_REPO = /^(?:[\\/]|[A-Za-z][A-Za-z0-9+.-]*:)|[\p{Cc}\p{Cf}]/u;

// La seconde barrière, après repoRelativePath sur le poste, pour les fichiers des faits et les cibles des coulisses
// (record-backstage.ts) : un chemin n'est gardé que relatif au dépôt. HOME_OR_VARIABLE est la garde de la CLI (le
// dossier personnel, une variable, un guillemet ou un blanc en tête) : une CLI ancienne ou modifiée ne fait pas ranger
// « "/Users/x/secret.txt" ».
export const isRepoPath = (path: string): boolean =>
  !HOME_OR_VARIABLE.test(path) && !OUTSIDE_REPO.test(path) && !path.split(/[\\/]/).includes('..');

// Comme à la relève sur le poste (factText). Une PR dont le masque changerait le dépôt n'aurait plus une clé que
// SessionFactsSchema relit : elle est retirée, plutôt que de rendre illisibles tous les faits de la session.
// Une commande hors de la forme réduite est remplacée, et non refusée : un 400 perdrait toute la session. Un fichier
// hors du dépôt est retiré (isRepoPath).
function cleanFacts(faits: SessionFacts): SessionFacts {
  const { outils_en_erreur, commandes_agents, ...base } = faits;
  // Les noms repassent par errorToolName (réduits, `[outil]` pour un nom en forme de secret) ; ceux qui se réduisent au
  // même s'additionnent (jamais plus d'entrées qu'à l'envoi, donc la borne tient), sans dépasser l'entier que relit le
  // schéma.
  const outils = new Map<string, number>();
  for (const { outil, nombre } of outils_en_erreur ?? []) {
    const name = errorToolName(outil);
    outils.set(name, Math.min((outils.get(name) ?? 0) + nombre, Number.MAX_SAFE_INTEGER));
  }
  const agents = (commandes_agents ?? []).map((command) => ({
    ...command,
    texte: recheckCommand(command.texte),
  }));
  return {
    ...base,
    branche: faits.branche === null ? null : factText(faits.branche),
    prs: faits.prs.filter((pr) => maskSecrets(pr.repo) === pr.repo),
    fichiers: faits.fichiers.filter(isRepoPath).map((file) => factText(file)),
    commandes: faits.commandes.map((command) => ({
      ...command,
      texte: recheckCommand(command.texte),
    })),
    taches: faits.taches.map((task) => ({ ...task, texte: factText(task.texte, TEXTE_MAX) })),
    // Un champ vide est absent : ni liste vide ni clé nulle.
    ...(outils.size > 0 && {
      outils_en_erreur: [...outils].map(([outil, nombre]) => ({ outil, nombre })),
    }),
    ...(agents.length > 0 && { commandes_agents: agents }),
  };
}

// Le retrait daté, commun aux faits et aux coulisses (record-backstage.ts), pris en premier dans la transaction de
// l'envoi : vrai si l'outil a été retiré sur ce jeton et que l'envoi n'a pas d'`accord_le` qui lui soit postérieur. Il
// prend l'organisation puis le jeton, dans l'ordre et pour les raisons dites sur recordFacts.
export async function isWithdrawn(
  tx: Tx,
  ctx: TenantContext,
  tokenId: string,
  { kind, accord_le }: { kind: CodeSessionKind; accord_le?: string },
): Promise<boolean> {
  await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, ctx.tenantId))
    .for('key share');
  // shortcut: la marque vaut pour le jeton qui a dit le retrait ; un même jeton posé sur deux ordinateurs
  // (--with-token, LEON_TOKEN partagé) coupe aussi les usages de l'autre jusqu'à un nouvel accord sur celui-ci, passer
  // à un identifiant d'ordinateur si on veut ce cas.
  const [token] = await tx
    .select({
      retire: sql<boolean | null>`(${apiTokens.retraits} ->> ${kind})::timestamptz
        >= coalesce(${accord_le ?? null}::timestamptz, '-infinity')`,
    })
    .from(apiTokens)
    .where(eq(apiTokens.id, tokenId))
    .for('share');
  return token?.retire === true;
}

// Les faits d'une session vont dans `sources.metadata` de la source du porteur (D4), créée si elle manque :
// jamais dans celle d'un collègue, même partagée avec lui (upsertSource filtre sur le propriétaire). L'envoi
// est idempotent : les faits sont remplacés, sauf `externe` et `fin`, qui restent vrais une fois vus (un
// rattrapage peu après le SessionEnd envoie `fin: false`, le fichier venant de changer). `fin_le` date la dernière
// vraie fin : un tour arrivé après elle dit au résumé que la session a repris (resume-worker.ts). `faits_le` date
// chaque envoi (le now() de Postgres, comme `fin_le`) : le résumé ne s'écrit que dans l'heure qui suit le dernier. Les
// usages de l'outil (C7 révisé) sont remplacés eux aussi : absents du corps, aucun. Rend la source, et si son outil a
// l'usage `resume` : la route met alors le résumé en file (T23).
// Le retrait daté (T43, amendé le 10/11) : après un retrait de l'outil sur ce jeton (withdrawUsages), des faits sans
// `accord_le`, ou sous un accord qui ne lui est pas postérieur, arrivent sans usage. Le jeton est lu FOR SHARE avant
// la source : un retrait en cours (il tient la ligne) fait attendre ces faits, qui lisent ensuite sa date ; des faits
// en cours font attendre le retrait, qui vide ensuite leurs usages. FOR KEY SHARE ne suffirait pas : l'UPDATE du
// retrait ne touche aucune clé et passerait. verifyApiToken écrit last_used_at hors de toute transaction, avant : il ne
// tient rien en attendant.
// L'ordre des verrous : l'organisation (FOR KEY SHARE, comme lockTarget), puis le jeton, puis les sources. Les
// suppressions (lockMembers) prennent l'organisation d'abord, puis révoquent les jetons : sans elle en premier, ces faits
// tiendraient le jeton en attendant l'organisation (la clé étrangère d'une source neuve) que la suppression tient en
// attendant le jeton. Le retrait ne prend pas l'organisation : il prend le jeton, puis les sources.
export async function recordFacts(
  ctx: TenantContext,
  payload: SessionFactsPayload,
  tokenId: string,
): Promise<{ sourceId: string; resume: boolean }> {
  const faits = cleanFacts(payload.faits);
  return enReprise('ingest.faits', CAPTURE_REPRISES, () =>
    withTenant(ctx, async (tx) => {
      const usages = (await isWithdrawn(tx, ctx, tokenId, payload)) ? [] : (payload.usages ?? []);
      const sourceId = await upsertSource(
        tx,
        ctx,
        { kind: payload.kind, external_id: payload.external_id },
        undefined,
      );
      await recordProject(tx, sourceId, payload.project);
      const externe = sql`(${faits.externe}::boolean or coalesce(${sources.metadata} #> '{faits,externe}' = 'true'::jsonb, false))`;
      const fin = sql`(${payload.fin}::boolean or coalesce(${sources.metadata} -> 'fin' = 'true'::jsonb, false))`;
      const finLe = payload.fin ? sql`jsonb_build_object('fin_le', now())` : sql`'{}'::jsonb`;
      const [updated] = await tx
        .update(sources)
        .set({
          metadata: sql`${sources.metadata} || jsonb_build_object(
            'faits', ${JSON.stringify(faits)}::jsonb || jsonb_build_object('externe', ${externe}),
            'branche', ${faits.branche}::text,
            'accord', ${payload.accord}::int,
            'usages', ${JSON.stringify(usages)}::jsonb,
            'fin', ${fin},
            'faits_le', now()) || ${finLe}`,
        })
        .where(eq(sources.id, sourceId))
        .returning({
          resume: sql<boolean>`coalesce(${sources.metadata} -> 'usages' @> '["resume"]'::jsonb, false)`,
        });
      return { sourceId, resume: updated?.resume === true };
    }),
  );
}

// Le retrait de l'accord d'un outil (T43, amendé le 06/11) : les usages de toutes les sessions de cet outil dont le
// porteur est l'auteur, dans son organisation, sont vidés ; jamais ceux d'un collègue, même partagés avec lui. Le
// résumé et l'état du fil relisent l'usage avant l'appel et à l'écriture : plus rien ne part au modèle. Les faits
// restent ; un envoi de faits sous un accord postérieur au retrait remplace les usages (recordFacts).
// D'abord, dans la même transaction, la date du retrait sur la ligne du jeton (amendé le 10/11) : la plus grande des
// deux, une date plus ancienne redite ne rouvre rien. L'UPDATE prend le verrou de la ligne (voir recordFacts).
// shortcut: le vidage retire aussi les usages des sessions déjà envoyées par un autre ordinateur qui garde son accord,
// jusqu'à leur prochain envoi ; filtrer par jeton quand les sources garderont le jeton qui les a envoyées.
export async function withdrawUsages(
  ctx: TenantContext,
  tokenId: string,
  { outil, retire_le }: RetraitRequest,
): Promise<void> {
  await enReprise('ingest.retrait', ['40P01'], () =>
    withTenant(ctx, async (tx) => {
      await tx
        .update(apiTokens)
        .set({
          retraits: sql`${apiTokens.retraits} || jsonb_build_object(${outil}::text,
            greatest(${retire_le}::timestamptz, (${apiTokens.retraits} ->> ${outil})::timestamptz))`,
        })
        .where(
          and(
            eq(apiTokens.id, tokenId),
            eq(apiTokens.tenantId, ctx.tenantId),
            eq(apiTokens.userId, ctx.userId),
          ),
        );
      await tx.execute(sql`update sources s set metadata = s.metadata || '{"usages": []}'::jsonb
        where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId} and s.kind = ${outil}
          and s.metadata->'usages' <> '[]'::jsonb`);
    }),
  );
}
