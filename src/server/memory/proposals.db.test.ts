import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { SessionFactsSchema } from '@/capture/api-contract';
import { SECRET_MASK } from '@/capture/mask-secrets';
import { setManager } from '@/server/auth/organisation';
import type { TenantContext } from '@/server/auth/tenant-context';
import { members } from '@/server/db/schema/auth';
import { lecons, propositionsMemoire, readLog, sources, turns } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import { reminderText } from '@/server/sessions/reminder';
import { renderContext } from '@/server/sessions/render-context';
import { readStartContext } from '@/server/sessions/start-context';
import { adminDb, adminPool } from '@/test/db';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { dreamCandidates } from './dream-rules';
import { listLessons, writeLesson } from './lessons';
import { acceptProposal, listProposals, rejectProposal } from './proposals';
import { writeVersion } from './versions';

// Lire, accepter et rejeter une proposition du rêve (T61 ; D35, D37, D39 et C15 du plan de la mémoire à disposition),
// sur la base de test. Toutes les données sont inventées.

const tenantIds: string[] = [];
afterAll(() => dropTeams(tenantIds));

const PROJET = 'github.com/acme/leon';
const AUTRE = 'github.com/acme/autre';
const JOUR = 86_400_000;
const ilYa = (jours: number) => new Date(Date.now() - jours * JOUR);
// Midi (heure d'hiver) du jour de Paris d'il y a `jours` jours, comptés au calendrier, comme dans dream-rules.db.test.ts.
const aParis = (jours: number) => {
  const aujourdhui = Date.parse(
    new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }),
  );
  return new Date(
    `${new Date(aujourdhui - jours * JOUR).toISOString().slice(0, 10)}T12:00:00+01:00`,
  );
};
const X = 'pnpm test:db';
const Y = 'docker compose up -d';

async function team(names = ['Alice', 'Bob']): Promise<TenantContext[]> {
  return (await newTeam(names, tenantIds)).members;
}

type Cmd = { texte: string; erreur: boolean; suite: boolean };
const ok = (texte: string): Cmd => ({ texte, erreur: false, suite: false });

// Une session de Claude Code de `ctx`, ses faits passés par le schéma de la route.
async function session(
  ctx: TenantContext,
  input: { commandes?: Cmd[]; ts?: Date; branche?: string | null; externe?: boolean } = {},
): Promise<string> {
  const faits = SessionFactsSchema.parse({
    branche: input.branche ?? null,
    prs: [],
    commits: [],
    fichiers: [],
    commandes: input.commandes ?? [ok('pnpm build')],
    taches: [],
    erreurs: 0,
    externe: input.externe ?? false,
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
      lastTurnAt: input.ts ?? ilYa(1),
      metadata: { project: PROJET, faits },
    })
    .returning({ id: sources.id });
  if (!row) throw new Error('session de test non créée');
  return row.id;
}
// n sessions, une par jour de Paris depuis hier : hors fil, n fils.
const sessions = async (ctx: TenantContext, n: number, commandes?: Cmd[]) => {
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) ids.push(await session(ctx, { commandes, ts: aParis(i) }));
  return ids;
};

// Une note de `leon note`, et son tour.
async function note(ctx: TenantContext, texte: string): Promise<{ id: string; tour: string }> {
  const [row] = await adminDb
    .insert(sources)
    .values({
      tenantId: ctx.tenantId,
      kind: 'mcp_remember',
      externalId: randomUUID(),
      ownerUserId: ctx.userId,
      acl: [ctx.userId],
      title: texte,
      lastTurnAt: ilYa(2),
      metadata: { project: PROJET, outil: 'claude_code', session: randomUUID() },
    })
    .returning({ id: sources.id });
  if (!row) throw new Error('note de test non créée');
  const [turn] = await adminDb
    .insert(turns)
    .values({
      tenantId: ctx.tenantId,
      sourceId: row.id,
      externalId: randomUUID(),
      role: 'document',
      text: texte,
      ts: ilYa(2),
      captureMode: 'manual',
      acl: [ctx.userId],
    })
    .returning({ id: turns.id });
  if (!turn) throw new Error('tour de test non créé');
  return { id: row.id, tour: turn.id };
}

