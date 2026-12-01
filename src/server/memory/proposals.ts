import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { factText } from '@/capture/session-facts';
import { unfinishedLesson } from '@/lib/lesson-draft';
import type { TenantContext } from '@/server/auth/tenant-context';
import { organizations, users } from '@/server/db/schema/auth';
import { lecons, propositionsMemoire, sources } from '@/server/db/schema/memory';
import { type Tx, withTenant } from '@/server/db/with-tenant';
import { LAST_TS_SQL, textArray } from '@/server/search/filters-sql';
import { LESSON_MAX } from './lessons';
import { latestIn, lockTarget, writeVersion } from './versions';

// Les propositions du rêve, côté de la personne (T61 ; D35, D37, D39 et C15 du plan de la mémoire à disposition) :
// les lire, les accepter, les rejeter. Seules les actions du site (settings/actions.ts) appellent ce module, sous la
// session du navigateur : aucune route à jeton ni aucun outil MCP ne l'importe (session-only.test.ts) ; le travail de
// nuit n'en prend que VISIBLE, pour retirer les dépassées. Tout se lit sous
// withTenant, avec user_id ou owner_user_id = ctx.userId en plus de la RLS. Rien n'est noté au journal des lectures.

type Row = typeof propositionsMemoire.$inferSelect;

// Une preuve telle que la page la montre : une session (son outil, sa date, sa branche, « session externe ») ou une
// note de l'agent, avec les 200 premiers caractères de son tour cité, lus ici et jamais copiés dans la table.
export type ProposalProof = {
  id: string;
  outil: string;
  date: Date;
  branche: string | null;
  externe: boolean;
  extrait: string | null;
};
export type Proposal = Pick<
  Row,
  'id' | 'regle' | 'action' | 'projet' | 'texte' | 'sessionsTouchees' | 'sessionsPeriode' | 'creeLe'
> & {
  // La commande ou l'outil réduit (echec_repete), ou « X → Y » (reprise_repetee) ; null pour les autres règles.
  cle: string | null;
  preuves: ProposalProof[];
};
export type AcceptResult = 'acceptee' | 'depassee' | 'introuvable' | 'invalide' | 'reconnexion';

const EXTRAIT_MAX = 200;
const IdSchema = z.uuid();
const TexteSchema = z.string().trim().min(1).max(LESSON_MAX);

const reducedKey = (regle: Row['regle'], cle: string): string | null =>
  regle === 'echec_repete'
    ? cle.replace(/^(commande|outil):/, '')
    : regle === 'reprise_repetee'
      ? cle
      : null;

// D35 : chaque preuve et chaque tour de la proposition `p` encore visibles de la personne, et à elle.
export const VISIBLE = (ctx: TenantContext) => sql`(
  (select count(*) from sources s where s.tenant_id = p.tenant_id and s.owner_user_id = ${ctx.userId}
    and s.id = any(p.preuves)) = cardinality(p.preuves)
  and (select count(*) from turns t join sources s on s.tenant_id = t.tenant_id and s.id = t.source_id
    where t.tenant_id = p.tenant_id and s.owner_user_id = ${ctx.userId} and t.id = any(p.tours))
    = cardinality(p.tours))`;

type ListRow = {
  id: string;
  regle: Row['regle'];
  action: Row['action'];
  projet: string | null;
  cle: string;
  texte: string;
  preuves: string[];
  tours: string[];
  sessions_touchees: number | null;
  sessions_periode: number | null;
  // Le pilote rend une date en texte à une requête brute.
  cree_le: string;
};
type ProofRow = {
  id: string;
  kind: string;
  ts: string;
  branche: string | null;
  externe: boolean;
  extrait: string | null;
};

