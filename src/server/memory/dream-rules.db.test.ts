import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { SessionFactsSchema } from '@/capture/api-contract';
import type { CodeSessionKind } from '@/capture/turn';
import { setManager } from '@/server/auth/organisation';
import type { TenantContext } from '@/server/auth/tenant-context';
import { members } from '@/server/db/schema/auth';
import {
  lecons,
  propositionsMemoire,
  readLog,
  sources,
  turns,
  versionsMemoire,
} from '@/server/db/schema/memory';
import { adminDb } from '@/test/db';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { type DreamCandidate, type DreamRule, dreamCandidates } from './dream-rules';

// Les six règles du rêve (T60 ; D39 amendé le 27/11 au soir du plan de la mémoire à disposition) : des candidats lus
// sous les droits de la personne, ordonnés, sans texte et sans rien écrire. Toutes les données sont inventées.

const tenantIds: string[] = [];
afterAll(() => dropTeams(tenantIds));

const PROJET = 'github.com/acme/leon';
const AUTRE = 'github.com/acme/autre';
const JOUR = 86_400_000;
const NOW = new Date();
const ilYa = (jours: number) => new Date(NOW.getTime() - jours * JOUR);
// `heure` h (heure d'hiver, donc le même jour l'été aussi) du jour de Paris d'il y a `jours` jours, comptés au
// calendrier : deux `jours` différents font deux jours différents, même après le passage à l'heure d'hiver (25 h).
const aParis = (jours: number, heure: number) => {
  const aujourdhui = Date.parse(NOW.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }));
  const jour = new Date(aujourdhui - jours * JOUR).toISOString().slice(0, 10);
  return new Date(`${jour}T${String(heure).padStart(2, '0')}:00:00+01:00`);
};
const X = 'pnpm test:db';
const Y = 'docker compose';

async function team(): Promise<[TenantContext, TenantContext]> {
  const { members: list } = await newTeam(['Alice', 'Paul'], tenantIds);
  return list as [TenantContext, TenantContext];
}

type Cmd = { texte: string; erreur: boolean; suite?: boolean };
const ko = (texte: string): Cmd => ({ texte, erreur: true, suite: false });
const ok = (texte: string): Cmd => ({ texte, erreur: false, suite: false });
// « cd x && pnpm test:db » : la réduction garde la première commande, et `suite` dit l'enchaînement (T58).
const enSuite = (texte: string, erreur: boolean): Cmd => ({ texte, erreur, suite: true });
// Un fait d'avant T58, sans `suite`.
const ancien = (texte: string, erreur: boolean): Cmd => ({ texte, erreur });
type Agent = { agent: number; texte: string; erreur: boolean; suite: boolean };
const agent = (n: number, cmd: Cmd): Agent => ({
  agent: n,
  texte: cmd.texte,
  erreur: cmd.erreur,
  suite: cmd.suite ?? true,
});

type SessionInput = {
  kind?: CodeSessionKind;
  projet?: string | null;
  ts?: Date;
  commandes?: Cmd[];
  agents?: Agent[];
  outils?: string[];
  externe?: boolean;
  externalId?: string;
  acl?: string[];
};

// Une session de code de `ctx`, ses faits passés par le schéma de la route.
async function session(ctx: TenantContext, input: SessionInput = {}): Promise<string> {
  const faits = SessionFactsSchema.parse({
    branche: null,
    prs: [],
    commits: [],
    fichiers: [],
    commandes: input.commandes ?? [],
    taches: [],
    erreurs: 0,
    ...(input.outils?.length
      ? { outils_en_erreur: input.outils.map((outil) => ({ outil, nombre: 2 })) }
      : {}),
    ...(input.agents?.length ? { commandes_agents: input.agents } : {}),
    externe: input.externe ?? false,
    echanges: 1,
    debut: null,
    fin: null,
  });
  const [row] = await adminDb
    .insert(sources)
    .values({
      tenantId: ctx.tenantId,
      kind: input.kind ?? 'claude_code',
      externalId: input.externalId ?? randomUUID(),
      ownerUserId: ctx.userId,
      acl: input.acl ?? [ctx.userId],
      lastTurnAt: input.ts ?? ilYa(1),
      metadata: { ...(input.projet === null ? {} : { project: input.projet ?? PROJET }), faits },
    })
    .returning({ id: sources.id });
  if (!row) throw new Error('session de test non créée');
  return row.id;
}
// n sessions pareilles, de la plus récente (hier) à la plus ancienne, à midi, une par jour de Paris : hors fil, chacune
// compte pour un fil (son jour).
const sessions = async (ctx: TenantContext, n: number, input: SessionInput = {}) => {
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) ids.push(await session(ctx, { ts: aParis(i, 12), ...input }));
  return ids;
};
// Une session d'une CLI à jour, sans rien à relever.
const neutre = (ctx: TenantContext, input: SessionInput = {}) =>
  session(ctx, { commandes: [ok('pnpm build')], ...input });

type FilInput = {
  projet?: string;
  sessions?: Array<{ id: string; date: Date }>;
  prs?: number[];
  branche?: string;
  absorbePar?: string;
  closLe?: Date;
  majLe?: Date;
  acl?: string[];
};
async function fil(ctx: TenantContext, input: FilInput = {}): Promise<string> {
  const [row] = await adminDb
    .insert(sources)
    .values({
      tenantId: ctx.tenantId,
      kind: 'leon_fil',
      externalId: `leon:fil:${input.projet ?? PROJET}:${randomUUID()}`,
      ownerUserId: ctx.userId,
      acl: input.acl ?? [ctx.userId],
      metadata: {
        project: input.projet ?? PROJET,
        branches: [input.branche ?? 'equipe/essai'],
        prs: (input.prs ?? []).map((numero) => ({ repo: 'acme/leon', numero, par: 'pr-link' })),
        sessions: (input.sessions ?? []).map((s) => ({
          id: s.id,
          kind: 'claude_code',
          date: s.date.toISOString(),
        })),
        maj_le: (input.majLe ?? ilYa(20)).toISOString(),
        ...(input.absorbePar ? { absorbe_par: input.absorbePar } : {}),
        ...(input.closLe ? { clos_le: input.closLe.toISOString() } : {}),
      },
    })
    .returning({ id: sources.id });
  if (!row) throw new Error('fil de test non créé');
  return row.id;
}
// Les sessions données, rangées dans un même fil.
const memeFil = (ctx: TenantContext, ids: string[]) =>
  fil(ctx, { sessions: ids.map((id) => ({ id, date: ilYa(1) })) });

