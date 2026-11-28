import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_PATHS } from '@/capture/api-contract';
import {
  createApiToken,
  createGrant,
  generateApiToken,
  listApiTokens,
  registerApiToken,
  revokeApiToken,
} from '@/server/auth/api-tokens';
import { auth } from '@/server/auth/auth';
import { createUserWithOrganization } from '@/server/auth/sign-up';
import { resolveTenantContext, type TenantContext } from '@/server/auth/tenant-context';
import { apiTokens } from '@/server/db/schema/api-tokens';
import { members, organizations, users } from '@/server/db/schema/auth';
import { adminDb } from '@/test/db';
import { TEST_ENV } from '@/test/test-env';
import { app } from './app';
import { type ApiEnv, apiTokenGuard, requireApiToken } from './require-api-token';

afterEach(() => vi.restoreAllMocks());

const testApp = new Hono<ApiEnv>()
  .use(requireApiToken)
  .get('/', (c) => c.json({ ctx: c.var.ctx, tokenId: c.var.tokenId }));

// La route montée avec l'option qui accepte les jetons des assistants (seul /api/mcp la passe).
const assistantApp = new Hono<ApiEnv>()
  .use(apiTokenGuard({ assistant: true }))
  .get('/', (c) => c.json({ ctx: c.var.ctx, tokenId: c.var.tokenId }));

// Un appel `initialize` à /api/mcp avec ce jeton d'accès.
const initialize = (token: string) =>
  app.request(API_PATHS.mcp, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'test', version: '1.0.0' },
      },
    }),
  });

const password = 'motdepasse-solide';

async function signUp(email = `paul-${randomUUID()}@example.com`): Promise<TenantContext> {
  const result = await createUserWithOrganization({
    name: 'Paul',
    email,
    password,
    organizationName: 'Organisation de Paul',
  });
  if (!result.ok) throw new Error(`inscription refusée : ${result.error}`);
  const ctx = await resolveTenantContext(result.userId, result.tenantId);
  if (!ctx) throw new Error('contexte introuvable');
  return ctx;
}

// Espionne console.* : aucun appel ne doit contenir le jeton.
function spyConsole() {
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const spies = methods.map((method) => vi.spyOn(console, method));
  return () => spies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args));
}

describe('requireApiToken', () => {
  it("répond 401 avec WWW-Authenticate sans en-tête d'autorisation", async () => {
    const response = await testApp.request('/');
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
    expect(await response.json()).toEqual({ error: 'Missing or invalid token' });
  });

  it('répond 401 à un jeton mal formé', async () => {
    const response = await testApp.request('/', { headers: { Authorization: 'Bearer abc' } });
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
  });

  it('répond 401 à un jeton bien formé mais inconnu, sans le journaliser', async () => {
    const calls = spyConsole();
    const token = `leon_${'a'.repeat(43)}`;
    const response = await testApp.request('/', { headers: { Authorization: `Bearer ${token}` } });
    expect(response.status).toBe(401);
    expect(calls().join('\n')).not.toContain(token.slice(5));
  });

  it('renseigne le contexte avec un jeton valide, sans le journaliser', async () => {
    const paul = await signUp();
    const { id, token } = await createApiToken(paul, 'CLI');
    const calls = spyConsole();

    const response = await testApp.request('/', { headers: { Authorization: `Bearer ${token}` } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ctx: paul, tokenId: id });
    expect(calls().join('\n')).not.toContain(token.slice(5));
  });
});

