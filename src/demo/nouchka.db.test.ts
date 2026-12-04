import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readWeek } from '@/server/agenda/agenda';
import { principalsFor, resolveTenantContext } from '@/server/auth/tenant-context';
import { gatherBriefingMaterial } from '@/server/briefing/gather';
import { members, organizations, users } from '@/server/db/schema/auth';
import { connections } from '@/server/db/schema/connections';
import { ingestRuns, sources, turns } from '@/server/db/schema/memory';
import { reportingLines } from '@/server/db/schema/organisation';
import { reponsesAgent } from '@/server/db/schema/portrait';
import { withTenant } from '@/server/db/with-tenant';
import { buildFiche } from '@/server/portrait/fiche';
import { answerProposal } from '@/server/portrait/propositions';
import { MESSAGE, PART } from '@/server/portrait/sent-mails';
import { readWaitingMails } from '@/server/portrait/waiting-mails';
import { textArray } from '@/server/search/filters-sql';
import { indexIngestRun } from '@/server/search/index-run';
import { adminDb } from '@/test/db';
import { createTestTenant } from '@/test/fixtures';
import {
  createNouchka,
  deleteNouchka,
  indexingState,
  NOUCHKA,
  NOUCHKA_HOME,
  NOUCHKA_SLUG,
} from './nouchka';

// La file de l'indexation est simulée : les runs restent « queued ». Le passage des brouillons aussi.
vi.mock('@/server/pipeline/queue');
vi.mock('@/server/portrait/brouillons-queue', () => ({ requestBrouillons: vi.fn() }));

// Un seul fichier touche à l'organisation « nouchka » et au domaine nouchka.com : ses tests s'exécutent dans l'ordre.

const HASH = 'hachage-de-test';
const RIEMANN = 'riemann.poincare@nouchka.com';
const KURT = 'kurt.godel@nouchka.com';
const EMMY = 'emmy.noether@nouchka.com';
// Le jour de l'enregistrement : une semaine après celui des données (2026-12-04), les jours de la semaine gardés.
const DAY = '2026-12-11';
const DAY_MS = 24 * 60 * 60 * 1000;
const later = (iso: string) => new Date(Date.parse(iso) + 7 * DAY_MS).toISOString();
// L'après-midi du jour de l'enregistrement, à Paris : après le dernier mail reçu.
const RECORDING = new Date('2026-12-11T18:00:00+01:00');
const RESTRICTED = [
  'channel:DM Kurt Gödel:2026-12-08',
  'file:drive-salary-bands',
  'file:drive-november-numbers',
];
const KINDS = { gmail: 10, slack: 13, linear: 5, drive: 5, outlook: 8 };

let tenantId: string;
let ids: Map<string, string>; // e-mail → user.id

async function people() {
  return adminDb
    .select({
      userId: users.id,
      memberId: members.id,
      email: users.email,
      emailVerified: users.emailVerified,
      locale: users.locale,
      role: members.role,
      department: members.department,
      job: members.job,
      onboardedAt: members.onboardedAt,
    })
    .from(users)
    .innerJoin(members, eq(members.userId, users.id))
    .where(eq(members.organizationId, tenantId));
}

async function sourcesOf(tenant: string) {
  return adminDb
    .select({
      id: sources.id,
      kind: sources.kind,
      externalId: sources.externalId,
      acl: sources.acl,
    })
    .from(sources)
    .where(eq(sources.tenantId, tenant));
}

async function turnsOf(externalId: string) {
  const [source] = (await sourcesOf(tenantId)).filter((s) => s.externalId === externalId);
  if (!source) throw new Error(`source ${externalId} introuvable`);
  return adminDb
    .select({
      externalId: turns.externalId,
      role: turns.role,
      text: turns.text,
      authorName: turns.authorName,
      authorEmail: turns.authorEmail,
      authorSide: turns.authorSide,
      ts: turns.ts,
      acl: turns.acl,
    })
    .from(turns)
    .where(eq(turns.sourceId, source.id))
    .orderBy(turns.ts, turns.createdAt);
}

const sorted = (list: string[]) => [...list].sort();
const id = (email: string) => {
  const found = ids.get(email);
  if (!found) throw new Error(`${email} introuvable`);
  return found;
};

const riemann = async () => {
  const ctx = await resolveTenantContext(id(RIEMANN), tenantId);
  if (!ctx) throw new Error('Riemann hors de l’espace');
  return ctx;
};

beforeAll(async () => {
  const created = await createNouchka(adminDb, HASH, DAY);
  tenantId = created.tenantId;
  ids = new Map((await people()).map((p) => [p.email, p.userId]));
});