// Les propositions ouvertes de la personne, des plus récentes aux plus anciennes. Une proposition dont une preuve ou un
// tour n'est plus visible ne se montre pas, entière (la règle de readAboutSuggestion).
export async function listProposals(ctx: TenantContext): Promise<Proposal[]> {
  return withTenant(ctx, async (tx) => {
    const { rows } = await tx.execute<ListRow>(sql`
      select p.id, p.regle, p.action, p.projet, p.cle, p.texte, p.preuves, p.tours, p.sessions_touchees,
        p.sessions_periode, p.cree_le
      from propositions_memoire p
      where p.tenant_id = ${ctx.tenantId} and p.user_id = ${ctx.userId} and p.decision is null
        and ${VISIBLE(ctx)}
      order by p.cree_le desc, p.id`);
    if (rows.length === 0) return [];
    const { rows: proofs } = await tx.execute<ProofRow>(sql`
      select s.id, s.kind, ${LAST_TS_SQL} as ts, s.metadata->'faits'->>'branche' as branche,
        coalesce(s.metadata->'faits'->'externe' = 'true'::jsonb, false) as externe,
        (select left(t.text, ${EXTRAIT_MAX}) from turns t
          where t.tenant_id = s.tenant_id and t.source_id = s.id
            and t.id = any(${textArray(rows.flatMap((row) => row.tours))}::uuid[])
          order by t.ts, t.id limit 1) as extrait
      from sources s
      where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId}
        and s.id = any(${textArray(rows.flatMap((row) => row.preuves))}::uuid[])`);
    const byId = new Map(proofs.map((proof) => [proof.id, proof]));
    return rows.map((row) => ({
      id: row.id,
      regle: row.regle,
      action: row.action,
      projet: row.projet,
      texte: row.texte,
      cle: reducedKey(row.regle, row.cle),
      sessionsTouchees: row.sessions_touchees,
      sessionsPeriode: row.sessions_periode,
      creeLe: new Date(row.cree_le),
      preuves: row.preuves.flatMap((id) => {
        const proof = byId.get(id);
        return proof
          ? [
              {
                id,
                outil: proof.kind,
                date: new Date(proof.ts),
                branche: proof.branche,
                externe: proof.externe,
                extrait: proof.extrait,
              },
            ]
          : [];
      }),
    }));
  });
}

// La proposition ouverte de la personne, sous son verrou (le compare-and-set : une autre acceptation qui l'a décidée
// entre-temps la fait disparaître), avec la visibilité de ses preuves.
async function lockOpen(tx: Tx, ctx: TenantContext, id: string) {
  const { rows } = await tx.execute<{ id: string; visible: boolean }>(sql`
    select p.id, ${VISIBLE(ctx)} as visible from propositions_memoire p
    where p.tenant_id = ${ctx.tenantId} and p.user_id = ${ctx.userId} and p.id = ${id} and p.decision is null
    for update of p`);
  return rows[0];
}

const decide = (tx: Tx, id: string, decision: 'acceptee' | 'depassee', leconId?: string) =>
  tx
    .update(propositionsMemoire)
    .set({ decision, decideLe: sql`now()`, ...(leconId === undefined ? {} : { leconId }) })
    .where(eq(propositionsMemoire.id, id));

// Ce que l'action change, si la cible n'a pas bougé depuis la rédaction ; false : dépassée, rien d'écrit.
async function apply(tx: Tx, ctx: TenantContext, p: Row, texte: string): Promise<boolean> {
  if (p.action === 'ajouter') {
    const [lesson] = await tx
      .insert(lecons)
      .values({
        tenantId: ctx.tenantId,
        ownerUserId: ctx.userId,
        projet: p.projet,
        origine: 'regle',
        frequence: p.sessionsTouchees ?? 0,
        acl: [ctx.userId],
      })
      .returning({ id: lecons.id });
    if (!lesson) throw new Error('leçon non écrite');
    const written = await writeVersion(tx, ctx, {
      leconId: lesson.id,
      attendue: 0,
      texte: factText(texte, LESSON_MAX),
      entrees: p.preuves,
      tours: p.tours,
      ecritPar: 'humain',
      motif: 'acceptation',
    });
    // Une leçon neuve n'est jamais dépassée ; le compte a été relu sous le verrou. L'erreur annule tout.
    if (typeof written !== 'object') throw new Error('version de la leçon non écrite');
    await decide(tx, p.id, 'acceptee', lesson.id);
    return true;
  }
  if (p.action === 'retirer' && p.leconId !== null) {
    const [lesson] = await tx
      .select({ retireeLe: lecons.retireeLe })
      .from(lecons)
      .where(eq(lecons.id, p.leconId));
    const { n } = await latestIn(tx, ctx, { leconId: p.leconId });
    if (!lesson || lesson.retireeLe !== null || n !== p.versionCible) return false;
    await tx
      .update(lecons)
      .set({ retireeLe: sql`now()` })
      .where(and(eq(lecons.id, p.leconId), isNull(lecons.retireeLe)));
    await decide(tx, p.id, 'acceptee');
    return true;
  }
  if (p.action === 'clore' && p.filId !== null) {
    // La clé d'un fil dormant : `<id du fil>:<date ISO de sa dernière session>` (D39).
    const date = new Date(p.cle.slice(p.cle.indexOf(':') + 1));
    if (Number.isNaN(date.getTime())) return false;
    const { rows } = await tx.execute<{ ouvert: boolean }>(sql`
      select f.metadata->>'absorbe_par' is null and not exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(f.metadata->'sessions') = 'array'
          then f.metadata->'sessions' else '[]'::jsonb end) e
        where (e->>'date')::timestamptz > ${date.toISOString()}::timestamptz) as ouvert
      from sources f where f.tenant_id = ${ctx.tenantId} and f.id = ${p.filId}`);
    const { n } = await latestIn(tx, ctx, p.filId);
    if (rows[0]?.ouvert !== true || n !== (p.versionCible ?? 0)) return false;
    // Sans maj_le : la clôture ne change pas l'ordre des fils.
    await tx
      .update(sources)
      .set({ metadata: sql`${sources.metadata} || jsonb_build_object('clos_le', now())` })
      .where(eq(sources.id, p.filId));
    await decide(tx, p.id, 'acceptee');
    return true;
  }
  return false;
}

