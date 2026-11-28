import { and, eq, isNull, sql } from 'drizzle-orm';
import type { TenantContext } from '@/server/auth/tenant-context';
import { lecons } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import { filTitle } from '@/server/sessions/thread-read';
import { FIL, type Fil } from '@/server/sessions/threads';
import { oneLine, SOURCE_KIND_LABELS } from './labels';
import { listLessons } from './lessons';
import { restoreNote } from './notes';
import {
  type Cible,
  type HistoryVersion,
  historiesIn,
  readVersion,
  restoreVersion,
} from './versions';

// La section Mémoire du site (T55 ; D33, D34, D37, C12 et C13 du plan de la mémoire à disposition) : ce que l'auteur
// y lit, et la restauration, qui n'a lieu que là. Tout se lit sous withTenant, avec en plus le filtre de l'auteur : la
// politique equipe_lit (0057) ouvrirait sinon à un manager les fils d'un subordonné. Une version ne se montre que si
// elle est lisible (la règle de versions.ts). Ces lectures sont celles de l'auteur sur le site, pas d'un agent : rien
// n'est noté au journal (D35). Les actions du site (reglages/actions.ts) les appellent sous la session du navigateur.

// Ce que l'historique montre d'une version (C12) : son numéro, sa date, qui l'a écrite et pourquoi.
export type MemoryVersion = HistoryVersion;
export type MemoryThread = {
  id: string;
  titre: string;
  projet: string | null;
  // Fusionné dans un autre fil (D21) : il reste, masqué ailleurs, avec ses versions.
  absorbe: boolean;
  // Clos par une proposition acceptée (T61) : hors du sommaire, de la liste des fils et du rappel, il reste ici.
  clos: boolean;
  // Le numéro de sa dernière version, lisible ou non (0 sans version) : celui que « Remettre » attend (D34).
  n: number;
  versions: MemoryVersion[];
};
export type MemoryLesson = {
  id: string;
  projet: string | null;
  // Le texte et le numéro de sa dernière version, celle qu'une correction attend (D34).
  texte: string;
  n: number;
  accepteeLe: Date;
  versions: MemoryVersion[];
};
// Une note de l'agent, de `leon note` ou de `remember` (T57, D38), avec le même historique qu'un fil.
export type MemoryNote = {
  id: string;
  // Le début de son texte, sur une ligne : le titre de la source.
  titre: string;
  // L'outil qui l'a écrite, tel qu'on le lit (« Claude Code », ou le libellé du client MCP) ; null pour une note d'avant
  // ce lot, dont l'outil n'est pas connu.
  outil: string | null;
  // Le dépôt de `leon note` ; `remember` n'en a pas.
  projet: string | null;
  creeLe: Date;
  // Comme pour un fil : le numéro de sa dernière version, que « Remettre » attend (0 sans version, pour une note d'avant).
  n: number;
  versions: MemoryVersion[];
};
// Une cible de l'historique : un fil de l'auteur, une de ses notes, ou une de ses leçons non retirées.
export type MemoryTarget = { cible: 'fil' | 'note' | 'lecon'; id: string };

// Les fils de l'auteur, tous dépôts confondus, absorbés compris, du plus récent au plus ancien, avec leur historique
// lu d'un coup.
// shortcut: tous les fils, sans pagination ; à paginer si un auteur en a des centaines.
export async function listMemoryThreads(ctx: TenantContext): Promise<MemoryThread[]> {
  return withTenant(ctx, async (tx) => {
    const { rows } = await tx.execute<Fil>(sql`
      select s.id, s.metadata from sources s
      where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId} and s.kind = ${FIL}
      order by s.created_at desc, s.id`);
    const histories = await historiesIn(tx, ctx, { sourceIds: rows.map((fil) => fil.id) });
    return rows.map((fil) => {
      const projet = fil.metadata.project;
      const history = histories.get(fil.id);
      return {
        id: fil.id,
        titre: filTitle(fil),
        projet: typeof projet === 'string' ? projet : null,
        absorbe: fil.metadata.absorbe_par != null,
        clos: fil.metadata.clos_le != null,
        n: history?.n ?? 0,
        versions: history?.versions ?? [],
      };
    });
  });
}

// `metadata.outil` d'une note : un outil de code, ou `mcp:<libellé>` pour remember (notes.ts).
// La table est élargie, pas la clé : un libellé de client MCP n'est pas un kind.
const toolLabel = (outil: string | null): string | null =>
  outil === null
    ? null
    : ((SOURCE_KIND_LABELS as Record<string, string>)[outil] ?? outil.replace(/^mcp:/, ''));

