import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { ingestRuns, sources, turns } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import { enqueuePipelineStep } from '@/server/pipeline/queue';
import { adminPool } from '@/test/db';
import { createTestTenant, seedConnection } from '@/test/fixtures';
import { interbloquer, ligne } from '@/test/interblocage';
import {
  type ConnectionRef,
  ingestConnectorItems,
  removeConnectorItems,
  removeConnectorTurns,
} from './ingest-items';
import { type NormalizedItem, normalizeItem } from './normalize';
import type { ConnectorItem, ConnectorTurn } from './types';

vi.mock('@/server/pipeline/queue');

// Organisation Paul + Marie (Paul branche l'outil), une autre organisation (Zoé).
// Les connexions viennent de la fixture `seedConnection` (insertion hors RLS, jamais due).

const tenantIds: string[] = [];
let tenantId: string;
let paul: TenantContext;
let marie: TenantContext;
let zoe: TenantContext;

beforeAll(async () => {
  const team = await createTestTenant(['Paul', 'Marie']);
  const other = await createTestTenant(['Zoé']);
  tenantId = team.tenantId;
  [paul, marie] = team.members as [TenantContext, TenantContext];
  [zoe] = other.members as [TenantContext];
  tenantIds.push(team.tenantId, other.tenantId);
});

// Les connexions sont partagées par tous les fichiers de test : on retire les nôtres, et seulement elles.
afterAll(async () => {
  await adminPool.query('delete from connections where tenant_id = any($1)', [tenantIds]);
});

beforeEach(() => vi.mocked(enqueuePipelineStep).mockReset());
afterEach(() => vi.restoreAllMocks());

// Une connexion GitHub de l'équipe, créée par `ctx` (fixture partagée, secret chiffré).
async function connectionOf(ctx: TenantContext): Promise<ConnectionRef> {
  return { id: await seedConnection(ctx), provider: 'github', createdBy: ctx.userId };
}

const body = (text: string): ConnectorTurn => ({
  externalId: 'body',
  role: 'document',
  author: { name: 'Marie Durand', email: 'marie@acme.test' },
  text,
  ts: '2026-10-14T09:00:00Z',
});
const comment = (n: number, text: string): ConnectorTurn => ({
  externalId: `comment:${n}`,
  role: 'participant',
  author: { name: 'Paul Martin', email: 'paul@acme.test' },
  text,
  ts: `2026-10-14T1${n}:00:00Z`,
});

function connectorItem(
  externalId: string,
  turnList: ConnectorTurn[],
  title = 'Ticket',
): ConnectorItem {
  return {
    externalId,
    nature: 'ticket',
    title,
    url: `https://github.com/acme/leon/issues/${externalId}`,
    updatedAt: '2026-10-14T12:00:00Z',
    origin: { repo: 'acme/leon' },
    turns: turnList,
  };
}

function normalized(item: ConnectorItem): NormalizedItem {
  const result = normalizeItem(item, 'github');
  if (!result) throw new Error('élément refusé par la normalisation');
  return result;
}

const readSources = (ctx: TenantContext, id: string) =>
  withTenant(ctx, (tx) => tx.select().from(sources).where(eq(sources.id, id)));
const readTurns = (ctx: TenantContext, sourceId: string) =>
  withTenant(ctx, (tx) => tx.select().from(turns).where(eq(turns.sourceId, sourceId)));
const readRuns = (ctx: TenantContext, sourceId: string) =>
  withTenant(ctx, (tx) => tx.select().from(ingestRuns).where(eq(ingestRuns.sourceId, sourceId)));

async function sourceIdOf(ctx: TenantContext, externalId: string): Promise<string> {
  const [row] = await withTenant(ctx, (tx) =>
    tx.select({ id: sources.id }).from(sources).where(eq(sources.externalId, externalId)),
  );
  if (!row) throw new Error('source introuvable');
  return row.id;
}