async function pr(ctx: TenantContext, numero: number, etat: 'open' | 'merged' | 'closed') {
  await adminDb.insert(sources).values({
    tenantId: ctx.tenantId,
    kind: 'github',
    externalId: `pr:acme/leon#${numero}`,
    ownerUserId: ctx.userId,
    acl: [ctx.userId],
    metadata: {
      nature: 'ticket',
      url: `https://github.com/acme/leon/pull/${numero}`,
      origin: { repo: 'acme/leon', etat },
    },
    lastTurnAt: ilYa(20),
  });
}

type LeconInput = {
  origine?: 'regle' | 'humain';
  projet?: string | null;
  accepteeLe?: Date;
  retireeLe?: Date;
  entrees?: string[];
  versions?: number;
};
async function lecon(ctx: TenantContext, input: LeconInput = {}): Promise<string> {
  const [row] = await adminDb
    .insert(lecons)
    .values({
      tenantId: ctx.tenantId,
      ownerUserId: ctx.userId,
      projet: input.projet === undefined ? PROJET : input.projet,
      origine: input.origine ?? 'regle',
      accepteeLe: input.accepteeLe ?? ilYa(20),
      retireeLe: input.retireeLe ?? null,
      acl: [ctx.userId],
    })
    .returning({ id: lecons.id });
  if (!row) throw new Error('leçon de test non créée');
  for (let n = 1; n <= (input.versions ?? 1); n++) {
    await adminDb.insert(versionsMemoire).values({
      tenantId: ctx.tenantId,
      ownerUserId: ctx.userId,
      leconId: row.id,
      n,
      texte: `Une leçon de test, v${n}.`,
      entrees: input.entrees ?? [],
      ecritPar: 'humain',
      motif: n === 1 ? 'acceptation' : 'correction',
      acl: [ctx.userId],
    });
  }
  return row.id;
}

const ACTION: Record<DreamRule, 'ajouter' | 'retirer' | 'clore'> = {
  echec_repete: 'ajouter',
  reprise_repetee: 'ajouter',
  notes_recurrentes: 'ajouter',
  echec_disparu: 'retirer',
  lecon_sans_preuve: 'retirer',
  fil_dormant: 'clore',
};
async function proposition(
  ctx: TenantContext,
  input: {
    regle: DreamRule;
    cle: string;
    projet?: string | null;
    decision: 'acceptee' | 'rejetee' | 'depassee' | null;
    leconId?: string;
    filId?: string;
    preuves?: string[];
  },
) {
  await adminDb.insert(propositionsMemoire).values({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    projet: input.projet === undefined ? PROJET : input.projet,
    regle: input.regle,
    cle: input.cle,
    action: ACTION[input.regle],
    leconId: input.leconId ?? null,
    filId: input.filId ?? null,
    texte: '',
    preuves: input.preuves ?? [randomUUID()],
    decision: input.decision,
    decideLe: input.decision === null ? null : ilYa(1),
    acl: [ctx.userId],
  });
}

async function note(
  ctx: TenantContext,
  input: {
    texte: string;
    session: string;
    outil?: string;
    projet?: string;
    ts?: Date;
    acl?: string[];
  },
): Promise<{ id: string; tour: string }> {
  const acl = input.acl ?? [ctx.userId];
  const ts = input.ts ?? ilYa(1);
  const [source] = await adminDb
    .insert(sources)
    .values({
      tenantId: ctx.tenantId,
      kind: 'mcp_remember',
      externalId: randomUUID(),
      ownerUserId: ctx.userId,
      title: input.texte.slice(0, 80),
      acl,
      lastTurnAt: ts,
      metadata: {
        outil: input.outil ?? 'claude_code',
        session: input.session,
        project: input.projet ?? PROJET,
      },
    })
    .returning({ id: sources.id });
  if (!source) throw new Error('note de test non créée');
  const [turn] = await adminDb
    .insert(turns)
    .values({
      tenantId: ctx.tenantId,
      sourceId: source.id,
      externalId: randomUUID(),
      role: 'user',
      text: input.texte,
      ts,
      captureMode: 'manual',
      acl,
    })
    .returning({ id: turns.id });
  if (!turn) throw new Error('tour de test non créé');
  return { id: source.id, tour: turn.id };
}

const of = async (ctx: TenantContext, regle: DreamRule): Promise<DreamCandidate[]> =>
  (await dreamCandidates(ctx, NOW)).filter((c) => c.regle === regle);
const cles = async (ctx: TenantContext, regle: DreamRule) =>
  (await of(ctx, regle)).map((c) => `${c.projet ?? ''}|${c.cle}`);
const ici = (cle: string) => `${PROJET}|${cle}`;

