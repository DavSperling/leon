import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { turns as turnsTable } from '@/server/db/schema/memory';
import { adminDb } from '@/test/db';
import { dropTeams, emailOf, newTeam, seedIndexed } from '@/test/seed-indexed';
import { seedRun } from '@/test/seed-search';
import {
  BRIEFING_DAYS,
  BRIEFING_SESSIONS,
  gatherBriefingMaterial,
  MENTIONS_MAX,
  SESSION_TURNS_MAX,
  SESSION_USER_TURNS_MAX,
  TURN_CHARS,
  USER_TURN_CHARS,
} from './gather';

// La matière du point du matin, rassemblée sous les droits du lecteur : ses sessions sur le projet, ce qui a bougé
// dans le dépôt depuis sa dernière session, et ce qui le mentionne. Les fixtures passent par le propriétaire de la
// base ; la lecture, elle, se fait sous withTenant du lecteur.

const PROJECT = 'github.com/acme/leon';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);

const tenantIds: string[] = [];
let tenantId: string;
let alice: TenantContext;
let bob: TenantContext;
let zoe: TenantContext;
let aliceEmail: string;

async function session(
  owner: TenantContext,
  input: {
    title: string;
    project?: string;
    startedAgo: number;
    texts?: string[];
    kind?: 'claude_code' | 'codex';
  },
) {
  const start = ago(input.startedAgo);
  const texts = input.texts ?? [`Début de ${input.title}`, `Fin de ${input.title}`];
  const turns = texts.map((text, index) => ({
    text,
    role: (index % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    ts: new Date(start.getTime() + index * 60_000),
  }));
  return seedRun(owner, {
    kind: input.kind ?? 'claude_code',
    title: input.title,
    metadata: { project: input.project ?? PROJECT },
    turns,
    lastTurnAt: turns.at(-1)?.ts,
    status: 'done',
  });
}

async function githubItem(input: {
  title: string;
  repo: string;
  changedAgo: number;
  text: string;
}) {
  const ts = ago(input.changedAgo);
  return seedRun(alice, {
    kind: 'github',
    acl: [tenantId],
    title: input.title,
    metadata: {
      nature: 'ticket',
      url: `https://github.com/${input.repo}/pull/22`,
      origin: { repo: input.repo },
    },
    turns: [
      { text: `Description de ${input.title}`, ts: new Date(ts.getTime() - DAY), role: 'document' },
      { text: input.text, ts, role: 'participant', authorName: 'bob' },
    ],
    lastTurnAt: ts,
    status: 'done',
  });
}

beforeAll(async () => {
  const team = await newTeam(['Alice Martin', 'Bob Durand'], tenantIds);
  tenantId = team.tenantId;
  [alice, bob] = team.members as [TenantContext, TenantContext];
  const other = await newTeam(['Zoé Bernard'], tenantIds);
  [zoe] = other.members as [TenantContext];
  aliceEmail = await emailOf(alice);

  // Les sessions d'Alice : quatre de moins de 24 h sur le projet, donc d'hier ou d'aujourd'hui à toute heure (seules
  // les trois dernières comptent), deux trop anciennes, une sur un autre projet.
  await session(alice, { title: 'Session 23 heures', startedAgo: 23 * HOUR });
  await session(alice, { title: 'Session 22 heures', startedAgo: 22 * HOUR });
  await session(alice, { title: 'Session 21 heures', startedAgo: 21 * HOUR });
  await session(alice, { title: 'Session 3 jours', startedAgo: 3 * DAY });
  await session(alice, {
    title: 'Session de la veille',
    startedAgo: 20 * HOUR,
    texts: [
      'Corrige le jeton de rafraîchissement.',
      'Fait : le jeton est renouvelé avant expiration.',
    ],
  });
  await session(alice, { title: 'Session ancienne', startedAgo: (BRIEFING_DAYS + 3) * DAY });
  await session(alice, {
    title: 'Session autre projet',
    project: 'github.com/acme/autre',
    startedAgo: HOUR,
  });
  // La conversation privée de Bob sur le même dépôt.
  await session(bob, {
    title: 'Session privée de Bob',
    startedAgo: 2 * HOUR,
    texts: ['Bob seul : le salaire de Julie est confidentiel.', 'Noté.'],
  });

  await githubItem({
    title: '#22 Renouveler le jeton',
    repo: 'Acme/Leon',
    changedAgo: 3 * HOUR,
    text: 'Approuvé, je fusionne.',
  });
  await githubItem({
    title: '#18 Ancien ticket',
    repo: 'acme/leon',
    changedAgo: 4 * DAY,
    text: 'Fermé il y a longtemps.',
  });
  await githubItem({
    title: '#5 Autre dépôt',
    repo: 'acme/autre',
    changedAgo: 2 * HOUR,
    text: 'Rien à voir.',
  });

  // Ce qui mentionne Alice : un ticket Linear de l'équipe ; puis ce qui ne doit pas compter.
  await seedIndexed(
    bob,
    {
      kind: 'linear',
      acl: [tenantId],
      title: 'LIN-4 Démo client',
      metadata: { nature: 'ticket' },
      turns: [
        {
          text: `${aliceEmail.toUpperCase()} prépare la démo de jeudi.`,
          ts: ago(5 * HOUR),
          authorName: 'Julie',
          authorEmail: 'julie@acme.test',
        },
        {
          text: `Avant la session : ${aliceEmail} était en congé.`,
          ts: ago(3 * DAY),
          authorName: 'Julie',
          authorEmail: 'julie@acme.test',
        },
        {
          text: `Je signe ${aliceEmail} en bas de mon propre message.`,
          ts: ago(4 * HOUR),
          authorName: 'Alice',
          authorEmail: aliceEmail,
        },
      ],
    },
    null,
  );
  await seedIndexed(
    bob,
    {
      kind: 'claude_ai',
      title: 'Conversation privée de Bob',
      turns: [{ text: `Bob se demande si ${aliceEmail} est au courant.`, ts: ago(HOUR) }],
    },
    null,
  );
  await seedIndexed(
    alice,
    {
      kind: 'claude_code',
      title: 'Session sans projet',
      turns: [{ text: `Mon adresse est ${aliceEmail}.`, ts: ago(HOUR) }],
    },
    null,
  );
});

afterAll(() => dropTeams(tenantIds));

describe('gatherBriefingMaterial', () => {
  it('rend les trois dernières sessions de l’utilisateur sur ce projet, d’hier ou d’aujourd’hui, la plus récente d’abord', async () => {
    const material = await gatherBriefingMaterial(alice, PROJECT, new Date());

    expect(BRIEFING_SESSIONS).toBe(3);
    expect(material.project).toBe(PROJECT);
    expect(material.sessions.map((entry) => entry.source.title)).toEqual([
      'Session de la veille',
      'Session 21 heures',
      'Session 22 heures',
    ]);
    const [latest] = material.sessions;
    expect(latest?.source.kind).toBe('claude_code');
    expect(latest?.turns.map((turn) => [turn.role, turn.text])).toEqual([
      ['user', 'Corrige le jeton de rafraîchissement.'],
      ['assistant', 'Fait : le jeton est renouvelé avant expiration.'],
    ]);
  });

  it('lit BRIEFING_DAYS jours en arrière, puis ne garde que les tours d’hier ou d’aujourd’hui', async () => {
    const now = new Date();
    const material = await gatherBriefingMaterial(alice, PROJECT, now);

    expect(now.getTime() - material.since.getTime()).toBe(BRIEFING_DAYS * DAY);
    expect(JSON.stringify(material)).not.toContain('Session 3 jours');
  });

  it('rend les sources GitHub du dépôt qui ont bougé depuis, quelle que soit la casse du dépôt', async () => {
    const material = await gatherBriefingMaterial(alice, PROJECT, new Date());

    expect(material.changes.map((entry) => entry.source.title)).toEqual([
      '#22 Renouveler le jeton',
    ]);
    const [change] = material.changes;
    expect(change?.source.url).toBe('https://github.com/Acme/Leon/pull/22');
    expect(change?.turns.at(-1)).toMatchObject({
      role: 'participant',
      authorName: 'bob',
      text: 'Approuvé, je fusionne.',
    });
  });

  it('rend les passages qui mentionnent l’utilisateur depuis sa dernière session, sans ce qu’il a écrit lui-même', async () => {
    const material = await gatherBriefingMaterial(alice, PROJECT, new Date());

    expect(material.mentions.map((entry) => entry.excerpt.text)).toEqual([
      `${aliceEmail.toUpperCase()} prépare la démo de jeudi.`,
    ]);
    expect(material.mentions[0]?.source.title).toBe('LIN-4 Démo client');
    expect(material.mentions[0]?.excerpt.authorName).toBe('Julie');
    expect(material.mentions[0]?.passageId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('ne contient que ce que le lecteur voit : jamais la conversation privée d’un autre sur le même dépôt', async () => {
    const material = await gatherBriefingMaterial(alice, PROJECT, new Date());
    const text = JSON.stringify(material);

    expect(text).not.toContain('Session privée de Bob');
    expect(text).not.toContain('salaire de Julie');
    expect(text).not.toContain('Conversation privée de Bob');
    // Bob, lui, retrouve sa session : la lecture n'a pas simplement échoué.
    const asBob = await gatherBriefingMaterial(bob, PROJECT, new Date());
    expect(asBob.sessions.map((entry) => entry.source.title)).toEqual(['Session privée de Bob']);
    expect(JSON.stringify(asBob)).not.toContain('Corrige le jeton');
  });

  it('ne rend rien d’une autre organisation', async () => {
    const material = await gatherBriefingMaterial(zoe, PROJECT, new Date());

    expect(material.sessions).toEqual([]);
    expect(material.changes).toEqual([]);
    expect(material.mentions).toEqual([]);
  });

  // T18 : « mes sessions », tous outils de code confondus.
  it('rend aussi les sessions Codex de l’utilisateur sur le projet, avec celles de Claude Code', async () => {
    const project = 'github.com/acme/leon-codex';
    await session(alice, { title: 'Session Claude Code', project, startedAgo: 2 * HOUR });
    await session(alice, { title: 'Session Codex', project, startedAgo: HOUR, kind: 'codex' });

    const material = await gatherBriefingMaterial(alice, project, new Date());

    expect(material.sessions.map((entry) => [entry.source.kind, entry.source.title])).toEqual([
      ['codex', 'Session Codex'],
      ['claude_code', 'Session Claude Code'],
    ]);
  });

  it('sans session sur le projet, rend quand même les mentions ; un projet de dossier n’a pas de dépôt', async () => {
    const now = new Date();
    const material = await gatherBriefingMaterial(alice, 'dossier:0123456789abcdef', now);

    expect(material.sessions).toEqual([]);
    expect(material.changes).toEqual([]);
    expect(now.getTime() - material.since.getTime()).toBe(BRIEFING_DAYS * DAY);
    // Les mentions, elles, ne dépendent pas du projet.
    expect(material.mentions.map((entry) => entry.source.title)).toContain('LIN-4 Démo client');
  });
});

describe('gatherBriefingMaterial : bornes', () => {
  const local: string[] = [];
  afterAll(() => dropTeams(local));

  it('garde les derniers tours d’une session, et tous les messages de l’utilisateur, plus longs', async () => {
    const team = await newTeam(['Camille'], local);
    const [camille] = team.members as [TenantContext];
    const long = `${'mot '.repeat(USER_TURN_CHARS)}fin`;
    // Les tours pairs sont de l'utilisateur, les impairs de l'assistant (session()).
    const texts = Array.from({ length: SESSION_TURNS_MAX + 6 }, (_, index) =>
      index === 0 || index === SESSION_TURNS_MAX + 5 ? long : `Tour ${index}`,
    );
    await session(camille, { title: 'Longue session', startedAgo: 2 * HOUR, texts });

    const material = await gatherBriefingMaterial(camille, PROJECT, new Date());

    const turns = material.sessions[0]?.turns ?? [];
    // Les 24 derniers tours (6 à 29), plus les messages de l'utilisateur d'avant (0, 2, 4) ; pas les réponses 1, 3, 5.
    expect(turns).toHaveLength(SESSION_TURNS_MAX + 3);
    expect(turns.slice(1, 4).map((turn) => turn.text)).toEqual(['Tour 2', 'Tour 4', 'Tour 6']);
    const first = turns[0];
    expect(first?.role).toBe('user');
    expect(first?.text.length).toBeLessThanOrEqual(USER_TURN_CHARS + 1);
    expect(first?.text.length).toBeGreaterThan(TURN_CHARS + 1);
    const last = turns.at(-1);
    expect(last?.role).toBe('assistant');
    expect(last?.text.length).toBeLessThanOrEqual(TURN_CHARS + 1);
    expect(last?.text.endsWith('…')).toBe(true);
  });

  it('ne garde que les SESSION_USER_TURNS_MAX derniers messages de l’utilisateur', async () => {
    const team = await newTeam(['Dany'], local);
    const [dany] = team.members as [TenantContext];
    const texts = Array.from(
      { length: 2 * (SESSION_USER_TURNS_MAX + 5) },
      (_, index) => `Tour ${index}`,
    );
    await session(dany, { title: 'Très longue session', startedAgo: 3 * HOUR, texts });

    const material = await gatherBriefingMaterial(dany, PROJECT, new Date());

    const turns = material.sessions[0]?.turns ?? [];
    expect(turns.filter((turn) => turn.role === 'user')).toHaveLength(SESSION_USER_TURNS_MAX);
    expect(turns[0]?.text).toBe('Tour 10');
  });

  it('ne donne pas au point du matin le résumé d’une session écrit par Leon (T23)', async () => {
    const team = await newTeam(['Gaby'], local);
    const [gaby] = team.members as [TenantContext];
    const seeded = await session(gaby, { title: 'Session résumée', startedAgo: 2 * HOUR });
    await adminDb.insert(turnsTable).values({
      tenantId: gaby.tenantId,
      sourceId: seeded.sourceId,
      externalId: 'leon:resume:1',
      role: 'document',
      text: '## Où j’en suis\nRésumé de Leon',
      ts: ago(HOUR),
      captureMode: 'manual',
      acl: [gaby.userId],
    });

    const material = await gatherBriefingMaterial(gaby, PROJECT, new Date());

    expect(material.sessions[0]?.turns.map((turn) => turn.text)).toEqual([
      'Début de Session résumée',
      'Fin de Session résumée',
    ]);
  });

  // QD9 : les coulisses (lot 14) n'entrent jamais au point du matin : ni dans les tours d'une session, ni pour dater
  // son début, ni comme mention.
  it('ne donne au point du matin aucune coulisse d’une session', async () => {
    const team = await newTeam(['Hugo', 'Inès'], local);
    const [hugo, ines] = team.members as [TenantContext, TenantContext];
    const email = await emailOf(hugo);
    const start = ago(2 * HOUR);
    await seedRun(hugo, {
      kind: 'claude_code',
      title: 'Session avec coulisses',
      metadata: { project: PROJECT },
      turns: [
        { text: 'Raisonnement d’avant.', role: 'raisonnement', ts: ago(5 * DAY) },
        { text: 'Le message de Hugo.', role: 'user', ts: start },
        { text: '[consigne]\nLis a.txt.', role: 'sous_agent', ts: ago(HOUR) },
        { text: 'Read · a.txt · ok', role: 'appel_outil', ts: ago(HOUR) },
        { text: 'La réponse.', role: 'assistant', ts: ago(HOUR) },
      ],
      lastTurnAt: ago(HOUR),
      status: 'done',
    });
    // La session d'Inès, que Hugo voit : une coulisse qui le cite n'est pas une mention.
    await seedIndexed(
      ines,
      {
        kind: 'claude_code',
        acl: [team.tenantId],
        title: 'Session d’Inès',
        turns: [
          { text: `Je préviens ${email} plus tard.`, role: 'raisonnement', ts: ago(30 * 60_000) },
          { text: `Voir avec ${email}.`, role: 'user', ts: ago(20 * 60_000) },
        ],
      },
      null,
    );

    const material = await gatherBriefingMaterial(hugo, PROJECT, new Date());

    expect(material.sessions.map((entry) => entry.turns.map((turn) => turn.text))).toEqual([
      ['Le message de Hugo.', 'La réponse.'],
    ]);
    expect(material.mentions.map((entry) => entry.excerpt.text)).toEqual([`Voir avec ${email}.`]);
  });

  it(`rend ${MENTIONS_MAX} mentions au plus, les plus récentes d’abord`, async () => {
    const team = await newTeam(['Dominique', 'Eva'], local);
    const [dominique, eva] = team.members as [TenantContext, TenantContext];
    const email = await emailOf(dominique);
    await seedIndexed(
      eva,
      {
        kind: 'notion',
        acl: [team.tenantId],
        title: 'Page très bavarde',
        metadata: { nature: 'page' },
        turns: Array.from({ length: MENTIONS_MAX + 2 }, (_, index) => ({
          text: `Note ${index} pour ${email}.`,
          ts: ago((index + 1) * HOUR),
        })),
      },
      null,
    );

    const material = await gatherBriefingMaterial(dominique, PROJECT, new Date());

    expect(material.mentions).toHaveLength(MENTIONS_MAX);
    expect(material.mentions[0]?.excerpt.text).toBe(`Note 0 pour ${email}.`);
    expect(material.mentions.at(-1)?.excerpt.text).toBe(`Note ${MENTIONS_MAX - 1} pour ${email}.`);
  });

  it('ne prend pour une mention que l’adresse entière, pas une adresse qui la contient', async () => {
    const team = await newTeam(['Fanny', 'Gil'], local);
    const [fanny, gil] = team.members as [TenantContext, TenantContext];
    const email = await emailOf(fanny);
    await seedIndexed(
      gil,
      {
        kind: 'notion',
        acl: [team.tenantId],
        title: 'Adresses voisines',
        metadata: { nature: 'page' },
        turns: [
          { text: `Écrire à jacques.${email} demain.`, ts: ago(2 * HOUR) },
          { text: `Voir avec ${email}, merci.`, ts: ago(HOUR) },
        ],
      },
      null,
    );

    const material = await gatherBriefingMaterial(fanny, PROJECT, new Date());

    expect(material.mentions.map((entry) => entry.excerpt.text)).toEqual([
      `Voir avec ${email}, merci.`,
    ]);
  });
});
