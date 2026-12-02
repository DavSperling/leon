import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { SourceKind } from '@/capture/turn';
import type { TenantContext } from '@/server/auth/tenant-context';
import { lecons, readLog, sources } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';

// Journal : qui a lu quelle source (et quel passage), ou quelle leçon (0066), avec quel assistant, quel outil, et dans
// quelle session quand elle est connue. Sous la RLS, une lecture dont l'ACL (celle de la source au moment de la lecture)
// n'est pas visible est omise. Une lecture faite par un partage (0108) se note au lecteur et à l'auteur, que l'onglet
// Partage de l'auteur relit (lecturesChezMoi).

export type ReadTool = (typeof readLog.tool.enumValues)[number];

// Note qu'un assistant a reçu ces sources (et ces passages), une ligne par lecture distincte, chacune avec l'accès qu'a sa
// source à cet instant : seuls ceux qui la voient voient la lecture ; une ligne lue par un partage, avec [lecteur,
// auteur]. Rend les sources notées ; une source que le lecteur ne voit pas (inconnue, privée à un autre, devenue
// invisible entre sa lecture et ce journal) n'est pas notée, et l'appelant ne rend alors pas ce qu'il en a lu. `whole` :
// tout ou rien, pour une lecture qui ne se rend qu'entière (le point du matin) ; une seule source invisible et rien
// n'est noté. `ouvertesSeules` : seules les lectures par partage se notent (et se rendent). Une leçon se note par
// `lecon_id`, avec son accès ; celle d'un autre n'est pas notée.
export async function recordReads(
  ctx: TenantContext,
  input: {
    tool: ReadTool;
    client: string;
    session?: string | null;
    reads: ReadonlyArray<{ sourceId: string; passageId?: string | null } | { leconId: string }>;
    whole?: boolean;
    ouvertesSeules?: boolean;
  },
): Promise<Set<string>> {
  if (input.reads.length === 0) return new Set();
  // Une ligne par paire (source, passage), ou par leçon : une source lue deux fois dans un appel (entrée de deux états)
  // ne multiplie pas le journal, que l'état du modèle relit (sources_lues_pendant).
  const reads = [
    ...new Map(
      input.reads.map((read) => [
        'leconId' in read ? `lecon:${read.leconId}` : `${read.sourceId}/${read.passageId ?? ''}`,
        read,
      ]),
    ).values(),
  ];
  const idOf = (read: (typeof reads)[number]) => ('leconId' in read ? read.leconId : read.sourceId);
  const sourceIds = [
    ...new Set(reads.flatMap((read) => ('leconId' in read ? [] : [read.sourceId]))),
  ];
  const leconIds = [...new Set(reads.flatMap((read) => ('leconId' in read ? [read.leconId] : [])))];
  // Une ligne lue par un partage (0108), que le lecteur ne voit pas par son accès : la lecture se note au lecteur et à
  // l'auteur, marquée : tenant_acl laisse écrire la première, l'onglet Partage de l'auteur la relit, et elle n'entre
  // jamais dans les états des fils du lecteur (sources_lues_pendant).
  const parPartage = sql<boolean>`(${sources.clePartage} = any(app_partages()) and not (${sources.acl} && app_principals()))`;
  const acl = sql<string[]>`case when ${parPartage}
    then array[${ctx.userId}::uuid, ${sources.ownerUserId}] else ${sources.acl} end`;
  return withTenant(ctx, async (tx) => {
    const visible = [
      ...(sourceIds.length > 0
        ? await tx
            .select({ id: sources.id, acl, parPartage })
            .from(sources)
            .where(inArray(sources.id, sourceIds))
        : []),
      // Une leçon ne se lit que par son auteur (C13), en plus de la RLS.
      ...(leconIds.length > 0
        ? (
            await tx
              .select({ id: lecons.id, acl: lecons.acl })
              .from(lecons)
              .where(and(inArray(lecons.id, leconIds), eq(lecons.ownerUserId, ctx.userId)))
          ).map((row) => ({ ...row, parPartage: false }))
        : []),
    ];
    if (input.whole && visible.length < sourceIds.length + leconIds.length)
      return new Set<string>();
    const noted = new Map(
      visible.filter((row) => row.parPartage || !input.ouvertesSeules).map((row) => [row.id, row]),
    );
    const rows = reads.flatMap((read) => {
      const row = noted.get(idOf(read));
      return row
        ? [
            {
              tenantId: ctx.tenantId,
              userId: ctx.userId,
              client: input.client,
              tool: input.tool,
              session: input.session ?? null,
              ...('leconId' in read
                ? { leconId: read.leconId }
                : { sourceId: read.sourceId, passageId: read.passageId ?? null }),
              acl: row.acl,
              parPartage: row.parPartage,
            },
          ]
        : [];
    });
    if (rows.length > 0) await tx.insert(readLog).values(rows);
    return new Set(noted.keys());
  });
}

export const LECTURES_MAX = 20;

export type Lecture = { lecteur: string; at: Date; titre: string | null; kind: SourceKind };

// Les LECTURES_MAX dernières lectures, par partage, des sources de l'auteur courant faites par l'un des `lecteurs`
// (la personne destinataire, ou les membres d'un groupe destinataire), les plus récentes d'abord.
export async function lecturesChezMoi(
  ctx: TenantContext,
  lecteurs: readonly string[],
): Promise<Lecture[]> {
  if (lecteurs.length === 0) return [];
  return withTenant(ctx, (tx) =>
    tx
      .select({ lecteur: readLog.userId, at: readLog.at, titre: sources.title, kind: sources.kind })
      .from(readLog)
      .innerJoin(
        sources,
        and(eq(sources.tenantId, readLog.tenantId), eq(sources.id, readLog.sourceId)),
      )
      .where(
        and(
          eq(readLog.tenantId, ctx.tenantId),
          eq(readLog.parPartage, true),
          inArray(readLog.userId, [...lecteurs]),
          ne(readLog.userId, ctx.userId),
          eq(sources.ownerUserId, ctx.userId),
        ),
      )
      .orderBy(desc(readLog.at), desc(readLog.id))
      .limit(LECTURES_MAX),
  );
}