describe('echec_repete', () => {
  it('3 sessions sur 7 en échec, dans 3 fils, même dépôt, CLI à jour : une proposition « 3 sur 7 »', async () => {
    const [alice] = await team();
    const echecs = await sessions(alice, 3, { commandes: [ko(X)] });
    for (let i = 0; i < 4; i++) await neutre(alice);

    expect(await of(alice, 'echec_repete')).toEqual([
      {
        regle: 'echec_repete',
        projet: PROJET,
        cle: `commande:${X}`,
        action: 'ajouter',
        leconId: null,
        filId: null,
        versionCible: null,
        preuves: echecs,
        tours: [],
        sessionsTouchees: 3,
        sessionsPeriode: 7,
        derniere: aParis(1, 12),
        gabarit: {
          cle: 'echecCommande',
          valeurs: { commande: X, n: 3, m: 7, depuis: ilYa(14) },
        },
      },
    ]);
  });

  it('dans 2 sessions : rien', async () => {
    const [alice] = await team();
    await sessions(alice, 2, { commandes: [ko(X)] });
    expect(await of(alice, 'echec_repete')).toEqual([]);
  });

  it('hors de la fenêtre de 14 jours : rien', async () => {
    const [alice] = await team();
    await sessions(alice, 2, { commandes: [ko(X)] });
    await session(alice, { commandes: [ko(X)], ts: ilYa(15) });
    expect(await of(alice, 'echec_repete')).toEqual([]);
  });

  it('les fils : 3 dans un même fil, rien ; 2 dans un fil et 1 hors fil, rien ; 3 hors fil sur 3 jours, une', async () => {
    const [alice] = await team();
    await memeFil(alice, await sessions(alice, 3, { commandes: [ko(X)] }));
    expect(await of(alice, 'echec_repete')).toEqual([]);

    const [bob] = await team();
    const deux = await sessions(bob, 2, { commandes: [ko(X)] });
    await memeFil(bob, deux);
    await session(bob, { commandes: [ko(X)] });
    expect(await of(bob, 'echec_repete')).toEqual([]);

    const [carla] = await team();
    await sessions(carla, 3, { commandes: [ko(X)] });
    expect(await cles(carla, 'echec_repete')).toEqual([ici(`commande:${X}`)]);
  });

  it('hors fil, un jour de Paris compte pour un fil : 3 le même après-midi, rien ; 2 le même jour et 1 un autre, rien', async () => {
    const [alice] = await team();
    for (const heure of [13, 15, 17])
      await session(alice, { commandes: [ko(X)], ts: aParis(2, heure) });
    expect(await of(alice, 'echec_repete')).toEqual([]);

    const [bob] = await team();
    await session(bob, { commandes: [ko(X)], ts: aParis(2, 9) });
    await session(bob, { commandes: [ko(X)], ts: aParis(2, 15) });
    await session(bob, { commandes: [ko(X)], ts: aParis(4, 15) });
    expect(await of(bob, 'echec_repete')).toEqual([]);
  });

  it('un fil absorbé ne compte pas : ses sessions sont hors fil', async () => {
    const [alice] = await team();
    const ids = await sessions(alice, 3, { commandes: [ko(X)] });
    const garde = await fil(alice);
    await fil(alice, {
      sessions: ids.map((id) => ({ id, date: ilYa(1) })),
      absorbePar: garde,
    });
    expect(await cles(alice, 'echec_repete')).toEqual([ici(`commande:${X}`)]);
  });

  it('les dépôts : 2 sessions dans un dépôt et 1 dans un autre, rien ; une session sans dépôt ne compte pas', async () => {
    const [alice] = await team();
    await sessions(alice, 2, { commandes: [ko(X)] });
    await session(alice, { commandes: [ko(X)], projet: AUTRE });
    await session(alice, { commandes: [ko(X)], projet: null });
    expect(await of(alice, 'echec_repete')).toEqual([]);
  });

  it('les clés jamais proposées, commandes et outils ; `git push` et `mcp:linear` le sont', async () => {
    const [alice] = await team();
    const exclues = ['git', '[commande]', 'grep', 'rg', 'cd', 'sleep', 'git status'];
    await sessions(alice, 3, {
      commandes: [...exclues.map(ko), ko('git push')],
      // `ExitPlanMode`, `EnterPlanMode`, `AskUserQuestion` : leur « erreur » est un refus de la personne.
      outils: [
        'Edit',
        'Read',
        'LS',
        '[outil]',
        'ExitPlanMode',
        'EnterPlanMode',
        'AskUserQuestion',
        'mcp:linear',
      ],
    });
    expect(await cles(alice, 'echec_repete')).toEqual([
      ici('commande:git push'),
      ici('outil:mcp:linear'),
    ]);
    const [outil] = await of(alice, 'echec_repete').then((list) =>
      list.filter((c) => c.cle.startsWith('outil:')),
    );
    expect(outil?.gabarit).toEqual({
      cle: 'echecOutil',
      valeurs: { outil: 'mcp:linear', n: 3, m: 3, depuis: ilYa(14) },
    });
  });

  it('un échec chez un agent compte ; une session touchée par la tête et par un agent compte une fois', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ok('pnpm build')], agents: [agent(1, ko(X))] });
    expect(await cles(alice, 'echec_repete')).toEqual([ici(`commande:${X}`)]);

    const [bob] = await team();
    await sessions(bob, 2, { commandes: [ko(X)], agents: [agent(1, ko(X)), agent(2, ko(X))] });
    expect(await of(bob, 'echec_repete')).toEqual([]);
  });

  it('une suite ne compte pas, une redirection oui (une commande seule), un fait d’avant T58 non', async () => {
    const [alice] = await team();
    // « cd x && pnpm test:db » en échec
    await sessions(alice, 3, { commandes: [enSuite('cd', true)] });
    expect(await of(alice, 'echec_repete')).toEqual([]);

    const [bob] = await team();
    // « pnpm test:db 2>&1 » en échec : une commande seule (T58)
    await sessions(bob, 3, { commandes: [ko(X)] });
    expect(await cles(bob, 'echec_repete')).toEqual([ici(`commande:${X}`)]);

    const [carla] = await team();
    await sessions(carla, 3, { commandes: [ancien(X, true)] });
    expect(await of(carla, 'echec_repete')).toEqual([]);
  });

  it('les outils : 3 sessions externes, une ; 3 d’Antigravity, une ; 3 de Cursor, rien', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ko(X)], externe: true });
    expect(await cles(alice, 'echec_repete')).toEqual([ici(`commande:${X}`)]);

    const [bob] = await team();
    await sessions(bob, 3, { commandes: [ko(X)], kind: 'antigravity' });
    expect(await cles(bob, 'echec_repete')).toEqual([ici(`commande:${X}`)]);

    const [carla] = await team();
    await sessions(carla, 3, { commandes: [ko(X)], kind: 'cursor' });
    expect(await of(carla, 'echec_repete')).toEqual([]);
  });

  it('le dénominateur ne compte que les sessions à jour du dépôt, des outils qui relèvent un échec', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ko(X)] });
    for (let i = 0; i < 4; i++) await neutre(alice);
    for (let i = 0; i < 4; i++) await session(alice, { commandes: [ancien('pnpm build', false)] });
    for (let i = 0; i < 2; i++) await neutre(alice, { kind: 'cursor' });
    for (let i = 0; i < 3; i++) await neutre(alice, { projet: AUTRE });

    const [candidate] = await of(alice, 'echec_repete');
    expect([candidate?.sessionsTouchees, candidate?.sessionsPeriode]).toEqual([3, 7]);
  });

  it('une clé rejetée ou acceptée ne revient jamais, une dépassée revient, un autre dépôt est une autre clé', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ko(X), ko('gh pr'), ko('pnpm build')] });
    await sessions(alice, 3, { commandes: [ko(X)], projet: AUTRE });
    await proposition(alice, { regle: 'echec_repete', cle: `commande:${X}`, decision: 'rejetee' });
    await proposition(alice, {
      regle: 'echec_repete',
      cle: 'commande:gh pr',
      decision: 'acceptee',
    });
    await proposition(alice, {
      regle: 'echec_repete',
      cle: 'commande:pnpm build',
      decision: 'depassee',
    });

    expect((await cles(alice, 'echec_repete')).toSorted()).toEqual([
      `${AUTRE}|commande:${X}`,
      ici('commande:pnpm build'),
    ]);
  });

  it('une proposition ouverte de la même clé : rien', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ko(X)] });
    await proposition(alice, { regle: 'echec_repete', cle: `commande:${X}`, decision: null });
    expect(await of(alice, 'echec_repete')).toEqual([]);
  });

  it('la session d’un collègue partagée avec moi n’est jamais lue, ni celle d’un subordonné par son manager', async () => {
    const [alice, paul] = await team();
    await sessions(paul, 3, { commandes: [ko(X)], acl: [paul.userId, alice.userId] });
    expect(await dreamCandidates(alice, NOW)).toEqual([]);

    const memberOf = async (ctx: TenantContext) =>
      (
        await adminDb
          .select({ id: members.id })
          .from(members)
          .where(and(eq(members.userId, ctx.userId), eq(members.organizationId, ctx.tenantId)))
      )[0]?.id ?? '';
    await adminDb
      .update(members)
      .set({ role: 'owner' })
      .where(and(eq(members.userId, alice.userId), eq(members.organizationId, alice.tenantId)));
    expect(await setManager(alice, await memberOf(paul), await memberOf(alice))).toBe('ok');
    expect(await dreamCandidates({ ...alice, equipe: true }, NOW)).toEqual([]);
  });
});