// Un fil de la personne, sa dernière session datée de `date`.
async function fil(ctx: TenantContext, date: Date, branche = 'alice/essai'): Promise<string> {
  const id = await session(ctx, { ts: date, branche });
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
        branches: [branche],
        prs: [],
        sessions: [{ id, kind: 'claude_code', date: date.toISOString() }],
        maj_le: date.toISOString(),
      },
    })
    .returning({ id: sources.id });
  if (!row) throw new Error('fil de test non créé');
  return row.id;
}
const filSessions = async (filId: string) =>
  (
    await adminDb.select({ metadata: sources.metadata }).from(sources).where(eq(sources.id, filId))
  )[0]?.metadata as Record<string, unknown>;

type Input = Partial<typeof propositionsMemoire.$inferInsert>;
// Une proposition posée comme par le travail de nuit (hors RLS). Rend son id.
async function proposal(ctx: TenantContext, input: Input & { preuves: string[] }): Promise<string> {
  const [row] = await adminDb
    .insert(propositionsMemoire)
    .values({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      projet: PROJET,
      regle: 'echec_repete',
      cle: `commande:${X}`,
      action: 'ajouter',
      texte: 'Lancer les tests en base hors du bac à sable.',
      sessionsTouchees: 3,
      sessionsPeriode: 9,
      acl: [ctx.userId],
      ...input,
    })
    .returning({ id: propositionsMemoire.id });
  if (!row) throw new Error('proposition de test non créée');
  return row.id;
}
const stateOf = async (id: string) =>
  (
    await adminDb
      .select({
        decision: propositionsMemoire.decision,
        decideLe: propositionsMemoire.decideLe,
        leconId: propositionsMemoire.leconId,
      })
      .from(propositionsMemoire)
      .where(eq(propositionsMemoire.id, id))
  )[0];
const lessonsOf = (ctx: TenantContext) =>
  adminDb.select().from(lecons).where(eq(lecons.ownerUserId, ctx.userId));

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
  const written = await withTenant(ctx, (tx) =>
    writeVersion(tx, ctx, {
      leconId: row.id,
      attendue: 0,
      texte: 'Une leçon de règle.',
      entrees,
      ecritPar: 'humain',
      motif: 'acceptation',
    }),
  );
  expect(written).toEqual({ n: 1 });
  return row.id;
}

const memberOf = async (ctx: TenantContext) =>
  (
    await adminDb
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.userId, ctx.userId), eq(members.organizationId, ctx.tenantId)))
  )[0]?.id ?? '';

