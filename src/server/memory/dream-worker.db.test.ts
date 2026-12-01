import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import { SessionFactsSchema } from '@/capture/api-contract';
import { SECRET_MASK } from '@/capture/mask-secrets';
import { setDreamOff } from '@/server/auth/members';
import type { TenantContext } from '@/server/auth/tenant-context';
import { members, users } from '@/server/db/schema/auth';
import { lecons, propositionsMemoire, sources } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import { adminDb, adminPool } from '@/test/db';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { dreamCandidates } from './dream-rules';
import { processDreamJob } from './dream-worker';
import { writeVersion } from './versions';

// Le travail de nuit du rêve (T60) sur la base de test : ses bornes, sa garde contre la suppression du compte, la langue
// de son texte, et ce qu'il ne fait jamais (appeler un modèle, écrire dans read_log, journaliser un id ou un texte).
// Toutes les données sont inventées.

const mocks = vi.hoisted(() => ({ getLlm: vi.fn() }));
// Un faux modèle qui lève : le rêve ne doit jamais le demander.
vi.mock('@/server/llm/get-llm', () => ({ getLlm: mocks.getLlm }));
// Les vraies règles, avec une prise pour agir entre la lecture des candidats et l'écriture.
vi.mock('./dream-rules', async (importOriginal) => {
  const real = await importOriginal<typeof import('./dream-rules')>();
  return { ...real, dreamCandidates: vi.fn(real.dreamCandidates) };
});
const { dreamCandidates: realCandidates } =
  await vi.importActual<typeof import('./dream-rules')>('./dream-rules');

const tenantIds: string[] = [];
afterAll(() => dropTeams(tenantIds));

const PROJET = 'github.com/acme/leon';
const JOUR = 86_400_000;
const NOW = new Date();
const ilYa = (jours: number) => new Date(NOW.getTime() - jours * JOUR);
// Midi (heure d'hiver) du jour de Paris d'il y a `jours` jours, comptés au calendrier, comme dans dream-rules.db.test.ts.
const aParis = (jours: number) => {
  const aujourdhui = Date.parse(NOW.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }));
  return new Date(
    `${new Date(aujourdhui - jours * JOUR).toISOString().slice(0, 10)}T12:00:00+01:00`,
  );
};
const X = 'pnpm test:db';
const Y = 'docker compose';
const B = 'pnpm db:migrate';
const C = 'pnpm install';
const REPRISE = `${X} → ${Y}`;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let info: MockInstance<typeof console.info>;
beforeEach(() => {
  mocks.getLlm.mockImplementation(() => {
    throw new Error('le rêve ne demande jamais de modèle');
  });
  info = vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.mocked(dreamCandidates).mockImplementation(realCandidates);
  info.mockRestore();
});

async function team(): Promise<[TenantContext, TenantContext]> {
  const { members: list } = await newTeam(['Alice', 'Paul'], tenantIds);
  return list as [TenantContext, TenantContext];
}
const jobOf = (ctx: TenantContext) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
const dream = (ctx: TenantContext) => processDreamJob(jobOf(ctx), NOW);

type Cmd = { texte: string; erreur: boolean; suite: boolean };
const ko = (texte: string): Cmd => ({ texte, erreur: true, suite: false });
const ok = (texte: string): Cmd => ({ texte, erreur: false, suite: false });

// Une session de Claude Code de `ctx`, ses faits passés par le schéma de la route ; rangée dans aucun fil, elle compte
// pour son jour (heure de Paris) : les sessions hors fil d'un même jour font un seul fil (décision 2 du 29/11).
async function session(ctx: TenantContext, commandes: Cmd[], ts: Date): Promise<string> {
  const faits = SessionFactsSchema.parse({
    branche: null,
    prs: [],
    commits: [],
    fichiers: [],
    commandes,
    taches: [],
    erreurs: 0,
    externe: false,
    echanges: 1,
    debut: null,
    fin: null,
  });
  const [row] = await adminDb
    .insert(sources)
    .values({
      tenantId: ctx.tenantId,
      kind: 'claude_code',
      externalId: randomUUID(),
      ownerUserId: ctx.userId,
      acl: [ctx.userId],
      lastTurnAt: ts,
      metadata: { project: PROJET, faits },
    })
    .returning({ id: sources.id });
  if (!row) throw new Error('session de test non créée');
  return row.id;
}
// n sessions, une par jour de Paris depuis hier : hors fil, n fils.
const sessions = async (ctx: TenantContext, n: number, commandes: Cmd[]) => {
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) ids.push(await session(ctx, commandes, aParis(i)));
  return ids;
};
// Une reprise de X par Y dans 3 sessions : un candidat reprise_repetee, qui prime sur l'échec répété de X.
const reprise = (ctx: TenantContext) => sessions(ctx, 3, [ko(X), ok(Y), ok(X)]);