// F9 : un jeton assistant n'ouvre que /api/mcp ; partout ailleurs, le même 401 qu'un jeton inconnu.
describe('jeton assistant', () => {
  const grantInput = () => ({
    grantId: randomUUID(),
    clientRef: 'a'.repeat(64),
    clientName: 'Claude',
    clientHost: 'claude.ai',
    name: 'Claude',
  });

  async function assistantToken(ctx: TenantContext): Promise<string> {
    const grant = await createGrant(ctx, grantInput());
    if (!grant) throw new Error('branchement non créé');
    return grant.accessToken;
  }

  it('est refusé par requireApiToken, avec la même réponse qu’un jeton inconnu', async () => {
    const token = await assistantToken(await signUp());
    const get = (bearer: string) =>
      testApp.request('/', { headers: { Authorization: `Bearer ${bearer}` } });

    const refused = await get(token);
    const unknown = await get(generateApiToken());

    expect(refused.status).toBe(401);
    expect(refused.status).toBe(unknown.status);
    expect(refused.headers.get('WWW-Authenticate')).toBe(unknown.headers.get('WWW-Authenticate'));
    expect(await refused.json()).toEqual(await unknown.json());
  });

  it('est accepté quand la route est montée avec l’option, comme les autres sortes de jetons', async () => {
    const paul = await signUp();
    const manual = (await createApiToken(paul, 'CLI')).token;
    const computerToken = generateApiToken();
    await registerApiToken(paul, 'Ordinateur : MacBook', computerToken, 'ordinateur');

    for (const token of [await assistantToken(paul), manual, computerToken]) {
      const response = await assistantApp.request('/', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.status).toBe(200);
      expect(((await response.json()) as { ctx: TenantContext }).ctx).toEqual(paul);
    }
  });

  it('reste refusé quand il est expiré, même sur la route qui l’accepte', async () => {
    const paul = await signUp();
    const token = await assistantToken(paul);
    await adminDb
      .update(apiTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiTokens.userId, paul.userId));

    const response = await assistantApp.request('/', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(401);
  });

  it.each([
    ['GET', API_PATHS.me],
    ['POST', API_PATHS.ingest],
    ['GET', `${API_PATHS.briefing}?projet=github.com/acme/projet`],
    ['POST', API_PATHS.faits],
    ['POST', API_PATHS.contexte],
    ['DELETE', API_PATHS.jeton],
    ['POST', API_PATHS.retrait],
  ])('%s %s répond 401 à un jeton assistant', async (method, path) => {
    const token = await assistantToken(await signUp());

    const response = await app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : '{}',
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Missing or invalid token' });
  });

  it('est accepté par /api/mcp', async () => {
    const token = await assistantToken(await signUp());

    expect((await initialize(token)).status).toBe(200);
  });

  // M08 : « Révoquer » dans Assistants connectés (revokeTokenAction → revokeApiToken) coupe l'assistant à l'appel suivant.
  it('est refusé par /api/mcp une fois révoqué dans Réglages', async () => {
    const paul = await signUp();
    const token = await assistantToken(paul);
    expect((await initialize(token)).status).toBe(200);

    const [row] = await listApiTokens(paul);
    expect(row).toMatchObject({ kind: 'assistant', clientName: 'Claude', clientHost: 'claude.ai' });
    expect(await revokeApiToken(paul, row?.id ?? '')).toBe(true);

    const response = await initialize(token);
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('resource_metadata=');
  });

  it('est refusé par /api/mcp sans jeton', async () => {
    const response = await app.request(API_PATHS.mcp, { method: 'POST', body: '{}' });
    expect(response.status).toBe(401);
  });
});