describe('reprise_repetee', () => {
  const reprise = [ko(X), ok(Y), ok(X)];

  it('X échoue, Y réussit, X réussit, dans 3 sessions de 3 fils : « X → Y », seule devant l’échec de X', async () => {
    const [alice] = await team();
    // « pnpm test:db 2>&1 » comme X : une commande seule (T58), elle compte.
    const ids = await sessions(alice, 3, { commandes: reprise });
    await neutre(alice);
    // Antigravity ne relève pas une réussite : hors du dénominateur.
    await neutre(alice, { kind: 'antigravity' });

    expect(await of(alice, 'echec_repete')).toEqual([]);
    expect(await of(alice, 'reprise_repetee')).toEqual([
      {
        regle: 'reprise_repetee',
        projet: PROJET,
        cle: `${X} → ${Y}`,
        action: 'ajouter',
        leconId: null,
        filId: null,
        versionCible: null,
        preuves: ids,
        tours: [],
        sessionsTouchees: 3,
        sessionsPeriode: 4,
        derniere: aParis(1, 12),
        gabarit: { cle: 'reprise', valeurs: { x: X, y: Y, n: 3, m: 4 } },
      },
    ]);
  });

  it('dans 2 sessions : rien ; dans 3 sessions de 2 fils : rien ; 3 hors fil le même jour : rien', async () => {
    const [alice] = await team();
    await sessions(alice, 2, { commandes: reprise });
    expect(await of(alice, 'reprise_repetee')).toEqual([]);

    const [bob] = await team();
    const ids = await sessions(bob, 3, { commandes: reprise });
    await memeFil(bob, ids.slice(0, 2));
    expect(await of(bob, 'reprise_repetee')).toEqual([]);

    const [carla] = await team();
    for (const heure of [13, 15, 17])
      await session(carla, { commandes: reprise, ts: aParis(2, heure) });
    expect(await of(carla, 'reprise_repetee')).toEqual([]);
  });

  it('les Y écartés : lectures, `git` seul et lanceurs de vérification ; le dernier Y permis compte', async () => {
    // `sed -n` et `nl -ba` : les lectures de fichier de Codex, réduites à leur exécutable.
    for (const entre of [
      [ok('cd')],
      [ok('git status')],
      [ok('pnpm typecheck')],
      [ok('git')],
      [ok('sed')],
      [ok('nl')],
    ]) {
      const [alice] = await team();
      await sessions(alice, 3, { commandes: [ko(X), ...entre, ok(X)] });
      expect(await of(alice, 'reprise_repetee')).toEqual([]);
    }
    const [bob] = await team();
    await sessions(bob, 3, {
      commandes: [ko(X), ok(Y), ok('pnpm typecheck'), ok('cd'), ok(X)],
    });
    expect(await cles(bob, 'reprise_repetee')).toEqual([ici(`${X} → ${Y}`)]);
  });

  it('les suites : jamais de la tête à un agent, ni d’un agent à un autre ; tout dans un agent, oui', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ko(X), ok(X)], agents: [agent(1, ok(Y))] });
    expect(await of(alice, 'reprise_repetee')).toEqual([]);

    const [bob] = await team();
    await sessions(bob, 3, {
      commandes: [ok('pnpm build')],
      agents: [agent(1, ko(X)), agent(1, ok(Y)), agent(1, ok(X))],
    });
    expect(await cles(bob, 'reprise_repetee')).toEqual([ici(`${X} → ${Y}`)]);

    const [carla] = await team();
    await sessions(carla, 3, {
      commandes: [ok('pnpm build')],
      agents: [agent(1, ko(X)), agent(1, ok(Y)), agent(2, ok(X))],
    });
    expect(await of(carla, 'reprise_repetee')).toEqual([]);
  });

  it('Antigravity, Cursor, X en suite, un fait d’avant T58 et X écarté (`grep`) : rien', async () => {
    const cas: SessionInput[] = [
      { commandes: reprise, kind: 'antigravity' },
      { commandes: reprise, kind: 'cursor' },
      { commandes: [enSuite(X, true), ok(Y), ok(X)] },
      { commandes: [ancien(X, true), ancien(Y, false), ancien(X, false)] },
      { commandes: [ko('grep'), ok(Y), ok('grep')] },
    ];
    for (const input of cas) {
      const [alice] = await team();
      await sessions(alice, 3, input);
      expect(await of(alice, 'reprise_repetee')).toEqual([]);
    }
  });

  it('une reprise rejetée ne revient pas ; une autre paire du même X est une autre clé', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: reprise });
    await sessions(alice, 3, { commandes: [ko(X), ok('pnpm install'), ok(X)] });
    await proposition(alice, { regle: 'reprise_repetee', cle: `${X} → ${Y}`, decision: 'rejetee' });
    expect(await cles(alice, 'reprise_repetee')).toEqual([ici(`${X} → pnpm install`)]);
  });

  it('la même nuit, X en échec dans 3 sessions et sa reprise dans 3 autres : seule la reprise', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ko(X)] });
    await sessions(alice, 3, { commandes: reprise });
    const list = await dreamCandidates(alice, NOW);
    expect(list.map((c) => c.regle)).toEqual(['reprise_repetee']);
  });

  it('les nuits suivantes, sa reprise ouverte, rejetée ou acceptée : jamais l’échec répété de X', async () => {
    for (const decision of [null, 'rejetee', 'acceptee'] as const) {
      const [alice] = await team();
      await sessions(alice, 3, { commandes: reprise });
      await proposition(alice, { regle: 'reprise_repetee', cle: `${X} → ${Y}`, decision });
      expect(await dreamCandidates(alice, NOW)).toEqual([]);
    }
  });

  it('sa reprise sortie de la fenêtre, ouverte, rejetée ou acceptée : toujours pas l’échec répété de X ; dépassée ou d’un autre dépôt, si', async () => {
    for (const decision of [null, 'rejetee', 'acceptee'] as const) {
      const [alice] = await team();
      await sessions(alice, 3, { commandes: [ko(X)] });
      await proposition(alice, { regle: 'reprise_repetee', cle: `${X} → ${Y}`, decision });
      expect(await dreamCandidates(alice, NOW)).toEqual([]);
    }
    const [bob] = await team();
    await sessions(bob, 3, { commandes: [ko(X)] });
    await proposition(bob, { regle: 'reprise_repetee', cle: `${X} → ${Y}`, decision: 'depassee' });
    await proposition(bob, {
      regle: 'reprise_repetee',
      cle: `${X} → ${Y}`,
      projet: AUTRE,
      decision: 'acceptee',
    });
    expect((await dreamCandidates(bob, NOW)).map((c) => c.cle)).toEqual([`commande:${X}`]);
  });
});