afterAll(async () => {
  await deleteNouchka(adminDb);
});

describe('createNouchka', () => {
  it('crée l’organisation, ses six personnes et le seul compte qui se connecte', async () => {
    const orgs = await adminDb
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, NOUCHKA_SLUG));
    expect(orgs).toEqual([{ id: tenantId }]);

    const rows = await people();
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.emailVerified).toBe(true);
      expect(row.locale).toBe('en');
      expect(row.onboardedAt).not.toBeNull();
      expect(row.role).toBe(row.email === RIEMANN ? 'owner' : 'member');
    }
    // Un poste de la liste de l'app, pas le titre libre : la page Équipe afficherait « Other ».
    const riemann = rows.find((row) => row.email === RIEMANN);
    expect([riemann?.department, riemann?.job]).toEqual(['leadership', 'ceo']);

    const accounts = await adminDb.execute<{
      userId: string;
      providerId: string;
      password: string;
    }>(
      sql`select "userId", "providerId", password from account
          where "userId" = any(${textArray([...ids.values()])}::uuid[])`,
    );
    expect(accounts.rows).toEqual([
      { userId: id(RIEMANN), providerId: 'credential', password: HASH },
    ]);
  });

  it('rattache chacun à son manager', async () => {
    const rows = await people();
    const emailOf = new Map(rows.map((row) => [row.memberId, row.email]));
    const lines = await adminDb
      .select({ memberId: reportingLines.memberId, managerId: reportingLines.managerId })
      .from(reportingLines)
      .where(eq(reportingLines.tenantId, tenantId));
    const expected = NOUCHKA.members.flatMap((m) => (m.manager ? [`${m.email}>${m.manager}`] : []));
    expect(lines).toHaveLength(5);
    expect(
      sorted(lines.map((l) => `${emailOf.get(l.memberId)}>${emailOf.get(l.managerId)}`)),
    ).toEqual(sorted(expected));
  });

  it('crée cinq connexions de Riemann, jamais relevées, partagées à l’équipe', async () => {
    const rows = await adminDb
      .select({
        provider: connections.provider,
        label: connections.label,
        createdBy: connections.createdBy,
        nextSyncAt: connections.nextSyncAt,
        partage: connections.partage,
        status: connections.status,
      })
      .from(connections)
      .where(eq(connections.tenantId, tenantId));
    expect(sorted(rows.map((r) => r.provider))).toEqual([
      'drive',
      'gmail',
      'linear',
      'outlook',
      'slack',
    ]);
    // Slack en « pseudo (espace) » : Leon y lit le nom des mentions « @Riemann » (search/people.ts).
    expect(rows.find((r) => r.provider === 'slack')?.label).toBe('Riemann (Nouchka)');
    for (const row of rows) {
      expect(row).toMatchObject({ createdBy: id(RIEMANN), nextSyncAt: null, status: 'active' });
      expect(row.partage).toEqual([tenantId]);
    }
  });

  it('range les éléments des deux fichiers par outil, le restreint à Riemann et Kurt seuls', async () => {
    const rows = await sourcesOf(tenantId);
    expect(rows).toHaveLength(41);
    const kinds = Object.fromEntries(
      Object.keys(KINDS).map((kind) => [kind, rows.filter((r) => r.kind === kind).length]),
    );
    expect(kinds).toEqual(KINDS);

    const pair = sorted([id(RIEMANN), id(KURT)]);
    for (const row of rows) {
      const restricted = RESTRICTED.includes(row.externalId);
      expect(sorted(row.acl)).toEqual(restricted ? pair : [tenantId]);
      for (const turn of await turnsOf(row.externalId))
        expect(sorted(turn.acl)).toEqual(restricted ? pair : [tenantId]);
    }
    expect(rows.filter((r) => RESTRICTED.includes(r.externalId))).toHaveLength(3);
    const runs = await adminDb
      .select({ acl: ingestRuns.acl })
      .from(ingestRuns)
      .where(eq(ingestRuns.tenantId, tenantId));
    expect(runs).toHaveLength(41);
    expect(runs.filter((r) => sorted(r.acl).join() === pair.join())).toHaveLength(3);
  });

  it('écrit un fil de mails avec ses auteurs et ses dates décalées ; seul Riemann, à qui est la boîte, est de l’équipe', async () => {
    const thread = await turnsOf('thread:gmail-halden-001');
    expect(
      thread.map((t) => [t.authorName, t.authorEmail, t.authorSide, t.ts.toISOString()]),
    ).toEqual([
      ['Sophie Germain', 'sophie.germain@nouchka.com', null, later('2026-11-17T09:02:00.000Z')],
      [
        'Grace Holloway',
        'grace.holloway@thehalden.example',
        null,
        later('2026-11-18T20:37:00.000Z'),
      ],
      ['Sophie Germain', 'sophie.germain@nouchka.com', null, later('2026-11-19T08:10:00.000Z')],
    ]);
    expect(thread[1]?.text).toContain('all 600 dinner plates');
    const reply = await turnsOf('thread:added-gmail-ostra-000');
    expect(reply.map((t) => [t.authorName, t.authorSide])).toEqual([
      ['Marco Ruiz', null],
      ['Riemann Poincaré', 'team'],
    ]);
  });

  it('donne à chaque mail un identifiant que lit l’Accueil : un message par mail, pas un morceau', async () => {
    const gmail = (await sourcesOf(tenantId)).filter((s) => s.kind === 'gmail');
    const mails = (await Promise.all(gmail.map((s) => turnsOf(s.externalId)))).flat();
    expect(mails).toHaveLength(15);
    for (const { externalId } of mails) {
      expect(new RegExp(MESSAGE).exec(externalId)?.[0]).toBe(externalId.split('#')[0]);
      expect(new RegExp(PART).test(externalId)).toBe(false);
    }
  });

  it('écrit un échange Slack avec ses réponses', async () => {
    const day = await turnsOf('channel:ops:2026-11-26');
    expect(day.map((t) => t.authorName)).toEqual([
      'Sophie Germain',
      'Emmy Noether',
      'Riemann Poincaré',
    ]);
    expect(day[0]?.text).toContain('Halden accepted the split');
  });

  it('écrit un ticket Linear : état, description, puis commentaires, celui du second fichier en dernier', async () => {
    const issue = await turnsOf('issue:linear-NOU-148');
    expect(issue.map((t) => [t.role, t.authorName])).toEqual([
      ['document', 'Sophie Germain'],
      ['participant', 'Kurt Gödel'],
      ['participant', 'Emmy Noether'],
      ['document', 'Sophie Germain'],
      ['participant', 'Emmy Noether'],
    ]);
    expect(issue.at(-1)?.text).toContain('520 of 600 dinner plates');
    const etat = issue.find((t) => t.text.startsWith('Status:'));
    expect(etat?.text).toBe('Status: In Progress · Assignee: Emmy Noether');
    expect(etat?.ts.toISOString()).toBe(later('2026-12-03T17:10:00.000Z'));
  });

  it('écrit les réunions dans l’agenda Outlook de Riemann : « Cette semaine » en lit six, sans modèle', async () => {
    const week = await readWeek(await riemann(), RECORDING);
    expect(week.days[0]).toBe('2026-12-07');
    expect(week.rendezVous.map((r) => [r.debut, r.fin, r.titre])).toEqual([
      ['2026-12-07T10:00', '2026-12-07T10:45', 'Weekly ops'],
      ['2026-12-08T16:00', '2026-12-08T16:30', 'Holiday campaign review'],
      ['2026-12-09T11:00', '2026-12-09T11:30', 'Investor update prep'],
      ['2026-12-10T17:00', '2026-12-10T17:30', 'Call with Grace Holloway (The Halden)'],
      ['2026-12-11T15:00', '2026-12-11T15:45', 'Studio walkthrough: batch 1 quality check'],
      ['2026-12-11T17:30', '2026-12-11T18:00', 'Pricing note review with Kurt'],
    ]);
    expect(week.rendezVous[3]).toMatchObject({
      avec: 'Riemann Poincaré, Sophie Germain, Grace Holloway',
      outil: 'outlook',
    });
    // Les deux de la semaine suivante n'y sont pas.
    const next = await readWeek(await riemann(), new Date(RECORDING.getTime() + 7 * DAY_MS));
    expect(next.rendezVous.map((r) => r.titre)).toEqual([
      'Ceramicist interviews (3)',
      'Pay Brooklyn Design Market invoice',
    ]);
  });

  it('trouve les cinq mails qui attendent la réponse de Riemann, celui de Kurt compris', async () => {
    const waiting = await readWaitingMails(await riemann(), RECORDING);
    expect(waiting.map((mail) => mail.subject)).toEqual([
      'Interview request: French ceramics in the US',
      'Pricing note: draft before you send ?',
      'Photos of batch 1 ?',
      'Reminder: invoice due Dec 15, extra badge approved',
      'Reorder for March: 300 bowls',
    ]);
  });

  it('donne au point du matin de quoi dire, quel que soit le projet : les messages Slack qui mentionnent @Riemann', async () => {
    // L'indexation que ferait le serveur, sans vecteurs : les mentions se cherchent dans les passages.
    const runs = await adminDb
      .select({ id: ingestRuns.id })
      .from(ingestRuns)
      .where(eq(ingestRuns.tenantId, tenantId));
    for (const run of runs)
      await indexIngestRun(
        { ingestRunId: run.id, tenantId, userId: id(RIEMANN) },
        { embedder: null },
      );
    const material = await gatherBriefingMaterial(
      await riemann(),
      'dossier:0123456789abcdef',
      RECORDING,
    );
    expect(sorted(material.mentions.map((mention) => mention.source.title ?? ''))).toEqual([
      'Photos of batch 1 for Grace',
      'Rejects back in the kiln',
    ]);
  });

  it('cache le restreint à Emmy, le montre à Kurt (RLS)', async () => {
    const visible = async (email: string) => {
      const userId = id(email);
      const ctx = { tenantId, userId, principals: await principalsFor(userId, tenantId) };
      const rows = await withTenant(ctx, (tx) =>
        tx
          .select({ externalId: sources.externalId })
          .from(sources)
          .where(eq(sources.tenantId, tenantId)),
      );
      const seenTurns = await withTenant(ctx, (tx) =>
        tx.select({ id: turns.id }).from(turns).where(eq(turns.tenantId, tenantId)),
      );
      return { sources: rows.map((r) => r.externalId), turns: seenTurns.length };
    };
    const emmy = await visible(EMMY);
    const kurt = await visible(KURT);
    expect(emmy.sources).toHaveLength(38);
    expect(emmy.sources.filter((s) => RESTRICTED.includes(s))).toEqual([]);
    expect(sorted(kurt.sources.filter((s) => RESTRICTED.includes(s)))).toEqual(sorted(RESTRICTED));
    expect(kurt.turns - emmy.turns).toBe(3);
  });

  it('se relance sans rien doubler', async () => {
    const again = await createNouchka(adminDb, HASH, DAY);
    tenantId = again.tenantId;
    ids = new Map((await people()).map((p) => [p.email, p.userId]));
    expect(again).toMatchObject({ people: 6, connections: 5, sources: 41, turns: 67, shift: 7 });
    expect(again.loginId).toBe(id(RIEMANN));
    expect(await people()).toHaveLength(6);
    expect(await sourcesOf(tenantId)).toHaveLength(41);
    const all = await adminDb
      .select({ id: users.id })
      .from(users)
      .where(like(users.email, '%@nouchka.com'));
    expect(all).toHaveLength(6);
    expect(await indexingState(adminDb, tenantId)).toEqual({
      pending: 41,
      failed: 0,
      error: null,
      passages: 0,
      vectors: 0,
    });
  });

  it('refuse des données hors du domaine, sans rien écrire', async () => {
    const outside = { ...NOUCHKA, workspace: { ...NOUCHKA.workspace, domain: 'example.com' } };
    await expect(createNouchka(adminDb, HASH, DAY, outside)).rejects.toThrow(
      'must stay in nouchka.com',
    );
    await expect(createNouchka(adminDb, HASH, '2026-12-32')).rejects.toThrow('Not a day');
    expect(await sourcesOf(tenantId)).toHaveLength(41);
  });

  it('refuse deux éléments du même identifiant, et un commentaire sans son ticket, sans rien écrire', async () => {
    const [first] = NOUCHKA.items;
    if (!first) throw new Error('aucun élément');
    const twice = { ...NOUCHKA, items: [...NOUCHKA.items, first] };
    await expect(createNouchka(adminDb, HASH, DAY, twice)).rejects.toThrow('is a second');
    const orphan = {
      ...NOUCHKA_HOME,
      items: [
        {
          id: 'comment-orphan',
          source: 'linear' as const,
          kind: 'comment' as const,
          parent: 'linear-NOU-999',
          author: RIEMANN,
          created_at: '2026-12-03T18:10:00+01:00',
          body: 'No such issue.',
          visible_to: 'workspace' as const,
        },
      ],
    };
    await expect(createNouchka(adminDb, HASH, DAY, NOUCHKA, orphan)).rejects.toThrow(
      'has no Linear issue linear-NOU-999',
    );
    expect(await sourcesOf(tenantId)).toHaveLength(41);
  });

  it('refuse quand un compte nouchka.com est membre d’une autre organisation', async () => {
    const other = await createTestTenant([]);
    await adminDb.insert(members).values({
      organizationId: other.tenantId,
      userId: id(EMMY),
      role: 'member',
      createdAt: new Date(),
    });
    try {
      await expect(createNouchka(adminDb, HASH, DAY)).rejects.toThrow('Refused');
      await expect(deleteNouchka(adminDb)).rejects.toThrow('Refused');
      expect(await sourcesOf(tenantId)).toHaveLength(41);
    } finally {
      await adminDb.delete(organizations).where(eq(organizations.id, other.tenantId));
    }
  });

  it('refuse quand un compte nouchka.com n’est pas un membre des données : on n’efface jamais un inconnu', async () => {
    const [stranger] = await adminDb
      .insert(users)
      .values({ name: 'Inconnu', email: 'stranger@nouchka.com', emailVerified: true })
      .returning({ id: users.id });
    try {
      await expect(createNouchka(adminDb, HASH, DAY)).rejects.toThrow(
        'not one of the demo members',
      );
      await expect(deleteNouchka(adminDb)).rejects.toThrow('not one of the demo members');
      expect(await sourcesOf(tenantId)).toHaveLength(41);
      expect(await people()).toHaveLength(6);
    } finally {
      if (stranger) await adminDb.delete(users).where(eq(users.id, stranger.id));
    }
  });

  it('donne à Riemann une fiche qui montre ses réponses : il peut dire oui aux brouillons de réponse', async () => {
    const ctx = await riemann();
    // La fiche lit les mails envoyés des 90 jours qui précèdent maintenant : maintenant est le jour de l'enregistrement.
    vi.useFakeTimers({ toFake: ['Date'], now: RECORDING });
    try {
      await buildFiche(ctx);
    } finally {
      vi.useRealTimers();
    }
    expect(await answerProposal(ctx, 'brouillon-reponse', true)).toBe(true);
    const answers = await adminDb
      .select({ agent: reponsesAgent.agent, oui: reponsesAgent.oui })
      .from(reponsesAgent)
      .where(and(eq(reponsesAgent.tenantId, tenantId), eq(reponsesAgent.userId, id(RIEMANN))));
    expect(answers).toEqual([{ agent: 'brouillon-reponse', oui: true }]);
  });
});

