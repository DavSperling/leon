import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { nextDays, parisTime } from '@/lib/agenda';
import { briefKey } from '@/lib/brief';
import type { TenantContext } from '@/server/auth/tenant-context';
import {
  deleteDiscussion,
  getDiscussion,
  saveReply,
  startReply,
} from '@/server/discussion/discussions';
import { DAILY_CAPS } from '@/server/llm/daily-cap';
import { adminPool } from '@/test/db';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { seedRun } from '@/test/seed-search';
import { declineBrief, prepareBrief, readBriefMarks, readBriefOffers } from './briefs';

// Le brief avant rendez-vous, sous les droits de chacun : ce que la fenêtre propose, « Préparer » (la discussion
// commencée par Leon et son lien), « Pas besoin », et l'état de chaque brief pour le calendrier.

const HOUR = 3_600_000;
const tenantIds: string[] = [];
let alice: TenantContext;
let bob: TenantContext;
const now = new Date();
const days = nextDays(now, 15);

// Une réunion de l'agenda Outlook à `iso` (UTC, « 2026-12-10T09:00:00Z »), comme l'écrit le connecteur ; rend sa clé.
async function meeting(owner: TenantContext, iso: string, title = 'Revue trimestrielle') {
  const { sourceId } = await seedRun(owner, {
    kind: 'outlook',
    title,
    metadata: {
      nature: 'reunion',
      url: 'https://outlook.example/ev',
      origin: { participants: 'Julie Martin' },
    },
    turns: [{ text: `Début : ${iso}`, ts: now, role: 'document' as const }],
    status: 'done',
  });
  return `${sourceId}|${parisTime(new Date(iso))}`;
}
const ahead = (i: number) => `${days[i]}T09:00:00Z`;
const utc = (instant: Date) => instant.toISOString().replace(/\.\d{3}Z$/, 'Z');
const discussionsOf = async (owner: TenantContext) =>
  (
    await adminPool.query(
      'select id, title from discussions where user_id = $1 order by created_at',
      [owner.userId],
    )
  ).rows as Array<{ id: string; title: string }>;

beforeAll(async () => {
  const team = await newTeam(['Alice Martin', 'Bob Durand'], tenantIds);
  [alice, bob] = team.members as [TenantContext, TenantContext];
});

beforeEach(async () => {
  await adminPool.query('delete from briefs_rendez_vous where tenant_id = any($1)', [tenantIds]);
  await adminPool.query('delete from discussions where tenant_id = any($1)', [tenantIds]);
  await adminPool.query('delete from reponses_agent where tenant_id = any($1)', [tenantIds]);
  await adminPool.query('delete from appels_par_jour where user_id = any($1)', [
    [alice.userId, bob.userId],
  ]);
  await adminPool.query('delete from sources where tenant_id = any($1)', [tenantIds]);
});

afterAll(async () => {
  await adminPool.query('delete from appels_par_jour where user_id = any($1)', [
    [alice.userId, bob.userId],
  ]);
  await dropTeams(tenantIds);
});

describe('readBriefOffers', () => {
  it('propose ses rendez-vous à venir sans réponse, pas les passés ni ceux d’un collègue', async () => {
    const soon = await meeting(alice, ahead(2));
    await meeting(alice, utc(new Date(now.getTime() - 2 * HOUR)), 'Déjà passée');
    await meeting(bob, ahead(3), 'Réunion de Bob');
    const offers = await readBriefOffers(alice, now);
    expect(offers.map(briefKey)).toEqual([soon]);
    expect(offers[0]).toMatchObject({
      titre: 'Revue trimestrielle',
      avec: 'Julie Martin',
      outil: 'outlook',
    });
  });

  it('ne propose plus un rendez-vous écarté ou préparé', async () => {
    const skipped = await meeting(alice, ahead(2));
    const prepared = await meeting(alice, ahead(4), 'Point Acme');
    await declineBrief(alice, skipped);
    expect(await prepareBrief(alice, prepared, 'fr', now)).toMatchObject({ ok: true });
    expect(await readBriefOffers(alice, now)).toEqual([]);
  });

  it('allumé sans réponse ; ne propose plus rien quand elle a coupé l’agent', async () => {
    await meeting(alice, ahead(2));
    expect(await readBriefOffers(alice, now)).toHaveLength(1);
    await adminPool.query(
      `insert into reponses_agent (tenant_id, user_id, agent, oui, acl)
       values ($1, $2, 'brief-rendez-vous', false, array[$2]::uuid[])`,
      [alice.tenantId, alice.userId],
    );
    expect(await readBriefOffers(alice, now)).toEqual([]);
  });
});