describe('echec_disparu', () => {
  // Une leçon de règle, née d'une proposition acceptée sur X, acceptée il y a `jours` jours.
  async function leconSur(
    ctx: TenantContext,
    input: { cle?: string; regle?: DreamRule; jours?: number } & LeconInput = {},
  ) {
    const id = await lecon(ctx, { accepteeLe: ilYa(input.jours ?? 20), ...input });
    await proposition(ctx, {
      regle: input.regle ?? 'echec_repete',
      cle: input.cle ?? `commande:${X}`,
      decision: 'acceptee',
      leconId: id,
    });
    return id;
  }

  it('acceptée il y a 20 jours, X réussi dans 5 sessions de Claude Code : « retirer », 5 preuves', async () => {
    const [alice] = await team();
    const id = await leconSur(alice);
    const ids = await sessions(alice, 5, { commandes: [ok(X)] });
    // Antigravity ne relève pas une réussite : hors du dénominateur.
    await neutre(alice, { kind: 'antigravity' });

    expect(await of(alice, 'echec_disparu')).toEqual([
      {
        regle: 'echec_disparu',
        projet: PROJET,
        cle: `${id}:1`,
        action: 'retirer',
        leconId: id,
        filId: null,
        versionCible: 1,
        preuves: ids,
        tours: [],
        sessionsTouchees: 5,
        sessionsPeriode: 5,
        derniere: aParis(1, 12),
        gabarit: {
          cle: 'echecDisparu',
          valeurs: { commande: X, n: 5, m: 5, depuis: ilYa(14) },
        },
      },
    ]);
  });

  it('un échec, 4 sessions, acceptée il y a 10 jours, Cursor, une leçon écrite à la main : rien', async () => {
    const [alice] = await team();
    await leconSur(alice);
    await sessions(alice, 5, { commandes: [ok(X)] });
    await session(alice, { commandes: [ko(X)] });
    expect(await of(alice, 'echec_disparu')).toEqual([]);

    const [bob] = await team();
    await leconSur(bob);
    await sessions(bob, 4, { commandes: [ok(X)] });
    expect(await of(bob, 'echec_disparu')).toEqual([]);

    const [carla] = await team();
    await leconSur(carla, { jours: 10 });
    await sessions(carla, 5, { commandes: [ok(X)] });
    expect(await of(carla, 'echec_disparu')).toEqual([]);

    const [dora] = await team();
    await leconSur(dora);
    await sessions(dora, 5, { commandes: [ok(X)], kind: 'cursor' });
    expect(await of(dora, 'echec_disparu')).toEqual([]);

    const [emma] = await team();
    await leconSur(emma, { origine: 'humain' });
    await sessions(emma, 5, { commandes: [ok(X)] });
    expect(await of(emma, 'echec_disparu')).toEqual([]);
  });

  it('une leçon née de `reprise_repetee` « X → Y » vise X ; une leçon sur `outil:Edit`, jamais', async () => {
    const [alice] = await team();
    await leconSur(alice, { regle: 'reprise_repetee', cle: `${X} → ${Y}` });
    await sessions(alice, 5, { commandes: [ok(X)] });
    expect(await of(alice, 'echec_disparu')).toHaveLength(1);

    const [bob] = await team();
    await leconSur(bob, { cle: 'outil:Edit' });
    await sessions(bob, 5, { commandes: [ok('Edit')] });
    expect(await of(bob, 'echec_disparu')).toEqual([]);
  });

  it('les agents : leurs réussites comptent, leur échec empêche ; un échec chez Antigravity empêche ; une fois par session', async () => {
    const [alice] = await team();
    await leconSur(alice);
    await sessions(alice, 5, { commandes: [ok('pnpm build')], agents: [agent(1, ok(X))] });
    expect(await of(alice, 'echec_disparu')).toHaveLength(1);

    const [bob] = await team();
    await leconSur(bob);
    await sessions(bob, 5, { commandes: [ok(X)] });
    await session(bob, { commandes: [ok('pnpm build')], agents: [agent(1, ko(X))] });
    expect(await of(bob, 'echec_disparu')).toEqual([]);

    const [carla] = await team();
    await leconSur(carla);
    await sessions(carla, 5, { commandes: [ok(X)] });
    await session(carla, { commandes: [ko(X)], kind: 'antigravity' });
    expect(await of(carla, 'echec_disparu')).toEqual([]);

    const [dora] = await team();
    await leconSur(dora);
    await sessions(dora, 4, { commandes: [ok(X)], agents: [agent(1, ok(X))] });
    expect(await of(dora, 'echec_disparu')).toEqual([]);
  });

  it('une suite, un fait d’avant T58, un autre dépôt, une leçon retirée : rien ; une redirection compte', async () => {
    const cas: Array<[LeconInput, SessionInput]> = [
      // « pnpm test:db; echo fini »
      [{}, { commandes: [enSuite(X, false)] }],
      [{}, { commandes: [ancien(X, false)] }],
      [{}, { commandes: [ok(X)], projet: AUTRE }],
      [{ retireeLe: ilYa(1) }, { commandes: [ok(X)] }],
    ];
    for (const [input, sess] of cas) {
      const [alice] = await team();
      await leconSur(alice, input);
      await sessions(alice, 5, sess);
      expect(await of(alice, 'echec_disparu')).toEqual([]);
    }
    const [bob] = await team();
    await leconSur(bob);
    // « pnpm test:db 2>&1 » : une commande seule (T58)
    await sessions(bob, 5, { commandes: [ok(X)] });
    expect(await of(bob, 'echec_disparu')).toHaveLength(1);
  });
});