describe('listProposals', () => {
  it('les ouvertes de la personne, avec leurs preuves relues : outil, date, branche, « session externe », la clé réduite', async () => {
    const [alice] = (await team()) as [TenantContext];
    const interne = await session(alice, { ts: ilYa(1), branche: 'alice/essai' });
    const externe = await session(alice, { ts: ilYa(2), externe: true });
    const id = await proposal(alice, { preuves: [interne, externe] });
    await proposal(alice, { preuves: [interne], cle: 'outil:Bash', decision: 'rejetee' });

    expect(await listProposals(alice)).toEqual([
      {
        id,
        regle: 'echec_repete',
        action: 'ajouter',
        projet: PROJET,
        texte: 'Lancer les tests en base hors du bac à sable.',
        cle: X,
        sessionsTouchees: 3,
        sessionsPeriode: 9,
        creeLe: expect.any(Date),
        preuves: [
          {
            id: interne,
            outil: 'claude_code',
            date: await tsOf(interne),
            branche: 'alice/essai',
            externe: false,
            extrait: null,
          },
          {
            id: externe,
            outil: 'claude_code',
            date: await tsOf(externe),
            branche: null,
            externe: true,
            extrait: null,
          },
        ],
      },
    ]);
  });

  it('une note : les 200 premiers caractères de son tour, sans rien copier dans la table ; rien au journal', async () => {
    const [alice] = (await team()) as [TenantContext];
    const long = `Lancer docker compose avant pnpm test:db. ${'x'.repeat(300)}`;
    const a = await note(alice, long);
    const id = await proposal(alice, {
      regle: 'notes_recurrentes',
      cle: a.id,
      texte: '',
      preuves: [a.id],
      tours: [a.tour],
    });

    const [read] = await listProposals(alice);

    expect(read?.id).toBe(id);
    expect(read?.texte).toBe('');
    expect(read?.cle).toBeNull();
    expect(read?.preuves[0]?.outil).toBe('mcp_remember');
    expect(read?.preuves[0]?.extrait).toBe(long.slice(0, 200));
    expect(await adminDb.select().from(readLog).where(eq(readLog.userId, alice.userId))).toEqual(
      [],
    );
  });

  it('une preuve ou un tour devenu invisible : la proposition entière est cachée', async () => {
    const [alice, bob] = (await team()) as [TenantContext, TenantContext];
    const [visible, cachee] = await sessions(alice, 2);
    await proposal(alice, { preuves: [visible as string, cachee as string] });
    const a = await note(alice, 'Une note.');
    await proposal(alice, {
      regle: 'notes_recurrentes',
      cle: a.id,
      texte: '',
      preuves: [visible as string],
      tours: [a.tour],
    });
    expect(await listProposals(alice)).toHaveLength(2);

    // Rendues privées à un autre, comme par aligner_sources_github() (0048).
    await adminDb
      .update(sources)
      .set({ acl: [bob.userId] })
      .where(eq(sources.id, cachee as string));
    await adminDb
      .update(turns)
      .set({ acl: [bob.userId] })
      .where(eq(turns.id, a.tour));

    expect(await listProposals(alice)).toEqual([]);
  });

  it('un collègue, un administrateur et un manager (même avec l’équipe) ne voient rien', async () => {
    const [alice, bob, carla, dan] = (await team(['Alice', 'Bob', 'Carla', 'Dan'])) as [
      TenantContext,
      TenantContext,
      TenantContext,
      TenantContext,
    ];
    await adminDb
      .update(members)
      .set({ role: 'owner' })
      .where(and(eq(members.userId, carla.userId), eq(members.organizationId, carla.tenantId)));
    expect(await setManager(carla, await memberOf(alice), await memberOf(bob))).toBe('ok');
    const [preuve] = await sessions(alice, 1);
    await proposal(alice, { preuves: [preuve as string] });

    expect(await listProposals({ ...bob, equipe: true })).toEqual([]);
    expect(await listProposals(carla)).toEqual([]);
    expect(await listProposals(dan)).toEqual([]);
    expect(await listProposals(alice)).toHaveLength(1);
  });
});

