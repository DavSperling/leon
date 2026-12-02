import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ProjectSchema, repoOf } from '@/capture/turn';
import { FAMILLES_PARTAGE, type FamillePartage } from '@/lib/partage';
import type { Groupe } from '@/server/auth/groupes';
import type { MemberRow } from '@/server/auth/members';
import type { TenantContext } from '@/server/auth/tenant-context';
import { enReprise, pgCode } from '@/server/db/retry';
import { clesPartage, partages } from '@/server/db/schema/partage';
import { withTenant } from '@/server/db/with-tenant';
import { textArray } from '@/server/search/filters-sql';
import { filTitle } from '@/server/sessions/thread-read';
import { FIL } from '@/server/sessions/threads';
import { listMemoryRepos } from './memory-section';
import { type Lecture, lecturesChezMoi } from './read-log';

// Ouvrir sa mémoire à un coéquipier (0109, docs/specs/2026-12-01-partage-memoire.md) : une famille, dépôt GitHub par
// dépôt pour le code, à un membre actif ou à un groupe de l'organisation, en lecture seule. La base vérifie l'auteur et
// le destinataire (creer_cle_partage, donner_partage, la règle `refermer`) : ici, rien n'est écrit sans elle.

export type PartageRow = {
  cleId: string;
  famille: FamillePartage;
  projet: string | null;
  destinataire: string;
  creeLe: Date;
};

// Les sources tamponnées par transaction : une capture n'attend jamais plus qu'un lot.
export const TAMPON_LOT = 50;

const OuvrirSchema = z.union([
  z.object({
    famille: z.literal('code'),
    projet: ProjectSchema.refine((projet) => repoOf(projet) !== null),
    destinataire: z.uuid(),
  }),
  z.object({
    famille: z.enum(FAMILLES_PARTAGE).exclude(['code']),
    projet: z.null(),
    destinataire: z.uuid(),
  }),
]);
const RefermerSchema = z.object({ cleId: z.uuid(), destinataire: z.uuid() });
// Un interblocage avec une capture ou une indexation, ou le verrou de création tenu plus de 2 s : l'étape se refait.
const REPRISES = ['40P01', '55P03'] as const;

// Ce que la personne a ouvert, par famille (l'ordre de FAMILLES_PARTAGE), dépôt, puis date ; jamais ce qu'on lui a
// ouvert (la règle `lire` le lui montre aussi).
export async function listPartages(ctx: TenantContext): Promise<PartageRow[]> {
  return withTenant(ctx, (tx) =>
    tx
      .select({
        cleId: partages.cleId,
        famille: clesPartage.famille,
        projet: clesPartage.projet,
        destinataire: partages.destinataire,
        creeLe: partages.creeLe,
      })
      .from(partages)
      .innerJoin(clesPartage, eq(clesPartage.id, partages.cleId))
      .where(and(eq(partages.tenantId, ctx.tenantId), eq(partages.ouvertPar, ctx.userId)))
      .orderBy(
        sql`array_position(${textArray(FAMILLES_PARTAGE)}, ${clesPartage.famille})`,
        asc(clesPartage.projet),
        asc(partages.creeLe),
      ),
  );
}

// L'onglet Partage des réglages : ce que la personne a ouvert ; sous chaque destinataire, ses dernières lectures (la
// personne, ou les membres du groupe, tous partages confondus), par id de destinataire ; et ses dépôts GitHub, les
// seuls où ses fils de code s'ouvrent.
export type SharingData = {
  partages: PartageRow[];
  lectures: Record<string, Lecture[]>;
  repos: string[];
};