describe('lecon_sans_preuve', () => {
  it('toutes les preuves à plus de 90 jours : « retirer », la clé de sa version', async () => {
    const [alice] = await team();
    const vieilles = [
      await session(alice, { ts: ilYa(95) }),
      await session(alice, { ts: ilYa(100) }),
    ];
    const id = await lecon(alice, { entrees: vieilles.toReversed(), accepteeLe: ilYa(100) });

    expect(await of(alice, 'lecon_sans_preuve')).toEqual([
      {
        regle: 'lecon_sans_preuve',
        projet: PROJET,
        cle: `${id}:1`,
        action: 'retirer',
        leconId: id,
        filId: null,
        versionCible: 1,
        preuves: vieilles,
        tours: [],
        sessionsTouchees: null,
        sessionsPeriode: null,
        derniere: ilYa(95),
        gabarit: { cle: 'leconSansPreuve', valeurs: { derniere: ilYa(95) } },
      },
    ]);
  });

  it('une preuve à 89 jours, la seule preuve devenue privée, une leçon à la main ou retirée : rien', async () => {
    const [alice, paul] = await team();
    await lecon(alice, {
      entrees: [await session(alice, { ts: ilYa(100) }), await session(alice, { ts: ilYa(89) })],
    });
    await lecon(alice, { entrees: [await session(paul, { ts: ilYa(100) })] });
    await lecon(alice, { origine: 'humain', entrees: [await session(alice, { ts: ilYa(100) })] });
    await lecon(alice, {
      retireeLe: ilYa(1),
      entrees: [await session(alice, { ts: ilYa(100) })],
    });
    await lecon(alice, { entrees: [] });
    expect(await of(alice, 'lecon_sans_preuve')).toEqual([]);
  });

  it('la même nuit, `echec_disparu` sur la même leçon : une seule proposition, `echec_disparu`', async () => {
    const [alice] = await team();
    const id = await lecon(alice, {
      entrees: [await session(alice, { ts: ilYa(100) })],
      accepteeLe: ilYa(100),
    });
    await proposition(alice, {
      regle: 'echec_repete',
      cle: `commande:${X}`,
      decision: 'acceptee',
      leconId: id,
    });
    await sessions(alice, 5, { commandes: [ok(X)] });
    const list = await dreamCandidates(alice, NOW);
    expect(list.map((c) => [c.regle, c.leconId])).toEqual([['echec_disparu', id]]);

    // La nuit suivante, `echec_disparu` ouverte sur cette leçon : pas de `lecon_sans_preuve` à côté.
    await proposition(alice, {
      regle: 'echec_disparu',
      cle: `${id}:1`,
      decision: null,
      leconId: id,
    });
    expect(await dreamCandidates(alice, NOW)).toEqual([]);
  });

  it('un rejet ne revient pas pour la même version ; une version corrigée peut revenir', async () => {
    const [alice] = await team();
    const vieille = await session(alice, { ts: ilYa(100) });
    const une = await lecon(alice, { entrees: [vieille] });
    const deux = await lecon(alice, { entrees: [vieille], versions: 2 });
    await proposition(alice, {
      regle: 'lecon_sans_preuve',
      cle: `${une}:1`,
      decision: 'rejetee',
      leconId: une,
    });
    await proposition(alice, {
      regle: 'lecon_sans_preuve',
      cle: `${deux}:1`,
      decision: 'rejetee',
      leconId: deux,
    });
    expect(await cles(alice, 'lecon_sans_preuve')).toEqual([ici(`${deux}:2`)]);
  });
});