describe('acceptProposal : ajouter', () => {
  it('écrit une leçon v1 de règle, du dépôt de la proposition, avec sa fréquence et ses preuves ; lecon_id dans la même transaction', async () => {
    const [alice] = (await team()) as [TenantContext];
    const preuves = await sessions(alice, 3);
    const id = await proposal(alice, { preuves });

    expect(await acceptProposal(alice, { recent: true, id })).toBe('acceptee');

    const [lesson] = await lessonsOf(alice);
    expect(lesson).toMatchObject({ origine: 'regle', projet: PROJET, frequence: 3 });
    expect(await stateOf(id)).toEqual({
      decision: 'acceptee',
      decideLe: expect.any(Date),
      leconId: lesson?.id,
    });
    const [read] = await listLessons(alice, PROJET);
    expect(read).toMatchObject({
      id: lesson?.id,
      n: 1,
      texte: 'Lancer les tests en base hors du bac à sable.',
      entrees: preuves,
    });
    // La leçon ne vaut que pour son dépôt.
    expect(await listLessons(alice, AUTRE)).toEqual([]);
  });

  it('le texte modifié par la personne est celui de la leçon, masqué ; vide, il est refusé et rien n’est écrit', async () => {
    const [alice] = (await team()) as [TenantContext];
    const a = await note(alice, 'Une note.');
    const id = await proposal(alice, {
      regle: 'notes_recurrentes',
      cle: a.id,
      texte: '',
      preuves: [a.id],
      tours: [a.tour],
    });

    expect(await acceptProposal(alice, { recent: true, id })).toBe('invalide');
    expect(await acceptProposal(alice, { recent: true, id, texte: '   ' })).toBe('invalide');
    expect(await acceptProposal(alice, { recent: true, id, texte: 'x'.repeat(301) })).toBe(
      'invalide',
    );
    expect(await stateOf(id)).toMatchObject({ decision: null });
    expect(await lessonsOf(alice)).toEqual([]);

    const key = `sk-ant-${'aB3dE5gH7jK9mN1pQ2sT'.repeat(2)}`;
    expect(
      await acceptProposal(alice, { recent: true, id, texte: `Lancer docker d'abord. ${key}` }),
    ).toBe('acceptee');
    expect((await listLessons(alice, PROJET)).map((one) => one.texte)).toEqual([
      `Lancer docker d'abord. ${SECRET_MASK}`,
    ]);
  });

  it('un texte qui finit par « … » est refusé : rien n’est écrit, la proposition reste ouverte ; complété, il passe', async () => {
    const [alice] = (await team()) as [TenantContext];
    const id = await proposal(alice, {
      preuves: await sessions(alice, 3),
      texte: '`pnpm test:db` a échoué dans 3 sessions sur 9 : …',
    });

    // le texte de la proposition, tel quel, puis celui que la personne renvoie, avec ou sans espaces après
    expect(await acceptProposal(alice, { recent: true, id })).toBe('invalide');
    expect(
      await acceptProposal(alice, { recent: true, id, texte: 'Lancer docker d’abord : …' }),
    ).toBe('invalide');
    expect(
      await acceptProposal(alice, { recent: true, id, texte: 'Lancer docker d’abord : …  \n' }),
    ).toBe('invalide');
    expect(await stateOf(id)).toMatchObject({ decision: null, leconId: null });
    expect(await lessonsOf(alice)).toEqual([]);

    expect(
      await acceptProposal(alice, {
        recent: true,
        id,
        texte: 'Lancer docker d’abord, puis les tests.',
      }),
    ).toBe('acceptee');
    expect((await listLessons(alice, PROJET)).map((one) => one.texte)).toEqual([
      'Lancer docker d’abord, puis les tests.',
    ]);
  });

  it('sans connexion récente : « reconnexion », la proposition reste ouverte et rien n’est écrit', async () => {
    const [alice] = (await team()) as [TenantContext];
    const id = await proposal(alice, { preuves: await sessions(alice, 3) });

    expect(await acceptProposal(alice, { recent: false, id })).toBe('reconnexion');

    expect(await stateOf(id)).toMatchObject({ decision: null, leconId: null });
    expect(await lessonsOf(alice)).toEqual([]);
    expect(await acceptProposal(alice, { recent: true, id })).toBe('acceptee');
  });

  it('deux acceptations simultanées : une seule leçon, l’autre « introuvable »', async () => {
    const [alice] = (await team()) as [TenantContext];
    const id = await proposal(alice, { preuves: await sessions(alice, 3) });

    const results = await Promise.all([
      acceptProposal(alice, { recent: true, id }),
      acceptProposal(alice, { recent: true, id }),
    ]);

    expect(results.toSorted()).toEqual(['acceptee', 'introuvable']);
    expect(await lessonsOf(alice)).toHaveLength(1);
  });

  it('une preuve devenue privée : « dépassée », rien d’écrit', async () => {
    const [alice, bob] = (await team()) as [TenantContext, TenantContext];
    const preuves = await sessions(alice, 3);
    const id = await proposal(alice, { preuves });
    await adminDb
      .update(sources)
      .set({ acl: [bob.userId] })
      .where(eq(sources.id, preuves[0] as string));

    expect(await acceptProposal(alice, { recent: true, id })).toBe('depassee');
    expect(await stateOf(id)).toMatchObject({ decision: 'depassee', decideLe: expect.any(Date) });
    expect(await lessonsOf(alice)).toEqual([]);
  });

  it('la proposition d’un collègue, ou d’un subordonné pour son manager : introuvable, rien d’écrit', async () => {
    const [alice, bob, carla] = (await team(['Alice', 'Bob', 'Carla'])) as [
      TenantContext,
      TenantContext,
      TenantContext,
    ];
    await adminDb
      .update(members)
      .set({ role: 'owner' })
      .where(and(eq(members.userId, carla.userId), eq(members.organizationId, carla.tenantId)));
    expect(await setManager(carla, await memberOf(alice), await memberOf(bob))).toBe('ok');
    const id = await proposal(alice, { preuves: await sessions(alice, 3) });

    expect(await acceptProposal({ ...bob, equipe: true }, { recent: true, id })).toBe(
      'introuvable',
    );
    expect(await acceptProposal(carla, { recent: true, id })).toBe('introuvable');
    expect(await rejectProposal({ ...bob, equipe: true }, id)).toBe(false);
    expect(await acceptProposal(alice, { recent: true, id: 'pas-un-uuid' })).toBe('introuvable');
    expect(await stateOf(id)).toMatchObject({ decision: null });
    expect(await adminDb.select().from(lecons).where(eq(lecons.tenantId, alice.tenantId))).toEqual(
      [],
    );
  });

  it('déjà décidée : introuvable ; la même clé n’est jamais reproposée, une dépassée peut revenir', async () => {
    const [alice] = (await team()) as [TenantContext];
    const preuves = await sessions(alice, 3, [{ texte: X, erreur: true, suite: false }]);
    // Trois sessions sans fil sur trois jours de Paris, donc trois fils : echec_repete de X.
    const has = async () =>
      (await dreamCandidates(alice)).some(
        (c) => c.regle === 'echec_repete' && c.cle === `commande:${X}`,
      );
    expect(await has()).toBe(true);
    const id = await proposal(alice, { preuves });
    expect(await rejectProposal(alice, id)).toBe(true);
    expect(await acceptProposal(alice, { recent: true, id })).toBe('introuvable');
    expect(await rejectProposal(alice, id)).toBe(false);
    expect(await has()).toBe(false);

    await adminDb
      .update(propositionsMemoire)
      .set({ decision: 'depassee' })
      .where(eq(propositionsMemoire.id, id));
    expect(await has()).toBe(true);
  });

  it('les leçons acceptées suivent l’ordre de D37 par leur fréquence', async () => {
    const [alice] = (await team()) as [TenantContext];
    const rare = await proposal(alice, {
      cle: 'commande:pnpm a',
      texte: 'Rare.',
      sessionsTouchees: 3,
      preuves: await sessions(alice, 1),
    });
    const frequente = await proposal(alice, {
      cle: 'commande:pnpm b',
      texte: 'Fréquente.',
      sessionsTouchees: 7,
      preuves: await sessions(alice, 1),
    });

    expect(await acceptProposal(alice, { recent: true, id: rare })).toBe('acceptee');
    expect(await acceptProposal(alice, { recent: true, id: frequente })).toBe('acceptee');

    expect((await listLessons(alice, PROJET)).map((one) => one.texte)).toEqual([
      'Fréquente.',
      'Rare.',
    ]);
  });

  it('une reprise acceptée porte l’id de sa leçon, et echec_disparu retrouve sa commande par ce lien', async () => {
    const [alice] = (await team()) as [TenantContext];
    const id = await proposal(alice, {
      regle: 'reprise_repetee',
      cle: `${X} → ${Y}`,
      texte: `Avant ${X}, lancer ${Y}.`,
      preuves: [await session(alice, { ts: ilYa(30) })],
    });
    expect(await acceptProposal(alice, { recent: true, id })).toBe('acceptee');
    const leconId = (await stateOf(id))?.leconId;
    expect(leconId).toEqual(expect.any(String));
    await adminDb
      .update(lecons)
      .set({ accepteeLe: ilYa(20) })
      .where(eq(lecons.id, leconId as string));
    await sessions(alice, 5, [ok(X)]);

    const disparu = (await dreamCandidates(alice)).find((c) => c.regle === 'echec_disparu');

    expect(disparu).toMatchObject({
      leconId,
      action: 'retirer',
      gabarit: { cle: 'echecDisparu', valeurs: { commande: X } },
    });
  });

  it('pendant la suppression du compte : rien n’est écrit', async () => {
    const [alice] = (await team()) as [TenantContext];
    const id = await proposal(alice, { preuves: await sessions(alice, 3) });
    const holding = await adminPool.connect();
    try {
      await holding.query('begin');
      await holding.query('select 1 from organization where id = $1 for update', [alice.tenantId]);
      await holding.query('update "user" set deleted_at = now() where id = $1', [alice.userId]);
      const { rows } = await holding.query<{ xid: string }>(
        'select pg_current_xact_id()::text as xid',
      );
      const accepting = acceptProposal(alice, { recent: true, id });
      await waitForWaiter(rows[0]?.xid ?? '');
      await holding.query('commit');

      expect(await accepting).toBe('introuvable');
    } finally {
      await holding.query('rollback');
      holding.release();
    }
    expect(await lessonsOf(alice)).toEqual([]);
    expect(await stateOf(id)).toMatchObject({ decision: null });
  });
});