// X6 du plan de l'extension : un jeton `extension` n'ouvre que GET /me, POST /ingest et DELETE /jeton ; partout ailleurs,
// /api/mcp compris, le même 401 qu'un jeton inconnu. Refuser est le défaut du garde.
describe('jeton extension', () => {
  async function extensionToken(ctx: TenantContext): Promise<string> {
    const token = generateApiToken();
    if (!(await registerApiToken(ctx, 'Extension', token, 'extension')))
      throw new Error('jeton extension non enregistré');
    return token;
  }

  const extensionApp = new Hono<ApiEnv>()
    .use(apiTokenGuard({ extension: true }))
    .get('/', (c) => c.json({ tokenKind: c.var.tokenKind }));

  const send = (method: string, path: string, token: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });

  it('est refusé par requireApiToken et par la route des assistants, avec la même réponse qu’un jeton inconnu', async () => {
    const token = await extensionToken(await signUp());

    for (const guarded of [testApp, assistantApp]) {
      const get = (bearer: string) =>
        guarded.request('/', { headers: { Authorization: `Bearer ${bearer}` } });
      const refused = await get(token);
      const unknown = await get(generateApiToken());

      expect(refused.status).toBe(401);
      expect(refused.headers.get('WWW-Authenticate')).toBe(unknown.headers.get('WWW-Authenticate'));
      expect(await refused.json()).toEqual(await unknown.json());
    }
  });

  it('est accepté quand la route est montée avec l’option, qui pose sa sorte ; l’assistant y reste refusé', async () => {
    const paul = await signUp();
    const manual = (await createApiToken(paul, 'CLI')).token;
    const computerToken = generateApiToken();
    await registerApiToken(paul, 'Ordinateur : MacBook', computerToken, 'ordinateur');
    const grant = await createGrant(paul, {
      grantId: randomUUID(),
      clientRef: 'a'.repeat(64),
      clientName: 'Claude',
      clientHost: 'claude.ai',
      name: 'Claude',
    });
    if (!grant) throw new Error('branchement non créé');
    const get = (bearer: string) =>
      extensionApp.request('/', { headers: { Authorization: `Bearer ${bearer}` } });

    for (const [token, kind] of [
      [await extensionToken(paul), 'extension'],
      [manual, 'manuel'],
      [computerToken, 'ordinateur'],
    ] as const) {
      const response = await get(token);
      expect(response.status, kind).toBe(200);
      expect(await response.json()).toEqual({ tokenKind: kind });
    }
    expect((await get(grant.accessToken)).status).toBe(401);
  });

  it('ouvre GET /me, sans journaliser le jeton', async () => {
    const paul = await signUp();
    const token = await extensionToken(paul);
    const calls = spyConsole();

    const me = await send('GET', API_PATHS.me, token);

    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ userId: paul.userId, tenantId: paul.tenantId });
    expect(calls().join('\n')).not.toContain(token.slice(5));
  });

  // W11 : « Déconnecter » sur la carte de Réglages (revokeTokenAction → revokeApiToken) coupe l'extension à l'appel suivant.
  it('déconnecté dans Réglages, GET /me le refuse et la ligne est révoquée', async () => {
    const paul = await signUp();
    const token = await extensionToken(paul);
    expect((await send('GET', API_PATHS.me, token)).status).toBe(200);

    const [row] = await listApiTokens(paul);
    expect(row).toMatchObject({ kind: 'extension', name: 'Extension', revokedAt: null });
    expect(await revokeApiToken(paul, row?.id ?? '')).toBe(true);

    expect((await send('GET', API_PATHS.me, token)).status).toBe(401);
    expect((await listApiTokens(paul))[0]?.revokedAt).toBeInstanceOf(Date);
  });

  it('se révoque lui-même par DELETE /jeton, puis GET /me le refuse', async () => {
    const token = await extensionToken(await signUp());

    expect((await send('DELETE', API_PATHS.jeton, token)).status).toBe(204);

    expect((await send('GET', API_PATHS.me, token)).status).toBe(401);
  });

  it.each([
    ['GET', `${API_PATHS.briefing}?projet=github.com/acme/projet`],
    ['POST', API_PATHS.chercher],
    ['POST', API_PATHS.noter],
    ['POST', API_PATHS.usages],
    ['POST', API_PATHS.faits],
    ['POST', API_PATHS.contexte],
    ['POST', API_PATHS.retrait],
  ])('%s %s répond 401 à un jeton extension', async (method, path) => {
    const token = await extensionToken(await signUp());

    const response = await send(method, path, token);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Missing or invalid token' });
  });

  it('est refusé par /api/mcp, avec le 401 de la ressource', async () => {
    const token = await extensionToken(await signUp());

    const response = await initialize(token);

    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('resource_metadata=');
  });
});

// Les sortes d'avant gardent leurs droits : un jeton manuel ou d'ordinateur passe le garde de chacune de ces routes
// (200, 204 ou 400 selon la requête, jamais 401 ni 403). POST /ingest, avec une session de code : ingest-routes.db.test.ts.
describe('jetons manuel et ordinateur, à côté de la sorte extension', () => {
  async function tokenOf(kind: 'manuel' | 'ordinateur'): Promise<string> {
    const paul = await signUp();
    if (kind === 'manuel') return (await createApiToken(paul, 'CLI')).token;
    const token = generateApiToken();
    await registerApiToken(paul, 'Ordinateur : MacBook', token, 'ordinateur');
    return token;
  }

  const routes = [
    ['GET', API_PATHS.me, undefined],
    ['GET', API_PATHS.briefing, undefined],
    ['POST', API_PATHS.chercher, {}],
    ['POST', API_PATHS.noter, {}],
    ['POST', API_PATHS.usages, {}],
    ['DELETE', API_PATHS.jeton, undefined],
  ] as const;

  it.each(
    (['manuel', 'ordinateur'] as const).flatMap((kind) =>
      routes.map(([method, path, body]) => [kind, method, path, body] as const),
    ),
  )('un jeton %s passe le garde de %s %s', async (kind, method, path, body) => {
    const token = await tokenOf(kind);

    const response = await app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    expect([401, 403]).not.toContain(response.status);
  });

  it.each(['manuel', 'ordinateur'] as const)(
    'un jeton %s est accepté par /api/mcp',
    async (kind) => {
      expect((await initialize(await tokenOf(kind))).status).toBe(200);
    },
  );
});