describe('indexingState', () => {
  it('compte à part les runs en échec, avec l’erreur de l’un d’eux', async () => {
    await adminDb
      .update(ingestRuns)
      .set({ status: 'failed', error: 'Error: embeddings refusés' })
      .where(eq(ingestRuns.tenantId, tenantId));
    expect(await indexingState(adminDb, tenantId)).toMatchObject({
      pending: 0,
      failed: 41,
      error: 'Error: embeddings refusés',
    });
  });
});

describe('deleteNouchka', () => {
  it('efface tout l’espace et ses comptes, puis ne trouve plus rien', async () => {
    const userIds = [...ids.values()];
    const deleted = await deleteNouchka(adminDb);
    expect(deleted).toEqual({ organizations: 1, users: 6, connections: 5, sources: 41, turns: 67 });

    expect(await sourcesOf(tenantId)).toEqual([]);
    expect(await adminDb.select().from(turns).where(eq(turns.tenantId, tenantId))).toEqual([]);
    expect(
      await adminDb.select().from(ingestRuns).where(eq(ingestRuns.tenantId, tenantId)),
    ).toEqual([]);
    expect(
      await adminDb.select().from(connections).where(eq(connections.tenantId, tenantId)),
    ).toEqual([]);
    // Ce que l'Accueil écrit pour Riemann part aussi, par l'espace comme par ses comptes.
    for (const table of ['briefings', 'brouillons', 'agendas', 'lignes_fiche', 'reponses_agent']) {
      const { rows } = await adminDb.execute(
        sql`select 1 from ${sql.identifier(table)}
            where tenant_id = ${tenantId} or user_id = any(${textArray(userIds)}::uuid[])`,
      );
      expect(rows, table).toEqual([]);
    }
    expect(await adminDb.select().from(users).where(like(users.email, '%@nouchka.com'))).toEqual(
      [],
    );
    expect(await adminDb.select().from(members).where(inArray(members.userId, userIds))).toEqual(
      [],
    );
    const accounts = await adminDb.execute(
      sql`select 1 from account where "userId" = any(${textArray(userIds)}::uuid[])`,
    );
    expect(accounts.rows).toEqual([]);
    expect(
      await adminDb.select().from(organizations).where(eq(organizations.slug, NOUCHKA_SLUG)),
    ).toEqual([]);

    expect(await deleteNouchka(adminDb)).toEqual({
      organizations: 0,
      users: 0,
      connections: 0,
      sources: 0,
      turns: 0,
    });
  });
});