describe('acceptProposal : retirer', () => {
  it('la leçon n’a pas bougé : retirée ; corrigée entre-temps : dépassée, la leçon reste', async () => {
    const [alice] = (await team()) as [TenantContext];
    const preuves = await sessions(alice, 1);
    const stable = await lecon(alice, preuves);
    const corrigee = await lecon(alice, preuves);
    const retirer = (leconId: string) =>
      proposal(alice, {
        regle: 'lecon_sans_preuve',
        cle: `${leconId}:1`,
        action: 'retirer',
        leconId,
        versionCible: 1,
        sessionsTouchees: null,
        sessionsPeriode: null,
        preuves,
      });
    const a = await retirer(stable);
    const b = await retirer(corrigee);
    await withTenant(alice, (tx) =>
      writeVersion(tx, alice, {
        leconId: corrigee,
        attendue: 1,
        texte: 'Corrigée.',
        entrees: preuves,
        ecritPar: 'humain',
        motif: 'correction',
      }),
    );

    // Retirer n'exige pas de connexion récente (D37).
    expect(await acceptProposal(alice, { recent: false, id: a })).toBe('acceptee');
    expect(await acceptProposal(alice, { recent: false, id: b })).toBe('depassee');

    const retired = Object.fromEntries(
      (await lessonsOf(alice)).map((one) => [one.id, one.retireeLe !== null]),
    );
    expect(retired).toEqual({ [stable]: true, [corrigee]: false });
    expect(await stateOf(a)).toMatchObject({ decision: 'acceptee', leconId: stable });
    expect(await stateOf(b)).toMatchObject({ decision: 'depassee' });
  });
});