describe('prepareBrief', () => {
  it('commence la discussion du brief avec la question de Leon, et la lie au rendez-vous', async () => {
    const key = await meeting(alice, ahead(2));
    const result = await prepareBrief(alice, key, 'fr', now);
    if (!('ok' in result)) throw new Error(`refusé : ${result.error}`);
    const found = await getDiscussion(alice, result.discussionId);
    expect(found?.discussion.title).toMatch(/^Brief · Revue trimestrielle · /);
    expect(found?.messages.map((m) => [m.role, m.content])).toEqual([['user', result.question]]);
    expect(result.question).toContain(
      '<agenda>\nTitre : Revue trimestrielle\nAvec : Julie Martin\n</agenda>',
    );
    const { rows } = await adminPool.query(
      'select decision, discussion_id from briefs_rendez_vous where user_id = $1 and cle = $2',
      [alice.userId, key],
    );
    expect(rows).toEqual([{ decision: 'prepare', discussion_id: result.discussionId }]);
  });

  it('« Refaire » : une nouvelle discussion, liée à la place de l’ancienne, qui reste', async () => {
    const key = await meeting(alice, ahead(2));
    const first = await prepareBrief(alice, key, 'en', now);
    const second = await prepareBrief(alice, key, 'en', now);
    if (!('ok' in first) || !('ok' in second)) throw new Error('refusé');
    expect((await discussionsOf(alice)).map((d) => d.id)).toEqual([
      first.discussionId,
      second.discussionId,
    ]);
    expect(await readBriefMarks(alice, [key])).toEqual({
      [key]: { discussionId: second.discussionId, etat: 'pas-abouti' },
    });
  });

  it('refuse une clé qui n’est pas un de ses rendez-vous, sans rien créer ni compter', async () => {
    const bobs = await meeting(bob, ahead(2));
    const unknown = `0b9c1f8e-4f3a-4c4e-9a59-3c2b1d0e8f7a|${days[2]}T10:00`;
    expect(await prepareBrief(alice, bobs, 'fr', now)).toEqual({ error: 'introuvable' });
    expect(await prepareBrief(alice, unknown, 'fr', now)).toEqual({ error: 'introuvable' });
    expect(await discussionsOf(alice)).toEqual([]);
    const { rows } = await adminPool.query(
      `select 1 from appels_par_jour where user_id = $1 and etape = 'brief'`,
      [alice.userId],
    );
    expect(rows).toEqual([]);
  });

  it('s’arrête au plafond du jour, sans créer de discussion', async () => {
    const key = await meeting(alice, ahead(2));
    await adminPool.query(
      `insert into appels_par_jour (user_id, etape, jour, nombre)
       values ($1, 'brief', (now() at time zone 'UTC')::date, $2)`,
      [alice.userId, DAILY_CAPS.brief],
    );
    expect(await prepareBrief(alice, key, 'fr', now)).toEqual({ error: 'plafond' });
    expect(await discussionsOf(alice)).toEqual([]);
  });
});

describe('declineBrief', () => {
  it('garde « Pas besoin », sans écraser un brief déjà préparé', async () => {
    const key = await meeting(alice, ahead(2));
    expect(await prepareBrief(alice, key, 'fr', now)).toMatchObject({ ok: true });
    await declineBrief(alice, key);
    const { rows } = await adminPool.query(
      'select decision from briefs_rendez_vous where user_id = $1',
      [alice.userId],
    );
    expect(rows).toEqual([{ decision: 'prepare' }]);
  });
});

describe('readBriefMarks', () => {
  it('pas abouti sans réponse, en cours quand Leon y répond, prêt une fois la réponse gardée', async () => {
    const key = await meeting(alice, ahead(2));
    const result = await prepareBrief(alice, key, 'fr', now);
    if (!('ok' in result)) throw new Error('refusé');
    const id = result.discussionId;
    expect(await readBriefMarks(alice, [key])).toEqual({
      [key]: { discussionId: id, etat: 'pas-abouti' },
    });
    // les réponses en cours de ce processus (discussion/agent.ts)
    const replying = (globalThis as unknown as Record<symbol, Set<string> | undefined>)[
      Symbol.for('leon.discussion.replying')
    ];
    replying?.add(`${alice.userId}:${id}`);
    try {
      expect((await readBriefMarks(alice, [key]))[key]?.etat).toBe('en-cours');
    } finally {
      replying?.delete(`${alice.userId}:${id}`);
    }
    const started = await startReply(alice, id, result.question);
    await saveReply(alice, id, {
      questionId: started?.questionId ?? '',
      content: 'Le brief.',
      citations: [],
    });
    expect((await readBriefMarks(alice, [key]))[key]?.etat).toBe('pret');
  });

  it('rien pour un brief dont elle a supprimé la discussion, ni pour un collègue', async () => {
    const key = await meeting(alice, ahead(2));
    const result = await prepareBrief(alice, key, 'fr', now);
    if (!('ok' in result)) throw new Error('refusé');
    expect(await readBriefMarks(bob, [key])).toEqual({});
    await deleteDiscussion(alice, result.discussionId);
    expect(await readBriefMarks(alice, [key])).toEqual({});
  });
});