describe('montage de Better Auth', () => {
  it('répond sur /api/auth/ok', async () => {
    const response = await app.request('/api/auth/ok');
    expect(response.status).toBe(200);
  });

  it("refuse la suppression d'une organisation, même à son propriétaire", async () => {
    const email = `paul-${randomUUID()}@example.com`;
    const paul = await signUp(email);
    const { headers } = await auth.api.signInEmail({
      body: { email, password },
      returnHeaders: true,
    });
    const cookie = headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookie).toMatch(/^better-auth\.session_token=/);

    const response = await app.request('/api/auth/organization/delete', {
      method: 'POST',
      headers: { cookie, origin: TEST_ENV.BETTER_AUTH_URL, 'content-type': 'application/json' },
      body: JSON.stringify({ organizationId: paul.tenantId }),
    });

    expect(response.status).not.toBe(200);
    const rows = await adminDb
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, paul.tenantId));
    expect(rows).toEqual([{ id: paul.tenantId }]);
  });

  // La suppression d'un compte passe par `deleteAccount` : la route de Better Auth, qui effacerait la ligne `user`
  // et emporterait le travail de la personne avec elle, reste fermée.
  it('refuse la suppression de son compte par Better Auth', async () => {
    const email = `paul-${randomUUID()}@example.com`;
    const paul = await signUp(email);

    const response = await app.request('/api/auth/delete-user', {
      method: 'POST',
      headers: { cookie: await sessionCookie(email), ...jsonFromApp },
      body: JSON.stringify({ password }),
    });

    expect(response.status).not.toBe(200);
    const rows = await adminDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, paul.userId));
    expect(rows).toEqual([{ id: paul.userId }]);
  });

  // Aucun e-mail n'est vérifié dans ce jet : quiconque s'inscrit avec l'adresse invitée ne doit pas
  // pouvoir rejoindre l'organisation, même en connaissant l'identifiant de l'invitation. L'appli n'invite que par ses
  // propres liens (0033) : les routes d'invitation de Better Auth sont fermées (auth.ts), l'invitation est créée ici
  // côté serveur.
  it("refuse d'accepter une invitation de Better Auth, avec un e-mail non vérifié", async () => {
    const paulEmail = `paul-${randomUUID()}@example.com`;
    const paul = await signUp(paulEmail);
    const invitedEmail = `marie-${randomUUID()}@example.com`;
    const byPaul = { cookie: await sessionCookie(paulEmail), ...jsonFromApp };
    const body = { email: invitedEmail, role: 'member' as const, organizationId: paul.tenantId };
    const invite = await app.request('/api/auth/organization/invite-member', {
      method: 'POST',
      headers: byPaul,
      body: JSON.stringify(body),
    });
    expect(invite.status).toBe(404);
    const { id: invitationId } = await auth.api.createInvitation({
      body,
      headers: new Headers(byPaul),
    });

    const attacker = await signUp(invitedEmail);
    const response = await app.request('/api/auth/organization/accept-invitation', {
      method: 'POST',
      headers: { cookie: await sessionCookie(invitedEmail), ...jsonFromApp },
      body: JSON.stringify({ invitationId }),
    });

    expect(response.status).not.toBe(200);
    const membership = await adminDb
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.userId, attacker.userId), eq(members.organizationId, paul.tenantId)));
    expect(membership).toEqual([]);
  });
});

const jsonFromApp = { origin: TEST_ENV.BETTER_AUTH_URL, 'content-type': 'application/json' };

async function sessionCookie(email: string): Promise<string> {
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  return headers.get('set-cookie')?.split(';')[0] ?? '';
}