describe('acceptProposal : clore', () => {
  const clore = (ctx: TenantContext, filId: string, date: Date, preuves: string[]) =>
    proposal(ctx, {
      regle: 'fil_dormant',
      cle: `${filId}:${date.toISOString()}`,
      action: 'clore',
      filId,
      versionCible: null,
      sessionsTouchees: null,
      sessionsPeriode: null,
      texte: 'Clore le fil alice/essai.',
      preuves,
    });

  it('écrit metadata.clos_le, sans toucher à maj_le', async () => {
    const [alice] = (await team()) as [TenantContext];
    const date = ilYa(20);
    const id = await fil(alice, date);
    const before = await filSessions(id);
    const p = await clore(alice, id, date, [
      (before.sessions as Array<{ id: string }>)[0]?.id ?? '',
    ]);

    // Clore n'exige pas de connexion récente (D37).
    expect(await acceptProposal(alice, { recent: false, id: p })).toBe('acceptee');

    const after = await filSessions(id);
    expect(after.clos_le).toEqual(expect.any(String));
    expect(after.maj_le).toBe(before.maj_le);
  });

  it('une session plus récente que la clé, même version : dépassée ; un fil absorbé : dépassée', async () => {
    const [alice] = (await team()) as [TenantContext];
    const date = ilYa(20);
    const plusRecent = await fil(alice, date);
    const absorbe = await fil(alice, date);
    const proof = async (filId: string) =>
      ((await filSessions(filId)).sessions as Array<{ id: string }>)[0]?.id ?? '';
    const a = await clore(alice, plusRecent, date, [await proof(plusRecent)]);
    const b = await clore(alice, absorbe, date, [await proof(absorbe)]);
    const later = await session(alice, { ts: ilYa(2) });
    await adminDb
      .update(sources)
      .set({
        metadata: sql`jsonb_set(${sources.metadata}, '{sessions}', ${sources.metadata}->'sessions' || ${JSON.stringify(
          [{ id: later, kind: 'claude_code', date: ilYa(2).toISOString() }],
        )}::jsonb)`,
      })
      .where(eq(sources.id, plusRecent));
    await adminDb
      .update(sources)
      .set({
        metadata: sql`${sources.metadata} || ${JSON.stringify({ absorbe_par: plusRecent })}::jsonb`,
      })
      .where(eq(sources.id, absorbe));

    expect(await acceptProposal(alice, { recent: true, id: a })).toBe('depassee');
    expect(await acceptProposal(alice, { recent: true, id: b })).toBe('depassee');
    expect((await filSessions(plusRecent)).clos_le).toBeUndefined();
    expect((await filSessions(absorbe)).clos_le).toBeUndefined();
  });

  it('l’état du fil a reçu une version depuis la proposition : dépassée ; à la version courante : acceptée', async () => {
    const [alice] = (await team()) as [TenantContext];
    const date = ilYa(20);
    const bouge = await fil(alice, date);
    const courant = await fil(alice, date);
    const proof = async (filId: string) =>
      ((await filSessions(filId)).sessions as Array<{ id: string }>)[0]?.id ?? '';
    const a = await clore(alice, bouge, date, [await proof(bouge)]);
    for (const filId of [bouge, courant]) {
      const written = await withTenant(alice, (tx) =>
        writeVersion(tx, alice, {
          sourceId: filId,
          attendue: 0,
          texte: 'Où j’en suis.',
          entrees: [],
          ecritPar: 'serveur',
          motif: 'rangement',
        }),
      );
      expect(written).toEqual({ n: 1 });
    }
    const b = await proposal(alice, {
      regle: 'fil_dormant',
      cle: `${courant}:${date.toISOString()}`,
      action: 'clore',
      filId: courant,
      versionCible: 1,
      sessionsTouchees: null,
      sessionsPeriode: null,
      texte: 'Clore le fil alice/essai.',
      preuves: [await proof(courant)],
    });

    expect(await acceptProposal(alice, { recent: true, id: a })).toBe('depassee');
    expect((await filSessions(bouge)).clos_le).toBeUndefined();
    expect(await acceptProposal(alice, { recent: true, id: b })).toBe('acceptee');
    expect((await filSessions(courant)).clos_le).toEqual(expect.any(String));
  });
});