// Un fil sans PR, sans session depuis `jours` jours (15 par défaut) : un candidat fil_dormant. Rend son id.
async function filDormant(ctx: TenantContext, jours = 15): Promise<string> {
  const id = await session(ctx, [ok('pnpm build')], ilYa(jours));
  const [row] = await adminDb
    .insert(sources)
    .values({
      tenantId: ctx.tenantId,
      kind: 'leon_fil',
      externalId: `leon:fil:${PROJET}:${randomUUID()}`,
      ownerUserId: ctx.userId,
      acl: [ctx.userId],
      metadata: {
        project: PROJET,
        branches: ['equipe/essai'],
        prs: [],
        sessions: [{ id, kind: 'claude_code', date: ilYa(jours).toISOString() }],
        maj_le: ilYa(jours).toISOString(),
      },
    })
    .returning({ id: sources.id });
  if (!row) throw new Error('fil de test non créé');
  return row.id;
}

// Une session de plus dans le fil, datée de `ts`.
async function reprendre(ctx: TenantContext, filId: string, ts: Date): Promise<void> {
  const id = await session(ctx, [ok('pnpm build')], ts);
  await adminDb
    .update(sources)
    .set({
      metadata: sql`jsonb_set(${sources.metadata}, '{sessions}', ${sources.metadata}->'sessions' || ${JSON.stringify(
        [{ id, kind: 'claude_code', date: ts.toISOString() }],
      )}::jsonb)`,
    })
    .where(eq(sources.id, filId));
}

// Une leçon de règle de `ctx`, et sa v1.
async function lecon(ctx: TenantContext, entrees: string[]): Promise<string> {
  const [row] = await adminDb
    .insert(lecons)
    .values({
      tenantId: ctx.tenantId,
      ownerUserId: ctx.userId,
      projet: PROJET,
      origine: 'regle',
      acl: [ctx.userId],
    })
    .returning({ id: lecons.id });
  if (!row) throw new Error('leçon de test non créée');
  const v1 = await withTenant(ctx, (tx) =>
    writeVersion(tx, ctx, {
      leconId: row.id,
      attendue: 0,
      texte: 'Une leçon de règle.',
      entrees,
      ecritPar: 'humain',
      motif: 'acceptation',
    }),
  );
  expect(v1).toEqual({ n: 1 });
  return row.id;
}

// Quatre candidats, dans l'ordre de T60 : la reprise, l'échec de B (4 sessions), celui de C (3), puis le fil.
async function quatre(ctx: TenantContext): Promise<void> {
  await reprise(ctx);
  await sessions(ctx, 4, [ko(B)]);
  await sessions(ctx, 3, [ko(C)]);
  await filDormant(ctx);
}

// Une proposition déjà là : par défaut un ajout d'une autre clé, sa preuve une session visible (sinon le travail de
// nuit la dirait dépassée). Rend son id.
async function proposition(
  ctx: TenantContext,
  input: Partial<typeof propositionsMemoire.$inferInsert> = {},
): Promise<string> {
  const [row] = await adminDb
    .insert(propositionsMemoire)
    .values({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      projet: PROJET,
      regle: 'echec_repete',
      cle: `commande:ancienne ${randomUUID()}`,
      action: 'ajouter',
      texte: '',
      preuves: input.preuves ?? [await session(ctx, [], ilYa(1))],
      acl: [ctx.userId],
      ...(input.decision ? { decideLe: input.creeLe ?? NOW } : {}),
      ...input,
    })
    .returning({ id: propositionsMemoire.id });
  if (!row) throw new Error('proposition de test non créée');
  return row.id;
}
const decisionOf = async (id: string) =>
  (
    await adminDb
      .select({ decision: propositionsMemoire.decision, decideLe: propositionsMemoire.decideLe })
      .from(propositionsMemoire)
      .where(eq(propositionsMemoire.id, id))
  )[0];