describe('ingestConnectorItems', () => {
  it('crée la source, ses tours et un run pour un élément à deux tours', async () => {
    const connection = await connectionOf(paul);
    const externalId = `issue:${randomUUID()}`;
    const item = normalized(
      connectorItem(externalId, [body('Le site plante au chargement.'), comment(1, 'Je regarde.')]),
    );

    const result = await ingestConnectorItems(paul, connection, [item]);

    expect(result).toMatchObject({ sources: 1, turns: 2 });
    expect(result.runs).toHaveLength(1);
    const sourceId = await sourceIdOf(paul, externalId);
    const [source] = await readSources(paul, sourceId);
    expect(source).toMatchObject({
      kind: 'github',
      ownerUserId: paul.userId,
      acl: [tenantId],
      connectionId: connection.id,
      title: 'Ticket',
      metadata: {
        nature: 'ticket',
        url: `https://github.com/acme/leon/issues/${externalId}`,
        origin: { repo: 'acme/leon' },
        updatedAt: '2026-10-14T12:00:00.000Z',
      },
    });
    expect(source?.lastTurnAt?.toISOString()).toBe('2026-10-14T11:00:00.000Z');
    const stored = await readTurns(paul, sourceId);
    expect(stored).toHaveLength(2);
    expect(stored.every((t) => t.captureMode === 'connector')).toBe(true);
    expect(stored.every((t) => t.acl.length === 1 && t.acl[0] === tenantId)).toBe(true);
    expect(stored.map((t) => [t.role, t.authorName, t.authorEmail]).sort()).toEqual([
      ['document', 'Marie Durand', 'marie@acme.test'],
      ['participant', 'Paul Martin', 'paul@acme.test'],
    ]);
    const [run] = await readRuns(paul, sourceId);
    expect(run).toMatchObject({
      id: result.runs[0],
      status: 'queued',
      step: 'index',
      acl: [tenantId],
    });
    expect([...(run?.turnIds ?? [])].sort()).toEqual(stored.map((t) => t.id).sort());
    expect(enqueuePipelineStep).toHaveBeenCalledExactlyOnceWith('index', {
      ingestRunId: result.runs[0],
      tenantId,
      userId: paul.userId,
    });
  });

  // Le côté de l'auteur et la note interne viennent de l'outil et suivent le tour jusqu'à la base, où la
  // recherche les relira : un tour sans côté (l'outil ne le dit pas) reste sans côté.
  it("enregistre le côté de l'auteur et la note interne de chaque tour", async () => {
    const connection = await connectionOf(paul);
    const externalId = `issue:${randomUUID()}`;
    const item = normalized(
      connectorItem(externalId, [
        { ...body('Le site plante au chargement.'), side: 'external' },
        { ...comment(1, 'Je regarde.'), side: 'team', internalNote: true },
        comment(2, 'Je ne sais pas qui parle.'),
      ]),
    );

    await ingestConnectorItems(paul, connection, [item]);

    const stored = await readTurns(paul, await sourceIdOf(paul, externalId));
    expect(stored.map((t) => [t.role, t.text, t.authorSide, t.internalNote]).sort()).toEqual([
      ['document', 'Le site plante au chargement.', 'external', false],
      ['participant', 'Je ne sais pas qui parle.', null, false],
      ['participant', 'Je regarde.', 'team', true],
    ]);
  });

  // Les destinataires d'un courrier suivent le tour jusqu'à la base, où la fiche de la personne les lira ; un
  // tour sans destinataires garde deux listes vides.
  it('enregistre les destinataires « à » et « copie » de chaque tour', async () => {
    const connection = await connectionOf(paul);
    const externalId = `thread:${randomUUID()}`;
    const recipients = { to: ['Julie@Acme.test', 'paul@client.test'], cc: ['zoe@acme.test'] };
    const item = normalized(
      connectorItem(externalId, [
        { ...comment(1, 'Voici le devis.'), recipients },
        comment(2, 'Sans destinataires.'),
      ]),
    );

    await ingestConnectorItems(paul, connection, [item]);

    const stored = await readTurns(paul, await sourceIdOf(paul, externalId));
    expect(stored.map((t) => [t.text, t.recipientsTo, t.recipientsCc]).sort()).toEqual([
      ['Sans destinataires.', [], []],
      ['Voici le devis.', ['julie@acme.test', 'paul@client.test'], ['zoe@acme.test']],
    ]);
  });

  // Le fait « envoyé par une machine ou en nombre » d'un courrier reçu suit le tour jusqu'à la base, où l'agent
  // « Brouillons de réponse » le relira ; un tour dont l'outil ne dit rien reste nul. Un tour relevé avant (sans le
  // fait) le garde nul quand la relève suivante le relit : l'ingestion ne réécrit pas un tour déjà là.
  it('enregistre si un courrier reçu est un envoi automatique, nul quand l’outil ne le dit pas, même relu ensuite', async () => {
    const connection = await connectionOf(paul);
    const externalId = `thread:${randomUUID()}`;
    const before = comment(3, 'Relevé avant.');
    await ingestConnectorItems(paul, connection, [normalized(connectorItem(externalId, [before]))]);

    await ingestConnectorItems(paul, connection, [
      normalized(
        connectorItem(externalId, [
          { ...comment(1, 'Nos nouveautés.'), automated: true },
          { ...comment(2, 'Un point ?'), automated: false },
          { ...before, automated: true },
          comment(4, 'Sans le fait.'),
        ]),
      ),
    ]);

    const stored = await readTurns(paul, await sourceIdOf(paul, externalId));
    expect(stored.map((t) => [t.text, t.automated]).sort()).toEqual([
      ['Nos nouveautés.', true],
      ['Relevé avant.', null],
      ['Sans le fait.', null],
      ['Un point ?', false],
    ]);
  });

  it("montre la source, ses tours et son run à toute l'équipe, à personne d'autre", async () => {
    const connection = await connectionOf(paul);
    const externalId = `issue:${randomUUID()}`;
    await ingestConnectorItems(paul, connection, [
      normalized(connectorItem(externalId, [body('Texte partagé.')])),
    ]);
    const sourceId = await sourceIdOf(paul, externalId);

    expect(await readSources(marie, sourceId)).toHaveLength(1);
    expect(await readTurns(marie, sourceId)).toHaveLength(1);
    expect(await readRuns(marie, sourceId)).toHaveLength(1);
    expect(await readSources(zoe, sourceId)).toHaveLength(0);
    expect(await readTurns(zoe, sourceId)).toHaveLength(0);
    expect(await readRuns(zoe, sourceId)).toHaveLength(0);
  });

  it('ne crée ni tour ni run quand le même élément revient', async () => {
    const connection = await connectionOf(paul);
    const item = normalized(
      connectorItem(`issue:${randomUUID()}`, [
        body('Texte stable.'),
        comment(1, 'Un commentaire.'),
      ]),
    );
    await ingestConnectorItems(paul, connection, [item]);
    vi.mocked(enqueuePipelineStep).mockReset();

    const again = await ingestConnectorItems(paul, connection, [item]);

    expect(again).toEqual({ sources: 1, turns: 0, runs: [] });
    expect(enqueuePipelineStep).not.toHaveBeenCalled();
  });

  it("ne traite que le commentaire ajouté et met le titre à jour quand l'élément s'allonge", async () => {
    const connection = await connectionOf(paul);
    const externalId = `issue:${randomUUID()}`;
    await ingestConnectorItems(paul, connection, [
      normalized(connectorItem(externalId, [body('Texte stable.')], 'Ancien titre')),
    ]);
    const sourceId = await sourceIdOf(paul, externalId);
    vi.mocked(enqueuePipelineStep).mockReset();

    const longer = await ingestConnectorItems(paul, connection, [
      normalized(
        connectorItem(
          externalId,
          [body('Texte stable.'), comment(2, 'Nouveau commentaire.')],
          'Nouveau titre',
        ),
      ),
    ]);

    expect(longer).toMatchObject({ sources: 1, turns: 1 });
    expect((await readSources(paul, sourceId))[0]?.title).toBe('Nouveau titre');
    const added = (await readTurns(paul, sourceId)).filter(
      (t) => t.text === 'Nouveau commentaire.',
    );
    const newRun = (await readRuns(paul, sourceId)).find((run) => run.id === longer.runs[0]);
    expect(newRun?.turnIds).toEqual(added.map((t) => t.id));
    expect(enqueuePipelineStep).toHaveBeenCalledOnce();
  });

  it("ne crée qu'un tour quand un seul paragraphe d'une longue page change", async () => {
    const connection = await connectionOf(paul);
    const externalId = `page:${randomUUID()}`;
    const paragraph = (word: string) => `${word} bêta gamma. `.repeat(350).trim();
    const page = (second: string) =>
      normalized(
        connectorItem(externalId, [
          body([paragraph('Alpha'), second, paragraph('Delta')].join('\n\n')),
        ]),
      );
    const first = await ingestConnectorItems(paul, connection, [page(paragraph('Epsilon'))]);
    expect(first.turns).toBe(3);

    const edited = await ingestConnectorItems(paul, connection, [page(paragraph('Zêta'))]);

    expect(edited.turns).toBe(1);
    expect(edited.runs).toHaveLength(1);
    const sourceId = await sourceIdOf(paul, externalId);
    expect(await readTurns(paul, sourceId)).toHaveLength(3);
  });

  // 0113 : l'ancien prix d'un devis corrigé ne doit plus se chercher ni se répondre.
  it('un texte modifié remplace l’ancien ; ce que l’outil n’a pas rendu cette fois reste', async () => {
    const connection = await connectionOf(paul);
    const externalId = `page:${randomUUID()}`;
    const read = async (turnList: ConnectorTurn[]) => {
      await ingestConnectorItems(paul, connection, [
        normalized(connectorItem(externalId, turnList)),
      ]);
      const rows = await readTurns(paul, await sourceIdOf(paul, externalId));
      return rows.map((turn) => turn.text).sort();
    };
    const long = (word: string) => `${word} bêta gamma. `.repeat(350).trim();
    await read([body('Prix : 900 €.'), comment(1, 'Bon pour accord.'), comment(2, 'Merci.')]);

    expect(await read([body('Prix : 1 200 €.'), comment(2, ' ')])).toEqual([
      'Bon pour accord.',
      'Prix : 1 200 €.',
    ]);
    // Un texte qui devient long (découpé), puis perd sa dernière part sans que les autres changent, puis redevient court.
    const parts = [long('Alpha'), long('Delta'), long('Zêta')];
    expect(await read([body(parts.join('\n\n'))])).toEqual(['Bon pour accord.', ...parts].sort());
    expect(await read([body(parts.slice(0, 2).join('\n\n'))])).toEqual(
      ['Bon pour accord.', ...parts.slice(0, 2)].sort(),
    );
    expect(await read([body('Prix : 900 €.')])).toEqual(['Bon pour accord.', 'Prix : 900 €.']);
  });

  it('un texte modifié ne touche ni l’élément voisin, ni la copie d’un collègue', async () => {
    const mine = await connectionOf(paul);
    const theirs = await connectionOf(marie);
    const [edited, other] = [`page:${randomUUID()}`, `page:${randomUUID()}`];
    const item = (id: string, text: string) => normalized(connectorItem(id, [body(text)]));
    await ingestConnectorItems(paul, mine, [item(edited, 'Avant.'), item(other, 'Voisin.')]);
    await ingestConnectorItems(marie, theirs, [item(edited, 'Avant.')]);

    await ingestConnectorItems(paul, mine, [item(edited, 'Après.')]);

    const { rows } = await adminPool.query<{ owner: string; text: string }>(
      `select s.owner_user_id as owner, t.text from turns t join sources s on s.id = t.source_id
        where s.external_id = any($1) order by t.text`,
      [[edited, other]],
    );
    expect(rows).toEqual([
      { owner: paul.userId, text: 'Après.' },
      { owner: marie.userId, text: 'Avant.' },
      { owner: paul.userId, text: 'Voisin.' },
    ]);
  });

  it('un interblocage (une ouverture qui tamponne) : la relève reprend, et chaque tour ne s’écrit qu’une fois', async () => {
    const connection = await connectionOf(paul);
    const [b, a] = [`issue:b-${randomUUID()}`, `issue:a-${randomUUID()}`];
    const premiers = [b, a].map((id) => normalized(connectorItem(id, [body('Premier.')])));
    await ingestConnectorItems(paul, connection, premiers);
    const [idB, idA] = [await sourceIdOf(paul, b), await sourceIdOf(paul, a)];
    const suite = [b, a].map((id) =>
      normalized(connectorItem(id, [body('Premier.'), comment(1, 'Suite.')])),
    );
    const info = vi.spyOn(console, 'info');

    // La relève tient B, puis attend A, que le client tient avant de demander B.
    const result = await interbloquer(ligne('sources', idA), ligne('sources', idB), () =>
      ingestConnectorItems(paul, connection, suite),
    );

    expect(result).toMatchObject({ sources: 2, turns: 2 });
    expect(await readTurns(paul, idB)).toHaveLength(2);
    expect(await readTurns(paul, idA)).toHaveLength(2);
    expect(info).toHaveBeenCalledWith('[leon]', 'reprise', {
      label: 'connecteur.ingestion',
      code: '40P01',
      essai: 1,
    });
  });

  it('crée une source et un run par élément quand trois arrivent en un appel', async () => {
    const connection = await connectionOf(paul);
    const items = [1, 2, 3].map((n) =>
      normalized(
        connectorItem(`issue:${randomUUID()}`, [body(`Ticket numéro ${n}.`)], `Ticket ${n}`),
      ),
    );

    const result = await ingestConnectorItems(paul, connection, items);

    expect(result).toMatchObject({ sources: 3, turns: 3 });
    expect(new Set(result.runs).size).toBe(3);
    expect(enqueuePipelineStep).toHaveBeenCalledTimes(3);
    for (const item of items) {
      const sourceId = await sourceIdOf(paul, item.externalId);
      expect(await readTurns(paul, sourceId)).toHaveLength(1);
      expect(await readRuns(paul, sourceId)).toHaveLength(1);
    }
  });

  it('range un titre vide comme « sans titre » plutôt que comme un texte vide', async () => {
    const connection = await connectionOf(paul);
    const externalId = `issue:${randomUUID()}`;

    await ingestConnectorItems(paul, connection, [
      normalized(connectorItem(externalId, [body('Texte.')], '  ')),
    ]);

    const [source] = await readSources(paul, await sourceIdOf(paul, externalId));
    expect(source?.title).toBeNull();
  });

  it("n'échoue pas quand la mise en file échoue : le run reste queued", async () => {
    const connection = await connectionOf(paul);
    const externalId = `issue:${randomUUID()}`;
    vi.mocked(enqueuePipelineStep).mockRejectedValueOnce(new Error('file indisponible'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await ingestConnectorItems(paul, connection, [
      normalized(connectorItem(externalId, [body('Texte.')])),
    ]);

    expect(result.turns).toBe(1);
    const sourceId = await sourceIdOf(paul, externalId);
    expect((await readRuns(paul, sourceId))[0]?.status).toBe('queued');
    expect(spy).toHaveBeenCalledWith('[leon]', 'ingest.enqueue', expect.any(String));
    spy.mockRestore();
  });

  it("accepte un élément dont le texte, le titre, l'auteur, les identifiants, l'origine et l'adresse portent un octet nul", async () => {
    const connection = await connectionOf(paul);
    const nul = '\u0000';
    const externalId = `issue:${randomUUID()}`;
    const dirty = connectorItem(
      `${externalId.slice(0, 10)}${nul}${externalId.slice(10)}`,
      [
        {
          externalId: `bo${nul}dy`,
          role: 'document',
          author: { name: `Marie${nul} Durand`, email: `marie${nul}@acme.test` },
          text: `Le texte${nul} avec un octet nul.`,
          ts: '2026-10-14T09:00:00Z',
        },
      ],
      `Titre${nul} nul`,
    );
    dirty.url = `https://github.com/acme/leon/issues/${nul}1`;
    dirty.origin = { [`re${nul}po`]: `acme${nul}/leon` };

    const result = await ingestConnectorItems(paul, connection, [normalized(dirty)]);

    expect(result.turns).toBe(1);
    const sourceId = await sourceIdOf(paul, externalId);
    const [source] = await readSources(paul, sourceId);
    expect(source?.title).toBe('Titre nul');
    expect(source?.metadata).toMatchObject({ origin: { repo: 'acme/leon' } });
    expect((await readTurns(paul, sourceId))[0]).toMatchObject({
      text: 'Le texte avec un octet nul.',
      authorName: 'Marie Durand',
    });
  });

  // JSON.stringify écrit la moitié isolée d'un emoji « \ud83d » : un jsonb la refuse, un text non.
  it("accepte un élément dont le titre, l'origine et l'adresse portent la moitié isolée d'un emoji", async () => {
    const connection = await connectionOf(paul);
    const half = '\ud83d';
    const externalId = `issue:${randomUUID()}`;
    const dirty = connectorItem(
      `${externalId.slice(0, 10)}${half}${externalId.slice(10)}`,
      [
        {
          externalId: `bo${half}dy`,
          role: 'document',
          author: { name: `Marie${half} Durand`, email: 'marie@acme.test' },
          text: `Le texte${half} garde son 😀.`,
          ts: '2026-10-14T09:00:00Z',
        },
      ],
      `Titre${half} coupé`,
    );
    dirty.url = `https://github.com/acme/leon/issues/${half}1`;
    dirty.origin = { [`re${half}po`]: `acme${half}/leon` };

    const result = await ingestConnectorItems(paul, connection, [normalized(dirty)]);

    expect(result.turns).toBe(1);
    const sourceId = await sourceIdOf(
      paul,
      `${externalId.slice(0, 10)}\ufffd${externalId.slice(10)}`,
    );
    const [source] = await readSources(paul, sourceId);
    expect(source?.title).toBe('Titre\ufffd coupé');
    expect(source?.metadata).toMatchObject({
      url: 'https://github.com/acme/leon/issues/\ufffd1',
      origin: { 're\ufffdpo': 'acme\ufffd/leon' },
    });
    expect((await readTurns(paul, sourceId))[0]).toMatchObject({
      text: 'Le texte\ufffd garde son 😀.',
      authorName: 'Marie\ufffd Durand',
    });
  });

  // Une bo\u00eete mail est personnelle : son texte brut reste \u00e0 son propri\u00e9taire, comme une conversation.
  it('garde la source, ses tours et son run priv\u00e9s au cr\u00e9ateur quand le connecteur le demande', async () => {
    const connection = { ...(await connectionOf(paul)), privateRaw: true };
    const externalId = `thread:${randomUUID()}`;
    const item = normalized(connectorItem(externalId, [comment(1, 'Mon contrat de travail.')]));

    const result = await ingestConnectorItems(paul, connection, [item]);

    expect(result.turns).toBe(1);
    const sourceId = await sourceIdOf(paul, externalId);
    expect((await readSources(paul, sourceId))[0]?.acl).toEqual([paul.userId]);
    expect((await readTurns(paul, sourceId))[0]?.acl).toEqual([paul.userId]);
    expect((await readRuns(paul, sourceId))[0]?.acl).toEqual([paul.userId]);
    expect(await readSources(marie, sourceId)).toEqual([]);
    expect(await readTurns(marie, sourceId)).toEqual([]);
    expect(await readRuns(marie, sourceId)).toEqual([]);
  });

  // Un événement d'agenda devenu privé (audit n° 13) : sa source, ses tours et son run partent ; la même clé d'un
  // autre propriétaire reste.
  it('retire les éléments que la connexion signale, et seulement les siens', async () => {
    const mine = { ...(await connectionOf(paul)), privateRaw: true };
    const theirs = { ...(await connectionOf(marie)), privateRaw: true };
    const externalId = `event:${randomUUID()}`;
    const item = normalized(connectorItem(externalId, [body('Entretien RH.')]));
    await ingestConnectorItems(paul, mine, [item]);
    await ingestConnectorItems(marie, theirs, [item]);
    const sourceId = await sourceIdOf(paul, externalId);

    expect(await removeConnectorItems(paul, mine, [externalId, 'event:inconnu'])).toBe(1);

    expect(await readSources(paul, sourceId)).toEqual([]);
    const { rows } = await adminPool.query(
      'select count(*)::int as n from turns where source_id = $1',
      [sourceId],
    );
    expect(rows[0].n).toBe(0);
    expect(await sourceIdOf(marie, externalId)).toBeTruthy();
  });

  // Audit 2 : la connexion qui a relevé l'événement a été supprimée (sa source est détachée), puis recréée. La
  // nouvelle connexion du même créateur et du même outil retire l'événement devenu privé.
  it('retire aussi un élément relevé par une connexion supprimée depuis', async () => {
    const old = { ...(await connectionOf(paul)), privateRaw: true };
    const externalId = `event:${randomUUID()}`;
    await ingestConnectorItems(paul, old, [
      normalized(connectorItem(externalId, [body('Entretien RH.')])),
    ]);
    const sourceId = await sourceIdOf(paul, externalId);
    await adminPool.query('delete from connections where id = $1', [old.id]);
    const current = { ...(await connectionOf(paul)), privateRaw: true };

    expect(await removeConnectorItems(paul, current, [externalId])).toBe(1);

    expect(await readSources(paul, sourceId)).toEqual([]);
  });
});

// Migration 0095 : un message supprimé chez l'outil part de son fil ; un fil resté sans message part aussi. Les
// identifiants de message portent leur canal : ils sont uniques dans tout l'outil, comme ceux de Teams.
describe('removeConnectorTurns', () => {
  const message = (id: string, text: string): ConnectorTurn => ({
    ...comment(1, text),
    externalId: `message:canal/${id}`,
  });

  it('retire les tours signalés, seulement dans les sources de la connexion, et un fil devenu vide', async () => {
    const mine = { ...(await connectionOf(paul)), privateRaw: true };
    const theirs = { ...(await connectionOf(marie)), privateRaw: true };
    const [devis, merci, seul] = [randomUUID(), randomUUID(), randomUUID()];
    const fil = `thread:${randomUUID()}`;
    const filSeul = `thread:${randomUUID()}`;
    await ingestConnectorItems(paul, mine, [
      normalized(connectorItem(fil, [message(devis, 'Le devis.'), message(merci, 'Merci.')])),
      normalized(connectorItem(filSeul, [message(seul, 'Un message seul.')])),
    ]);
    await ingestConnectorItems(marie, theirs, [
      normalized(connectorItem(fil, [message(devis, 'Le devis.')])),
    ]);
    const filId = await sourceIdOf(paul, fil);
    const seulId = await sourceIdOf(paul, filSeul);

    const ids = [devis, seul, randomUUID()].map((id) => `message:canal/${id}`);
    expect(await removeConnectorTurns(paul, mine, ids)).toBe(2);

    // Rangé sous « racine#empreinte » : la racine suffit à le retrouver.
    const left = (await readTurns(paul, filId)).map((turn) => turn.externalId);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatch(new RegExp(`^message:canal/${merci}#[0-9a-f]{12}$`));
    expect(await readSources(paul, seulId)).toEqual([]);
    expect(await readTurns(marie, await sourceIdOf(marie, fil))).toHaveLength(1);
  });

  it('retrouve toutes les parts d’un message découpé', async () => {
    const mine = { ...(await connectionOf(paul)), privateRaw: true };
    const long = randomUUID();
    const fil = `thread:${randomUUID()}`;
    const paragraph = 'Un long paragraphe sur le devis, ses délais et son budget. '.repeat(400);
    await ingestConnectorItems(paul, mine, [
      normalized(connectorItem(fil, [message(long, paragraph), message(randomUUID(), 'Merci.')])),
    ]);
    const filId = await sourceIdOf(paul, fil);
    const parts = (await readTurns(paul, filId)).filter((turn) => turn.externalId.includes(long));
    expect(parts.length).toBeGreaterThan(1);

    expect(await removeConnectorTurns(paul, mine, [`message:canal/${long}`])).toBe(parts.length);
    expect(await readTurns(paul, filId)).toHaveLength(1);
  });

  it('ne retire rien pour une connexion d’un autre membre ni d’une autre organisation', async () => {
    const mine = { ...(await connectionOf(paul)), privateRaw: true };
    const theirs = { ...(await connectionOf(marie)), privateRaw: true };
    const devis = randomUUID();
    const id = `message:canal/${devis}`;
    const fil = `thread:${randomUUID()}`;
    await ingestConnectorItems(paul, mine, [
      normalized(connectorItem(fil, [message(devis, 'Le devis.')])),
    ]);

    expect(await removeConnectorTurns(marie, mine, [id])).toBe(0);
    expect(await removeConnectorTurns(marie, theirs, [id])).toBe(0);
    expect(await removeConnectorTurns(zoe, mine, [id])).toBe(0);
    expect(await readTurns(paul, await sourceIdOf(paul, fil))).toHaveLength(1);
  });
});