// L'invariant de T68 : tant qu'aucune proposition n'est acceptée, le bloc de début de session et le rappel ne changent
// pas d'un caractère, quelles que soient les propositions ouvertes, rejetées ou dépassées.
describe('sans proposition acceptée', () => {
  it('le bloc de début de session et le rappel sont identiques, au caractère près', async () => {
    const [alice] = (await team()) as [TenantContext];
    const date = ilYa(20);
    const filId = await fil(alice, date, 'alice/purge-rappels');
    await adminDb
      .update(sources)
      .set({
        metadata: sql`${sources.metadata} || ${JSON.stringify({
          fichiers: ['src/server/sessions/reminder.ts'],
          mots_cles: [],
        })}::jsonb`,
      })
      .where(eq(sources.id, filId));
    const written = await writeLesson(alice, {
      texte: 'Une leçon écrite à la main.',
      projet: PROJET,
    });
    if (typeof written !== 'object') throw new Error('leçon non écrite');
    const block = async () =>
      renderContext({
        project: PROJET,
        ...(await readStartContext(alice, {
          projet: PROJET,
          branche: null,
          session: 'courante',
          lecture: true,
        })),
        briefing: '',
        max: 8000,
      });
    const reminder = (session: string) =>
      reminderText(alice, {
        projet: PROJET,
        branche: null,
        session,
        message: 'Reprendre alice/purge-rappels dans src/server/sessions/reminder.ts',
        outil: 'claude_code',
        usages: ['rappel'],
      });
    const avant = { block: await block(), rappel: await reminder('session-1') };
    expect(avant.block).toContain(filId);
    expect(avant.rappel).toContain(filId);

    const preuves = await sessions(alice, 3);
    const proof = ((await filSessions(filId)).sessions as Array<{ id: string }>)[0]?.id ?? '';
    const ouverte = await proposal(alice, { preuves });
    const rejetee = await proposal(alice, {
      regle: 'fil_dormant',
      cle: `${filId}:${date.toISOString()}`,
      action: 'clore',
      filId,
      preuves: [proof],
    });
    expect(await rejectProposal(alice, rejetee)).toBe(true);
    await proposal(alice, {
      regle: 'lecon_sans_preuve',
      cle: `${written.id}:1`,
      action: 'retirer',
      leconId: written.id,
      versionCible: 1,
      decision: 'depassee',
      preuves,
    });
    expect(await stateOf(ouverte)).toMatchObject({ decision: null });

    expect(await block()).toBe(avant.block);
    expect(await reminder('session-2')).toBe(avant.rappel);
  });
});

async function tsOf(id: string): Promise<Date> {
  const [row] = await adminDb
    .select({ ts: sources.lastTurnAt })
    .from(sources)
    .where(eq(sources.id, id));
  if (!row?.ts) throw new Error('session sans date');
  return row.ts;
}

// L'acceptation attend sur la ligne que `xid` tient : elle est arrivée au verrou de l'organisation.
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
  throw new Error('l’acceptation n’a jamais attendu la suppression du compte');
}