const written = (ctx: TenantContext) =>
  adminDb
    .select()
    .from(propositionsMemoire)
    .where(
      and(
        eq(propositionsMemoire.tenantId, ctx.tenantId),
        eq(propositionsMemoire.userId, ctx.userId),
        sql`${propositionsMemoire.cle} not like 'commande:ancienne %'`,
      ),
    );
const keysOf = async (ctx: TenantContext) => (await written(ctx)).map((p) => p.cle).sort();
const logged = (): string[] => info.mock.calls.map((call) => call.join(' '));

describe('processDreamJob', () => {
  it('écrit 3 des 4 candidats, dans l’ordre de T60 : la reprise, puis les échecs, et le fil attend', async () => {
    const [alice] = await team();
    await quatre(alice);

    await dream(alice);

    expect(await keysOf(alice)).toEqual([`commande:${C}`, `commande:${B}`, REPRISE].sort());
    expect(logged().filter((line) => line === '[leon] reve.plafond')).toHaveLength(1);
  });

  it('n’écrit rien pour un membre parti ni pour un rêve coupé', async () => {
    const [alice, paul] = await team();
    await reprise(alice);
    await reprise(paul);
    await adminDb
      .delete(members)
      .where(and(eq(members.userId, alice.userId), eq(members.organizationId, alice.tenantId)));
    await setDreamOff(paul, true);

    await dream(alice);
    await dream(paul);

    expect(await written(alice)).toEqual([]);
    expect(await written(paul)).toEqual([]);
  });

  it('n’écrit rien quand le rêve est coupé entre la lecture et l’écriture', async () => {
    const [alice] = await team();
    await reprise(alice);
    vi.mocked(dreamCandidates).mockImplementationOnce(async (ctx, now) => {
      const found = await realCandidates(ctx, now);
      await setDreamOff(alice, true);
      return found;
    });

    await dream(alice);

    expect(await written(alice)).toEqual([]);
  });

  // La course de deleteAccount : l'organisation prise en FOR UPDATE et le compte marqué supprimé, pas encore validés,
  // quand le job arrive à l'écriture. Il attend la validation, puis lit le compte supprimé.
  it('n’écrit rien quand le compte est supprimé pendant le travail', async () => {
    const [alice] = await team();
    await reprise(alice);
    const holding = await adminPool.connect();
    let release: Promise<void> = Promise.resolve();
    try {
      vi.mocked(dreamCandidates).mockImplementationOnce(async (ctx, now) => {
        const found = await realCandidates(ctx, now);
        await holding.query('begin');
        await holding.query('select 1 from organization where id = $1 for update', [
          alice.tenantId,
        ]);
        await holding.query('update "user" set deleted_at = now() where id = $1', [alice.userId]);
        const { rows } = await holding.query<{ xid: string }>(
          'select pg_current_xact_id()::text as xid',
        );
        const xid = rows[0]?.xid ?? '';
        release = (async () => {
          await waitForWaiter(xid);
          await holding.query('commit');
        })();
        return found;
      });

      await dream(alice);
      await release;
    } finally {
      await holding.query('rollback');
      holding.release();
    }

    expect(await written(alice)).toEqual([]);
  });

  it('saute un candidat dont une preuve est devenue privée entre la lecture et l’écriture', async () => {
    const [alice, paul] = await team();
    const [first] = await reprise(alice);
    await sessions(alice, 3, [ko(B)]);
    vi.mocked(dreamCandidates).mockImplementationOnce(async (ctx, now) => {
      const found = await realCandidates(ctx, now);
      await adminDb
        .update(sources)
        .set({ acl: [paul.userId] })
        .where(eq(sources.id, first ?? ''));
      return found;
    });

    await dream(alice);

    expect(await keysOf(alice)).toEqual([`commande:${B}`]);
  });

  it('n’écrit rien de plus avec 10 propositions ouvertes, et compte le plafond', async () => {
    const [alice] = await team();
    for (let i = 0; i < 10; i++) await proposition(alice, { creeLe: ilYa(2) });
    await reprise(alice);

    await dream(alice);

    expect(await written(alice)).toEqual([]);
    expect(logged()).toContain('[leon] reve.plafond');
  });

  it('repris après 2 propositions cette nuit, n’en écrit qu’une de plus', async () => {
    const [alice] = await team();
    await proposition(alice);
    await proposition(alice);
    await quatre(alice);

    await dream(alice);

    expect(await keysOf(alice)).toEqual([REPRISE]);
  });

  it('avec 2 ouvertes et 3 écrites hier, en écrit 3 de plus', async () => {
    const [alice] = await team();
    await proposition(alice, { creeLe: ilYa(1) });
    await proposition(alice, { creeLe: ilYa(1) });
    await proposition(alice, { creeLe: ilYa(1), decision: 'rejetee' });
    await quatre(alice);

    await dream(alice);

    expect(await written(alice)).toHaveLength(3);
  });

  it('relancé la même nuit, l’un après l’autre ou en même temps, n’écrit rien de plus', async () => {
    const [alice, paul] = await team();
    await quatre(alice);
    await quatre(paul);

    await dream(alice);
    await dream(alice);
    await Promise.all([dream(paul), dream(paul)]);

    expect(await written(alice)).toHaveLength(3);
    expect(await written(paul)).toHaveLength(3);
  });

  it('écrit le texte dans la langue de la personne, en anglais si elle n’en a pas', async () => {
    const [alice, paul] = await team();
    await adminDb.update(users).set({ locale: 'fr' }).where(eq(users.id, alice.userId));
    await adminDb.update(users).set({ locale: null }).where(eq(users.id, paul.userId));
    await reprise(alice);
    await reprise(paul);

    await dream(alice);
    await dream(paul);

    const [fr] = await written(alice);
    const [en] = await written(paul);
    expect(fr).toMatchObject({
      regle: 'reprise_repetee',
      projet: PROJET,
      texte: 'Quand `pnpm test:db` échoue, `docker compose` l’a fait passer (3 sessions sur 3).',
      sessionsTouchees: 3,
      sessionsPeriode: 3,
      acl: [alice.userId],
    });
    expect(en?.texte).toBe(
      'When `pnpm test:db` fails, `docker compose` made it pass (3 of 3 sessions).',
    );
  });

  it('date le gabarit d’un échec en jour et mois courts, et masque un secret', async () => {
    const [alice] = await team();
    const secret = `ghp_${'aB3dE5gH7jK9mN1pQ2sT4vW6xY8zC0fL'.repeat(2).slice(0, 36)}`;
    await sessions(alice, 3, [ko(`deploy ${secret}`)]);

    await dream(alice);

    const [proposal] = await written(alice);
    const depuis = new Intl.DateTimeFormat('en', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Europe/Paris',
    }).format(ilYa(14));
    expect(proposal?.texte).toContain(`in 3 of 3 sessions since ${depuis}: …`);
    expect(proposal?.texte).toContain(SECRET_MASK);
    expect(proposal?.texte).not.toContain(secret);
  });

  it('ne demande aucun modèle, n’écrit rien dans read_log, et ne journalise ni id ni texte', async () => {
    const [alice] = await team();
    await quatre(alice);
    const reads = () =>
      adminPool.query<{ n: number }>(
        'select count(*)::int as n from read_log where tenant_id = $1',
        [alice.tenantId],
      );
    const before = (await reads()).rows[0]?.n;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    await dream(alice);

    expect(await written(alice)).toHaveLength(3);
    expect(mocks.getLlm).not.toHaveBeenCalled();
    expect((await reads()).rows[0]?.n).toBe(before);
    const lines = [...logged(), ...errors.mock.calls.map((call) => call.join(' '))];
    expect(lines).toEqual(
      expect.arrayContaining([
        '[leon] reve.personne',
        '[leon] reve.ecrite.reprise_repetee',
        '[leon] reve.ecrite.echec_repete',
      ]),
    );
    expect(lines.filter((line) => UUID.test(line) || line.includes('pnpm'))).toEqual([]);
    errors.mockRestore();
  });
});