describe('fil_dormant', () => {
  it('toutes ses PR fusionnées, dernière session il y a 15 jours : « clore », la clé porte cette date', async () => {
    const [alice] = await team();
    const vieille = await session(alice, { ts: ilYa(20) });
    const recente = await session(alice, { ts: ilYa(15) });
    await pr(alice, 110, 'merged');
    const id = await fil(alice, {
      branche: 'equipe/le-reve',
      prs: [110],
      sessions: [
        { id: vieille, date: ilYa(20) },
        { id: recente, date: ilYa(15) },
      ],
    });

    expect(await of(alice, 'fil_dormant')).toEqual([
      {
        regle: 'fil_dormant',
        projet: PROJET,
        cle: `${id}:${ilYa(15).toISOString()}`,
        action: 'clore',
        leconId: null,
        filId: id,
        versionCible: null,
        preuves: [recente, vieille],
        tours: [],
        sessionsTouchees: null,
        sessionsPeriode: null,
        derniere: ilYa(15),
        gabarit: {
          cle: 'filDormant',
          valeurs: { fil: 'equipe/le-reve', derniere: ilYa(15), prs: 1 },
        },
      },
    ]);
  });

  it('sans branche lisible : le gabarit « filDormantSansBranche », sans nom, avec le début du fil', async () => {
    const [alice] = await team();
    const vieille = await session(alice, { ts: ilYa(20) });
    const recente = await session(alice, { ts: ilYa(15) });
    await fil(alice, {
      branche: '',
      sessions: [
        { id: vieille, date: ilYa(20) },
        { id: recente, date: ilYa(15) },
      ],
    });
    expect((await of(alice, 'fil_dormant')).map((c) => c.gabarit)).toEqual([
      {
        cle: 'filDormantSansBranche',
        valeurs: { debut: ilYa(20), derniere: ilYa(15), prs: 0 },
      },
    ]);
  });

  it('`version_cible` est le numéro de la dernière version de l’état du fil', async () => {
    const [alice] = await team();
    const s = await session(alice, { ts: ilYa(15) });
    const id = await fil(alice, { sessions: [{ id: s, date: ilYa(15) }] });
    for (const n of [1, 2]) {
      await adminDb.insert(versionsMemoire).values({
        tenantId: alice.tenantId,
        ownerUserId: alice.userId,
        sourceId: id,
        n,
        texte: 'Où j’en suis.',
        ecritPar: 'serveur',
        motif: 'rangement',
        acl: [alice.userId],
      });
    }
    const [candidate] = await of(alice, 'fil_dormant');
    expect(candidate?.versionCible).toBe(2);
  });

  it('les PR : aucune, « clore » ; une ouverte ou d’état inconnu, rien ; une fermée et une fusionnée, ou 25, « clore »', async () => {
    const cas: Array<[Array<[number, 'open' | 'merged' | 'closed' | null]>, number | null]> = [
      [[], 0],
      [[[110, 'open']], null],
      [[[110, null]], null],
      [
        [
          [110, 'merged'],
          [111, 'open'],
        ],
        null,
      ],
      [
        [
          [110, 'closed'],
          [111, 'merged'],
        ],
        2,
      ],
      [Array.from({ length: 25 }, (_, i) => [200 + i, 'merged'] as [number, 'merged']), 25],
    ];
    for (const [prs, attendu] of cas) {
      const [alice] = await team();
      for (const [numero, etat] of prs) if (etat !== null) await pr(alice, numero, etat);
      const s = await session(alice, { ts: ilYa(15) });
      await fil(alice, {
        prs: prs.map(([numero]) => numero),
        sessions: [{ id: s, date: ilYa(15) }],
      });
      const list = await of(alice, 'fil_dormant');
      expect(
        list.map((c) => (c.gabarit?.cle === 'filDormant' ? c.gabarit.valeurs.prs : -1)),
      ).toEqual(attendu === null ? [] : [attendu]);
    }
  });

  it('une session hier, un fil absorbé ou déjà clos : rien ; `maj_le` d’hier ne réveille pas le fil', async () => {
    const [alice] = await team();
    const hier = await session(alice, { ts: ilYa(1) });
    await fil(alice, { sessions: [{ id: hier, date: ilYa(1) }] });
    const s = await session(alice, { ts: ilYa(15) });
    const garde = await fil(alice, { projet: AUTRE });
    await fil(alice, { sessions: [{ id: s, date: ilYa(15) }], absorbePar: garde });
    await fil(alice, { sessions: [{ id: s, date: ilYa(15) }], closLe: ilYa(2) });
    expect(await of(alice, 'fil_dormant')).toEqual([]);

    const [bob] = await team();
    const t = await session(bob, { ts: ilYa(15) });
    const id = await fil(bob, { sessions: [{ id: t, date: ilYa(15) }], majLe: ilYa(1) });
    expect((await of(bob, 'fil_dormant')).map((c) => c.filId)).toEqual([id]);
  });

  it('un fil clos, rouvert, puis de nouveau dormant : de nouveau « clore », avec une autre clé', async () => {
    const [alice] = await team();
    const avant = await session(alice, { ts: ilYa(40) });
    const apres = await session(alice, { ts: ilYa(15) });
    const id = await fil(alice, {
      sessions: [
        { id: avant, date: ilYa(40) },
        { id: apres, date: ilYa(15) },
      ],
    });
    await proposition(alice, {
      regle: 'fil_dormant',
      cle: `${id}:${ilYa(40).toISOString()}`,
      decision: 'acceptee',
      filId: id,
    });
    expect(await cles(alice, 'fil_dormant')).toEqual([ici(`${id}:${ilYa(15).toISOString()}`)]);
  });

  it('une clé rejetée ne revient pas ; le fil d’un collègue, même partagé : rien', async () => {
    const [alice, paul] = await team();
    const s = await session(alice, { ts: ilYa(15) });
    const id = await fil(alice, { sessions: [{ id: s, date: ilYa(15) }] });
    await proposition(alice, {
      regle: 'fil_dormant',
      cle: `${id}:${ilYa(15).toISOString()}`,
      decision: 'rejetee',
      filId: id,
    });
    const p = await session(paul, { ts: ilYa(15), acl: [paul.userId, alice.userId] });
    await fil(paul, { sessions: [{ id: p, date: ilYa(15) }], acl: [paul.userId, alice.userId] });
    expect(await of(alice, 'fil_dormant')).toEqual([]);
  });
});

