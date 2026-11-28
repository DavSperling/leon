import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_PATHS, ViewerProfileSchema } from '@/capture/api-contract';
import { INGEST_BODY_MAX_BYTES, IngestResultSchema } from '@/capture/turn';
import { createApiToken, generateApiToken, registerApiToken } from '@/server/auth/api-tokens';
import type { TenantContext } from '@/server/auth/tenant-context';
import { sources, turns } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import { enqueuePipelineStep } from '@/server/pipeline/queue';
import { apiRequest } from '@/test/api-request';
import { createTestTenant } from '@/test/fixtures';

vi.mock('@/server/pipeline/queue');

beforeEach(() => vi.mocked(enqueuePipelineStep).mockReset());

async function setup() {
  const { members } = await createTestTenant(['Paul', 'Marie']);
  const [paul, marie] = members;
  if (!paul || !marie) throw new Error('membres de test manquants');
  const [paulToken, marieToken] = await Promise.all([
    createApiToken(paul, 'test'),
    createApiToken(marie, 'test'),
  ]);
  return { paul, paulToken: paulToken.token, marieToken: marieToken.token };
}

const validBody = (externalId = `conv-${crypto.randomUUID()}`) => ({
  source: { kind: 'claude_ai', external_id: externalId, title: 'Relance ACME' },
  turns: [
    {
      external_id: 'msg-1',
      role: 'user',
      text: 'Bonjour',
      ts: '2026-10-13T09:00:00+02:00',
      capture_mode: 'network',
    },
  ],
});