// Les notes de l'auteur, du plus récent au plus ancien, avec leur historique lu d'un coup. Le filtre de l'auteur est
// celui des fils : equipe_lit (0057) montrerait sinon à un manager les notes d'un subordonné.
// shortcut: toutes les notes, sans pagination ; à paginer si un auteur en a des centaines.
export async function listMemoryNotes(ctx: TenantContext): Promise<MemoryNote[]> {
  return withTenant(ctx, async (tx) => {
    const { rows } = await tx.execute<{
      id: string;
      title: string | null;
      outil: string | null;
      projet: string | null;
      created_at: string;
    }>(sql`
      select s.id, s.title, s.metadata->>'outil' as outil, s.metadata->>'project' as projet, s.created_at
      from sources s
      where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId} and s.kind = 'mcp_remember'
      order by s.created_at desc, s.id`);
    const histories = await historiesIn(tx, ctx, { sourceIds: rows.map((note) => note.id) });
    return rows.map((note) => {
      const history = histories.get(note.id);
      return {
        id: note.id,
        titre: oneLine(note.title ?? ''),
        outil: toolLabel(note.outil),
        projet: note.projet,
        creeLe: new Date(note.created_at),
        n: history?.n ?? 0,
        versions: history?.versions ?? [],
      };
    });
  });
}

// Les leçons non retirées de l'auteur, tous dépôts confondus, dans l'ordre de D37, avec leurs versions lisibles.
export async function listMemoryLessons(ctx: TenantContext): Promise<MemoryLesson[]> {
  const lessons = await listLessons(ctx);
  const histories = await withTenant(ctx, (tx) =>
    historiesIn(tx, ctx, { leconIds: lessons.map((lesson) => lesson.id) }),
  );
  return lessons.map((lesson) => ({
    id: lesson.id,
    projet: lesson.projet,
    texte: lesson.texte,
    n: lesson.n,
    accepteeLe: lesson.accepteeLe,
    versions: histories.get(lesson.id)?.versions ?? [],
  }));
}

// Les dépôts des fils de l'auteur, une fois chacun : le choix du dépôt d'une leçon (ou « tous mes dépôts »).
export async function listMemoryRepos(ctx: TenantContext): Promise<string[]> {
  const { rows } = await withTenant(ctx, (tx) =>
    tx.execute<{ projet: string }>(sql`
      select distinct s.metadata->>'project' as projet from sources s
      where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId} and s.kind = ${FIL}
        and s.metadata->>'project' is not null
      order by 1`),
  );
  return rows.map((row) => row.projet);
}

// La cible si elle est à l'auteur : un fil, une note (que restoreNote remet par writeNote, T57), ou une leçon non
// retirée. Le kind compte : un fil ne s'ouvre pas comme une note. Sinon null : celle d'un collègue est introuvable.
async function targetOf(ctx: TenantContext, target: MemoryTarget): Promise<Cible | null> {
  return withTenant(ctx, async (tx) => {
    if (target.cible === 'lecon') {
      const [lesson] = await tx
        .select({ id: lecons.id })
        .from(lecons)
        .where(
          and(
            eq(lecons.tenantId, ctx.tenantId),
            eq(lecons.id, target.id),
            eq(lecons.ownerUserId, ctx.userId),
            isNull(lecons.retireeLe),
          ),
        );
      return lesson ? { leconId: lesson.id } : null;
    }
    const { rows } = await tx.execute<{ id: string }>(sql`
      select s.id from sources s
      where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId}
        and s.kind = ${target.cible === 'note' ? 'mcp_remember' : FIL} and s.id = ${target.id}`);
    return rows[0]?.id ?? null;
  });
}

// Le texte d'une version, si elle est lisible ; sinon null, jamais une autre à sa place (D33).
export async function readMemoryVersion(
  ctx: TenantContext,
  input: MemoryTarget & { n: number },
): Promise<(MemoryVersion & { texte: string }) | null> {
  const cible = await targetOf(ctx, input);
  const version = cible === null ? null : await readVersion(ctx, cible, input.n);
  if (!version) return null;
  const { n, texte, creeLe, ecritPar, motif } = version;
  return { n, texte, creeLe, ecritPar, motif };
}

// « Remettre cette version » (D33, C12) : v(depuis+1), écrite par l'humain, avec le texte et les entrées de la version
// n, si elle est lisible et que la dernière est encore `depuis` (compare-and-set, D34). Rien n'est effacé. Sinon
// « depassee » (modifiée entre-temps) ou « introuvable ».
export async function restoreMemoryVersion(
  ctx: TenantContext,
  input: MemoryTarget & { n: number; depuis: number },
): Promise<{ n: number } | 'depassee' | 'introuvable'> {
  const cible = await targetOf(ctx, input);
  if (cible === null) return 'introuvable';
  const { n, depuis } = input;
  // Une note se remet par le chemin de writeNote, qui réécrit aussi son tour indexé (T57) ; un fil ou une leçon, par
  // restoreVersion.
  const restored =
    input.cible === 'note' && typeof cible === 'string'
      ? await restoreNote(ctx, { note: cible, n, depuis })
      : await restoreVersion(ctx, {
          ...(typeof cible === 'string' ? { sourceId: cible } : cible),
          n,
          depuis,
        });
  if (typeof restored === 'object' || restored === 'depassee') return restored;
  // « gardee » ne vaut que pour la liste du serveur ; « illisible » : la version n'est pas à montrer.
  return 'introuvable';
}