// Accepte une proposition ouverte de la personne. `texte` : celui qu'elle a relu, pour un « ajouter » (la leçon prend
// celui-là, sinon celui de la proposition) ; vide, il est refusé et rien n'est écrit. Les verrous dans l'ordre de
// deleteAccount : l'organisation, puis la cible, puis la proposition. Une preuve devenue invisible, une leçon corrigée
// ou retirée, un fil absorbé, versionné ou repris depuis la rédaction : « dépassée », sans rien écrire d'autre. La
// connexion récente qu'un « ajouter » exige (D37) : `recent` vient de l'action du site, qui seule voit la session ; sans
// elle, « reconnexion », la proposition reste ouverte et rien n'est écrit.
export async function acceptProposal(
  ctx: TenantContext,
  input: { id: string; texte?: string; recent: boolean },
): Promise<AcceptResult> {
  if (!IdSchema.safeParse(input.id).success) return 'introuvable';
  return withTenant(ctx, async (tx) => {
    const [p] = await tx
      .select()
      .from(propositionsMemoire)
      .where(
        and(
          eq(propositionsMemoire.tenantId, ctx.tenantId),
          eq(propositionsMemoire.userId, ctx.userId),
          eq(propositionsMemoire.id, input.id),
          isNull(propositionsMemoire.decision),
        ),
      );
    if (!p) return 'introuvable';
    if (p.action === 'ajouter' && !input.recent) return 'reconnexion';
    const texte = TexteSchema.safeParse(input.texte ?? p.texte);
    // Un texte qui finit par « … » attend encore son remède : refusé, la proposition reste ouverte.
    if (p.action === 'ajouter' && (!texte.success || unfinishedLesson(texte.data)))
      return 'invalide';
    const locked =
      p.action === 'retirer' && p.leconId !== null
        ? await lockTarget(tx, ctx, { leconId: p.leconId })
        : p.action === 'clore' && p.filId !== null
          ? await lockTarget(tx, ctx, p.filId)
          : (
              await tx
                .select({ id: organizations.id })
                .from(organizations)
                .where(eq(organizations.id, ctx.tenantId))
                .for('key share')
            ).length > 0;
    if (!locked) return 'introuvable';
    // Après le verrou de l'organisation, qu'une suppression du compte prend aussi : validée avant, elle se lit ici.
    const [author] = await tx
      .select({ deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, ctx.userId));
    if (!author || author.deletedAt) return 'introuvable';
    const open = await lockOpen(tx, ctx, p.id);
    if (!open) return 'introuvable';
    if (open.visible && (await apply(tx, ctx, p, texte.data ?? ''))) return 'acceptee';
    await decide(tx, p.id, 'depassee');
    return 'depassee';
  });
}

// Rejette une proposition ouverte de la personne : sa clé n'est jamais reproposée (C15). Faux si elle n'est pas à elle,
// ou déjà décidée.
export async function rejectProposal(ctx: TenantContext, id: string): Promise<boolean> {
  if (!IdSchema.safeParse(id).success) return false;
  const rejected = await withTenant(ctx, (tx) =>
    tx
      .update(propositionsMemoire)
      .set({ decision: 'rejetee', decideLe: sql`now()` })
      .where(
        and(
          eq(propositionsMemoire.tenantId, ctx.tenantId),
          eq(propositionsMemoire.userId, ctx.userId),
          eq(propositionsMemoire.id, id),
          isNull(propositionsMemoire.decision),
        ),
      )
      .returning({ id: propositionsMemoire.id }),
  );
  return rejected.length > 0;
}