describe('notes_recurrentes', () => {
  const PROCHES = [
    'Start docker compose before running pnpm test:db',
    'Run docker compose up before pnpm test:db',
    'docker compose must be running before pnpm test:db',
  ];

  it('trois notes proches dans trois sessions vérifiées du même dépôt : « ajouter », sans texte, 3 preuves et 3 tours', async () => {
    const [alice] = await team();
    const notes = [];
    for (const [i, texte] of PROCHES.entries()) {
      const externalId = `session-${i}`;
      await session(alice, { externalId, ts: ilYa(i + 1) });
      notes.push(await note(alice, { texte, session: externalId, ts: ilYa(i + 1) }));
    }

    expect(await of(alice, 'notes_recurrentes')).toEqual([
      {
        regle: 'notes_recurrentes',
        projet: PROJET,
        cle: notes
          .map((n) => n.id)
          .toSorted()
          .join(','),
        action: 'ajouter',
        leconId: null,
        filId: null,
        versionCible: null,
        preuves: notes.map((n) => n.id),
        tours: notes.map((n) => n.tour),
        sessionsTouchees: 3,
        sessionsPeriode: 3,
        derniere: ilYa(1),
        gabarit: null,
      },
    ]);
  });

  it('une note proche de plus, quand ses voisines sont déjà citées par une proposition ouverte ou rejetée : rien', async () => {
    for (const decision of [null, 'rejetee'] as const) {
      const [alice] = await team();
      const notes = [];
      for (const [i, texte] of PROCHES.entries()) {
        await session(alice, { externalId: `session-${i}`, ts: ilYa(i + 2) });
        notes.push(await note(alice, { texte, session: `session-${i}`, ts: ilYa(i + 2) }));
      }
      const ids = notes.map((n) => n.id);
      await proposition(alice, {
        regle: 'notes_recurrentes',
        cle: ids.toSorted().join(','),
        decision,
        preuves: ids,
      });
      await session(alice, { externalId: 'session-3', ts: ilYa(1) });
      await note(alice, { texte: PROCHES[0] ?? '', session: 'session-3', ts: ilYa(1) });
      expect(await of(alice, 'notes_recurrentes')).toEqual([]);
    }
  });

  it('le seuil : les notes trop loin n’entrent pas dans le groupe', async () => {
    const [alice] = await team();
    const textes = [
      ...PROCHES,
      'Use biome check before every commit',
      'Run pnpm lint before pushing',
    ];
    const notes = [];
    for (const [i, texte] of textes.entries()) {
      await session(alice, { externalId: `session-${i}`, ts: ilYa(i + 1) });
      notes.push(await note(alice, { texte, session: `session-${i}`, ts: ilYa(i + 1) }));
    }
    const list = await of(alice, 'notes_recurrentes');
    expect(list.map((c) => c.preuves)).toEqual([notes.slice(0, 3).map((n) => n.id)]);
  });

  it('une seule session, des sessions inventées, deux dépôts, `remember`, un autre kind : rien', async () => {
    const cas: Array<Array<{ session: string; outil?: string; projet?: string }>> = [
      // trois notes d'une même session, qui déclarent trois sessions inventées
      [{ session: 'inventee-1' }, { session: 'inventee-2' }, { session: 'inventee-3' }],
      [{ session: 'session-0' }, { session: 'session-1' }, { session: 'session-2', projet: AUTRE }],
      [
        { session: 'session-0' },
        { session: 'session-1' },
        { session: 'session-2', outil: 'mcp:claude-ai' },
      ],
      [
        { session: 'session-0' },
        { session: 'session-1' },
        { session: 'session-2', outil: 'codex' },
      ],
    ];
    for (const notes of cas) {
      const [alice] = await team();
      for (let i = 0; i < 3; i++) await session(alice, { externalId: `session-${i}` });
      for (const [i, input] of notes.entries())
        await note(alice, { texte: PROCHES[i] ?? '', ...input });
      expect(await of(alice, 'notes_recurrentes')).toEqual([]);
    }
  });

  it('les notes d’un collègue partagées avec moi ne sont jamais lues', async () => {
    const [alice, paul] = await team();
    const acl = [paul.userId, alice.userId];
    for (const [i, texte] of PROCHES.entries()) {
      await session(paul, { externalId: `session-${i}`, acl });
      await note(paul, { texte, session: `session-${i}`, acl });
    }
    expect(await dreamCandidates(alice, NOW)).toEqual([]);
    expect(await of(paul, 'notes_recurrentes')).toHaveLength(1);
  });
});

describe('dreamCandidates', () => {
  it('ordonne les règles, puis le plus de sessions touchées, et n’écrit rien dans read_log', async () => {
    const [alice] = await team();
    await sessions(alice, 3, { commandes: [ko(X), ok(Y), ok(X)] });
    await sessions(alice, 3, { commandes: [ko('gh pr')] });
    await sessions(alice, 4, { commandes: [ko('pnpm build')] });
    const s = await session(alice, { ts: ilYa(15) });
    await fil(alice, { sessions: [{ id: s, date: ilYa(15) }] });

    const list = await dreamCandidates(alice, NOW);

    expect(list.map((c) => [c.regle, c.cle.replace(/^[0-9a-f-]{36}:.*/, 'fil')])).toEqual([
      ['reprise_repetee', `${X} → ${Y}`],
      ['echec_repete', 'commande:pnpm build'],
      ['echec_repete', 'commande:gh pr'],
      ['fil_dormant', 'fil'],
    ]);
    expect(
      await adminDb.select().from(readLog).where(eq(readLog.tenantId, alice.tenantId)),
    ).toEqual([]);
  });
});
