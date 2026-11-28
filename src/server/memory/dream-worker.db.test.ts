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
import { propositionsMemoire, sources } from '@/server/db/schema/memory';
import { adminDb, adminPool } from '@/test/db';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { dreamCandidates } from './dream-rules';
import { processDreamJob } from './dream-worker';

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
// pour un fil à elle seule.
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
const sessions = async (ctx: TenantContext, n: number, commandes: Cmd[]) => {
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) ids.push(await session(ctx, commandes, ilYa(i)));
  return ids;
};
// Une reprise de X par Y dans 3 sessions : un candidat reprise_repetee, qui prime sur l'échec répété de X.
const reprise = (ctx: TenantContext) => sessions(ctx, 3, [ko(X), ok(Y), ok(X)]);

// Un fil sans PR, sans session depuis 15 jours : un candidat fil_dormant.
async function filDormant(ctx: TenantContext): Promise<void> {
  const id = await session(ctx, [ok('pnpm build')], ilYa(15));
  await adminDb.insert(sources).values({
    tenantId: ctx.tenantId,
    kind: 'leon_fil',
    externalId: `leon:fil:${PROJET}:${randomUUID()}`,
    ownerUserId: ctx.userId,
    acl: [ctx.userId],
    metadata: {
      project: PROJET,
      branches: ['equipe/essai'],
      prs: [],
      sessions: [{ id, kind: 'claude_code', date: ilYa(15).toISOString() }],
      maj_le: ilYa(15).toISOString(),
    },
  });
}

// Quatre candidats, dans l'ordre de T60 : la reprise, l'échec de B (4 sessions), celui de C (3), puis le fil.
async function quatre(ctx: TenantContext): Promise<void> {
  await reprise(ctx);
  await sessions(ctx, 4, [ko(B)]);
  await sessions(ctx, 3, [ko(C)]);
  await filDormant(ctx);
}

// Une proposition déjà là, d'une autre clé.
async function proposition(
  ctx: TenantContext,
  input: { creeLe?: Date; decision?: 'rejetee' } = {},
): Promise<void> {
  await adminDb.insert(propositionsMemoire).values({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    projet: PROJET,
    regle: 'echec_repete',
    cle: `commande:ancienne ${randomUUID()}`,
    action: 'ajouter',
    texte: '',
    preuves: [randomUUID()],
    acl: [ctx.userId],
    ...(input.creeLe ? { creeLe: input.creeLe } : {}),
    ...(input.decision ? { decision: input.decision, decideLe: input.creeLe ?? NOW } : {}),
  });
}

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
  throw new Error('le job n’a jamais attendu la suppression du compte');
}