// Décision 4 du 29/11 : le travail de nuit retire lui-même une proposition ouverte dont la cible a bougé, aux conditions
// de l'acceptation (apply dans proposals.ts).
describe('processDreamJob : les propositions dépassées', () => {
  const depassees = () => logged().filter((line) => line === '[leon] reve.depassee');

  it('un fil repris après la proposition : dépassée, hors des 10 ouvertes, et sa nouvelle clé s’écrit seule', async () => {
    const [alice] = await team();
    const fil = await filDormant(alice, 20);
    await dream(alice);
    expect(await keysOf(alice)).toEqual([`${fil}:${ilYa(20).toISOString()}`]);
    // 10 ouvertes avec celle du fil : sans le balayage, le plafond.
    for (let i = 0; i < 9; i++) await proposition(alice, { creeLe: ilYa(2) });
    await reprendre(alice, fil, ilYa(16));
    info.mockClear();

    await dream(alice);

    const duFil = (await written(alice)).filter((p) => p.filId === fil);
    expect(Object.fromEntries(duFil.map((p) => [p.cle, p.decision]))).toEqual({
      [`${fil}:${ilYa(20).toISOString()}`]: 'depassee',
      [`${fil}:${ilYa(16).toISOString()}`]: null,
    });
    expect(duFil.find((p) => p.decision === 'depassee')?.decideLe).toEqual(expect.any(Date));
    expect(depassees()).toHaveLength(1);
  });

  // La course de « Clore le fil » (acceptProposal : le fil en FOR UPDATE par lockTarget, puis la proposition par
  // lockOpen) pendant que la nuit dépasse cette proposition et écrit la nouvelle clé du même fil : la clé étrangère de
  // l'écriture attend le fil. Le balayage validé avant, l'acceptation trouve la proposition décidée, sans interblocage.
  it('une acceptation au même moment trouve la proposition dépassée, sans interblocage', async () => {
    const [alice] = await team();
    const fil = await filDormant(alice, 20);
    await dream(alice);
    const [ancienne] = await written(alice);
    await reprendre(alice, fil, ilYa(16));
    const holding = await adminPool.connect();
    let job: Promise<unknown> = Promise.resolve(null);
    let open: unknown[] = [];
    try {
      await holding.query('begin');
      await holding.query('select 1 from sources where id = $1 for update', [fil]);
      const { rows } = await holding.query<{ xid: string }>(
        'select pg_current_xact_id()::text as xid',
      );
      job = dream(alice).then(
        () => null,
        (error: unknown) => error,
      );
      await waitForWaiter(rows[0]?.xid ?? '');
      ({ rows: open } = await holding.query(
        'select 1 from propositions_memoire where id = $1 and decision is null for update',
        [ancienne?.id],
      ));
      await holding.query('commit');
    } finally {
      await holding.query('rollback');
      holding.release();
      await job;
    }

    expect(await job).toBeNull();
    expect(open).toEqual([]);
    const duFil = (await written(alice)).filter((p) => p.filId === fil);
    expect(Object.fromEntries(duFil.map((p) => [p.cle, p.decision]))).toEqual({
      [`${fil}:${ilYa(20).toISOString()}`]: 'depassee',
      [`${fil}:${ilYa(16).toISOString()}`]: null,
    });
  });

  it('une leçon corrigée ou retirée à la main : dépassée ; une leçon qui n’a pas bougé : ouverte', async () => {
    const [alice] = await team();
    const preuves = [await session(alice, [], ilYa(1))];
    const corrigee = await lecon(alice, preuves);
    const retiree = await lecon(alice, preuves);
    const stable = await lecon(alice, preuves);
    const retirer = (leconId: string) =>
      proposition(alice, {
        regle: 'lecon_sans_preuve',
        cle: `${leconId}:1`,
        action: 'retirer',
        leconId,
        versionCible: 1,
        preuves,
      });
    const [a, b, c] = [await retirer(corrigee), await retirer(retiree), await retirer(stable)];
    const v2 = await withTenant(alice, (tx) =>
      writeVersion(tx, alice, {
        leconId: corrigee,
        attendue: 1,
        texte: 'Corrigée.',
        entrees: preuves,
        ecritPar: 'humain',
        motif: 'correction',
      }),
    );
    expect(v2).toEqual({ n: 2 });
    await adminDb.update(lecons).set({ retireeLe: NOW }).where(eq(lecons.id, retiree));

    await dream(alice);

    expect((await Promise.all([a, b, c].map(decisionOf))).map((p) => p?.decision)).toEqual([
      'depassee',
      'depassee',
      null,
    ]);
    expect(depassees()).toHaveLength(2);
  });

  it('un fil absorbé : dépassée ; un fil qui n’a pas bougé : ouverte', async () => {
    const [alice] = await team();
    const absorbe = await filDormant(alice, 20);
    const garde = await filDormant(alice, 20);
    await dream(alice);
    await adminDb
      .update(sources)
      .set({
        metadata: sql`${sources.metadata} || ${JSON.stringify({ absorbe_par: garde })}::jsonb`,
      })
      .where(eq(sources.id, absorbe));

    await dream(alice);

    const byFil = Object.fromEntries((await written(alice)).map((p) => [p.filId, p.decision]));
    expect(byFil).toEqual({ [absorbe]: 'depassee', [garde]: null });
  });

  it('une nuit sans candidat retire quand même une proposition dont une preuve est devenue privée', async () => {
    const [alice, paul] = await team();
    const preuve = await session(alice, [], ilYa(1));
    const id = await proposition(alice, { preuves: [preuve] });
    const saine = await proposition(alice);
    await adminDb
      .update(sources)
      .set({ acl: [paul.userId] })
      .where(eq(sources.id, preuve));
    expect(await realCandidates(alice, NOW)).toEqual([]);

    await dream(alice);

    expect((await decisionOf(id))?.decision).toBe('depassee');
    expect((await decisionOf(saine))?.decision).toBeNull();
  });

  it('un rêve coupé entre la lecture et l’écriture, ou un membre parti, ne retire rien', async () => {
    const [alice, paul] = await team();
    const deAlice = await proposition(alice, { preuves: [randomUUID()] });
    const dePaul = await proposition(paul, { preuves: [randomUUID()] });
    vi.mocked(dreamCandidates).mockImplementationOnce(async () => {
      await setDreamOff(alice, true);
      return [];
    });
    await adminDb
      .delete(members)
      .where(and(eq(members.userId, paul.userId), eq(members.organizationId, paul.tenantId)));

    await dream(alice);
    await dream(paul);

    expect((await decisionOf(deAlice))?.decision).toBeNull();
    expect((await decisionOf(dePaul))?.decision).toBeNull();
  });

  it('ne touche jamais une proposition déjà acceptée ou rejetée', async () => {
    const [alice] = await team();
    // Leurs preuves n'existent plus : ouvertes, elles seraient dépassées.
    const acceptee = await proposition(alice, {
      preuves: [randomUUID()],
      decision: 'acceptee',
      decideLe: ilYa(3),
    });
    const rejetee = await proposition(alice, {
      preuves: [randomUUID()],
      decision: 'rejetee',
      decideLe: ilYa(3),
    });
    const ouverte = await proposition(alice, { preuves: [randomUUID()] });

    await dream(alice);

    expect(await decisionOf(acceptee)).toEqual({ decision: 'acceptee', decideLe: ilYa(3) });
    expect(await decisionOf(rejetee)).toEqual({ decision: 'rejetee', decideLe: ilYa(3) });
    expect((await decisionOf(ouverte))?.decision).toBe('depassee');
  });
});

// Le job attend sur la ligne que `xid` tient : il est arrivé au verrou de l'écriture.
async function waitForWaiter(xid: string): Promise<void> {
  for (let i = 0; i < 250; i++) {
    const { rows } = await adminPool.query(
      `select 1 from pg_locks where locktype = 'transactionid' and transactionid = $1::xid
        and not granted`,
      [xid],
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('le job n’a jamais attendu la transaction tenue');
}