describe('POST /api/v1/ingest', () => {
  it('répond 401 sans jeton', async () => {
    const response = await apiRequest(API_PATHS.ingest, { body: validBody() });
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
  });

  it('répond 202 avec un résultat conforme à IngestResultSchema', async () => {
    const { paulToken } = await setup();
    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: validBody() });
    expect(response.status).toBe(202);
    expect(IngestResultSchema.parse(await response.json())).toMatchObject({
      inserted: 1,
      skipped: 0,
    });
  });

  it('répond 400 sans jamais renvoyer les valeurs reçues', async () => {
    const { paulToken } = await setup();
    const body = validBody();
    const bad = { ...body, turns: [{ ...body.turns[0], role: 'secret-xyz' }] };

    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: bad });

    expect(response.status).toBe(400);
    const text = await response.text();
    expect(text).not.toContain('secret-xyz');
    expect(JSON.parse(text)).toEqual({
      error: 'Invalid request',
      issues: [{ path: 'turns.0.role', code: 'invalid_value' }],
    });
  });

  // Les coulisses (lot 14) n'ont que leur route, POST /api/v1/coulisses : la base accepte leurs rôles, l'ingestion non.
  it.each(['raisonnement', 'sous_agent', 'appel_outil'])(
    'répond 400 à un tour de rôle %s',
    async (role) => {
      const { paulToken } = await setup();
      const body = validBody();
      const bad = { ...body, turns: [{ ...body.turns[0], role }] };

      const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: bad });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: 'Invalid request',
        issues: [{ path: 'turns.0.role', code: 'invalid_value' }],
      });
    },
  );

  // Ni un connecteur ni un fil de travail (T39 : seul le serveur crée un fil, D21).
  it.each(['github', 'leon_fil'])(
    "répond 400 au type %s : un jeton d'appareil ne fabrique pas cette source",
    async (kind) => {
      const { paulToken } = await setup();
      const body = validBody();
      const bad = { ...body, source: { ...body.source, kind } };

      const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: bad });

      expect(response.status).toBe(400);
      expect(JSON.parse(await response.text())).toEqual({
        error: 'Invalid request',
        issues: [{ path: 'source.kind', code: 'invalid_value' }],
      });
    },
  );

  it('range la clé de projet dans metadata.project de la source', async () => {
    const { paul, paulToken } = await setup();
    const body = validBody();
    const withProject = {
      ...body,
      source: { ...body.source, kind: 'claude_code', project: 'github.com/acme/leon' },
    };

    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: withProject });

    expect(response.status).toBe(202);
    const { sourceId } = IngestResultSchema.parse(await response.json());
    const [stored] = await withTenant(paul, (tx) =>
      tx.select({ metadata: sources.metadata }).from(sources).where(eq(sources.id, sourceId)),
    );
    expect(stored?.metadata).toMatchObject({ project: 'github.com/acme/leon' });
  });

  // La marque des tours injectés (T43) : vraie, fausse, ou inconnue (null) quand la CLI ne l'envoie pas.
  it('range la marque injecte de chaque tour : vraie, fausse, et nulle sans le champ', async () => {
    const { paul, paulToken } = await setup();
    const [base] = validBody().turns;
    const body = {
      source: { kind: 'claude_code', external_id: `session-${crypto.randomUUID()}` },
      turns: [
        { ...base, external_id: 'tape', injecte: false },
        {
          ...base,
          external_id: 'injecte',
          injecte: true,
          text: '<task-notification>fini</task-notification>',
        },
        { ...base, external_id: 'inconnu' },
      ],
    };

    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body });

    expect(response.status).toBe(202);
    const { sourceId } = IngestResultSchema.parse(await response.json());
    const stored = await withTenant(paul, (tx) =>
      tx
        .select({ externalId: turns.externalId, injecte: turns.injecte })
        .from(turns)
        .where(eq(turns.sourceId, sourceId)),
    );
    expect(Object.fromEntries(stored.map((row) => [row.externalId, row.injecte]))).toEqual({
      tape: false,
      injecte: true,
      inconnu: null,
    });
  });

  it("répond 400 à un projet qui n'est pas une clé, sans renvoyer la valeur reçue", async () => {
    const { paulToken } = await setup();
    const body = validBody();
    const bad = { ...body, source: { ...body.source, project: 'evil' } };

    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: bad });

    expect(response.status).toBe(400);
    const text = await response.text();
    expect(text).not.toContain('evil');
    expect(JSON.parse(text)).toEqual({
      error: 'Invalid request',
      issues: [{ path: 'source.project', code: 'invalid_format' }],
    });
  });

  it('répond 400 à une adresse de dépôt en guise de clé : la clé ne porte jamais de jeton', async () => {
    const { paulToken } = await setup();
    const body = validBody();
    const bad = {
      ...body,
      source: { ...body.source, project: 'https://utilisateur:jeton@github.com/acme/leon.git' },
    };

    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: bad });

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain('jeton');
  });

  // T57 (C14, D38) : writeNote est le seul chemin qui crée une note ; la route d'ingestion ne l'accepte plus.
  it('répond 400 au kind mcp_remember, sans rien écrire, et accepte encore les autres kinds de la capture', async () => {
    const { paul, paulToken } = await setup();
    const body = validBody();

    const note = await apiRequest(API_PATHS.ingest, {
      token: paulToken,
      body: { ...body, source: { ...body.source, kind: 'mcp_remember' } },
    });
    const unknownKey = await apiRequest(API_PATHS.ingest, {
      token: paulToken,
      body: { ...body, source: { ...body.source, inconnu: 'x' } },
    });

    expect(note.status).toBe(400);
    expect(unknownKey.status).toBe(400);
    expect(await withTenant(paul, (tx) => tx.select({ id: sources.id }).from(sources))).toEqual([]);
    for (const kind of ['claude_code', 'codex', 'cursor', 'antigravity', 'chatgpt']) {
      const response = await apiRequest(API_PATHS.ingest, {
        token: paulToken,
        body: { ...validBody(), source: { ...validBody().source, kind } },
      });
      expect(response.status, kind).toBe(202);
    }
  });

  // X6 du plan de l'extension : un jeton `extension` n'écrit que des conversations ChatGPT et claude.ai.
  describe('avec un jeton extension', () => {
    async function extensionToken(ctx: TenantContext): Promise<string> {
      const token = generateApiToken();
      if (!(await registerApiToken(ctx, 'Extension', token, 'extension')))
        throw new Error('jeton extension non enregistré');
      return token;
    }

    it.each(['chatgpt', 'claude_ai'])('répond 202 à la source %s', async (kind) => {
      const { paul } = await setup();
      const token = await extensionToken(paul);
      const body = { ...validBody(), source: { ...validBody().source, kind } };

      const response = await apiRequest(API_PATHS.ingest, { token, body });

      expect(response.status).toBe(202);
      expect(IngestResultSchema.parse(await response.json())).toMatchObject({ inserted: 1 });
    });

    it.each(['claude_code', 'codex', 'cursor', 'antigravity'])(
      'répond 403 à la source %s, sans rien écrire',
      async (kind) => {
        const { paul } = await setup();
        const token = await extensionToken(paul);
        const body = { ...validBody(), source: { ...validBody().source, kind } };

        const response = await apiRequest(API_PATHS.ingest, { token, body });

        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: 'Source kind not allowed for this token' });
        expect(await withTenant(paul, (tx) => tx.select({ id: sources.id }).from(sources))).toEqual(
          [],
        );
        expect(enqueuePipelineStep).not.toHaveBeenCalled();
      },
    );

    // Les sortes d'avant gardent leurs droits : un ordinateur envoie toujours ses sessions de code.
    it('laisse un jeton d’ordinateur envoyer une session de code', async () => {
      const { paul } = await setup();
      const token = generateApiToken();
      await registerApiToken(paul, 'Ordinateur : MacBook', token, 'ordinateur');
      const body = { ...validBody(), source: { ...validBody().source, kind: 'claude_code' } };

      expect((await apiRequest(API_PATHS.ingest, { token, body })).status).toBe(202);
    });
  });

  it('répond 400 à un corps vide', async () => {
    const { paulToken } = await setup();
    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, method: 'POST' });
    expect(response.status).toBe(400);
  });

  it('répond 413 à un corps de 2 Mio + 1 octet', async () => {
    const { paulToken } = await setup();
    const envelope = JSON.stringify('');
    const filler = 'a'.repeat(INGEST_BODY_MAX_BYTES + 1 - envelope.length);

    const response = await apiRequest(API_PATHS.ingest, { token: paulToken, body: filler });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'Request too large' });
  });

  it('isole la même conversation envoyée par deux collègues, sans rien révéler', async () => {
    // Une source par propriétaire : rien ne révèle qu'un collègue a déjà envoyé la même conversation.
    const { paulToken, marieToken } = await setup();
    const body = validBody();
    const send = async (token: string) =>
      IngestResultSchema.parse(await (await apiRequest(API_PATHS.ingest, { token, body })).json());
    const fromPaul = await send(paulToken);

    const response = await apiRequest(API_PATHS.ingest, { token: marieToken, body });

    expect(response.status).toBe(202);
    const fromMarie = IngestResultSchema.parse(await response.json());
    expect(fromMarie).toMatchObject({ inserted: 1, skipped: 0 });
    expect(fromMarie.sourceId).not.toBe(fromPaul.sourceId);
    expect(await send(paulToken)).toMatchObject({ sourceId: fromPaul.sourceId, inserted: 0 });
  });

  it("n'envoie aucun en-tête CORS", async () => {
    const { paulToken } = await setup();
    const responses = [
      await apiRequest(API_PATHS.ingest, { body: validBody() }),
      await apiRequest(API_PATHS.ingest, { token: paulToken, body: validBody() }),
      await apiRequest(API_PATHS.me, { token: paulToken }),
    ];
    for (const response of responses) {
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
  });
});

describe('GET /api/v1/me', () => {
  it('renvoie un profil conforme à ViewerProfileSchema', async () => {
    const { paul, paulToken } = await setup();
    const response = await apiRequest(API_PATHS.me, { token: paulToken });
    expect(response.status).toBe(200);
    expect(ViewerProfileSchema.parse(await response.json())).toMatchObject({
      userId: paul.userId,
      tenantId: paul.tenantId,
      userName: 'Paul',
    });
  });

  it('répond 401 sans jeton', async () => {
    expect((await apiRequest(API_PATHS.me)).status).toBe(401);
  });
});