// `members` et `groups` : ceux que la page lit déjà (listMembers, listGroups) ; les membres d'un groupe sont des id
// de `member`, une lecture porte l'id de son compte.
export async function readSharing(
  ctx: TenantContext,
  members: readonly MemberRow[],
  groups: readonly Groupe[],
): Promise<SharingData> {
  const [ouverts, repos] = await Promise.all([listPartages(ctx), listMemoryRepos(ctx)]);
  const lecteurs = (destinataire: string) => {
    const groupe = groups.find((g) => g.id === destinataire);
    return groupe
      ? members.filter((m) => groupe.membres.includes(m.id)).map((m) => m.userId)
      : [destinataire];
  };
  const destinataires = [...new Set(ouverts.map((p) => p.destinataire))];
  // Un fil n'a pas de titre : sa branche (filTitle), d'après sa metadata, qui ne va pas au client.
  const lectures = await Promise.all(
    destinataires.map(async (d) => {
      const lues = await lecturesChezMoi(ctx, lecteurs(d));
      return [
        d,
        lues.map(
          ({ lecteur, at, titre, kind, sourceId, metadata }): Lecture => ({
            lecteur,
            at,
            titre: kind === FIL ? filTitle({ id: sourceId, metadata: metadata ?? {} }) : titre,
            kind,
          }),
        ),
      ] as const;
    }),
  );
  return {
    partages: ouverts,
    lectures: Object.fromEntries(lectures),
    repos: repos.filter((p) => repoOf(p) !== null),
  };
}

// En trois transactions courtes (0109) : la clé, créée sous le verrou exclusif du partage de l'auteur ; le tamponnage
// de ses sources par lots jusqu'à 0, relancé à chaque « Ouvrir » (un passage interrompu se répare) ; le partage, en
// dernier, quand tout porte la clé. Ouvrir deux fois ne double rien, même en même temps : 0 dit qu'il ne reste aucune
// source sans la clé (tamponner_cle, 0109).
export async function ouvrirPartage(
  ctx: TenantContext,
  input: { famille: string; projet: string | null; destinataire: string },
): Promise<'ok' | 'invalide' | 'refuse'> {
  const parsed = OuvrirSchema.safeParse(input);
  if (!parsed.success) return 'invalide';
  const { famille, projet, destinataire } = parsed.data;
  try {
    const cle = await enReprise('partage.cle', REPRISES, () =>
      withTenant(ctx, async (tx) => {
        const { rows } = await tx.execute<{ cle: string }>(
          sql`select creer_cle_partage(${famille}, ${projet}::text, ${destinataire}::uuid) as cle`,
        );
        const cle = rows[0]?.cle;
        // creer_cle_partage rend toujours la clé, créée ou trouvée : sans elle, rien ne se tamponne ni ne s'ouvre.
        if (!cle) throw new Error('clé de partage absente après creer_cle_partage');
        return cle;
      }),
    );
    let tamponnees: number;
    do {
      tamponnees = await enReprise('partage.tampon', REPRISES, () =>
        withTenant(ctx, async (tx) => {
          const { rows } = await tx.execute<{ n: number }>(
            sql`select tamponner_cle(${cle}::uuid, ${TAMPON_LOT}) as n`,
          );
          return Number(rows[0]?.n ?? 0);
        }),
      );
    } while (tamponnees > 0);
    // Le partage verrouille le compte du destinataire : une suppression d'organisation (sa cascade tient la clé) peut
    // s'interbloquer avec lui. Refait, il ne double rien (on conflict do nothing), ou est refusé si tout est parti.
    await enReprise('partage.donner', REPRISES, () =>
      withTenant(ctx, (tx) =>
        tx.execute(sql`select donner_partage(${cle}::uuid, ${destinataire}::uuid)`),
      ),
    );
    return 'ok';
  } catch (error) {
    // 42501 : un destinataire hors de l'organisation, soi-même ou un ancien membre ; 23514 : le check de cles_partage.
    if (pgCode(error) === '42501') return 'refuse';
    if (pgCode(error) === '23514') return 'invalide';
    throw error;
  }
}

// Referme un partage de l'auteur : la règle `refermer` borne à ce qu'il a ouvert. Faux si rien n'a été refermé.
export async function refermerPartage(
  ctx: TenantContext,
  input: { cleId: string; destinataire: string },
): Promise<boolean> {
  const parsed = RefermerSchema.safeParse(input);
  if (!parsed.success) return false;
  const { cleId, destinataire } = parsed.data;
  const refermes = await withTenant(ctx, (tx) =>
    tx
      .delete(partages)
      .where(and(eq(partages.cleId, cleId), eq(partages.destinataire, destinataire)))
      .returning({ cleId: partages.cleId }),
  );
  return refermes.length > 0;
}
