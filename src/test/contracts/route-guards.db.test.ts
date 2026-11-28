import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '@/server/api/app';
import { generateApiToken, registerApiToken } from '@/server/auth/api-tokens';
import type { TenantContext } from '@/server/auth/tenant-context';
import { createTestTenant } from '@/test/fixtures';

// Toute route de l'API demande une identité : un jeton (CLI, extension, MCP) ou une session de l'interface. Appelée
// sans rien, elle répond 401 ou 403, jamais 200, 404 ou 500. Une route ajoutée sans `requireApiToken` ni
// `requireSession` fait échouer ce test (le contrat des routes à jeton, api-contract.db.test.ts, ne couvre que la
// liste API_PATHS ; chaque route de session est aussi vérifiée par session-routes.db.test.ts).
//
// Seules exceptions, publiques par nature : la santé du serveur ; Better Auth (inscription, connexion) ; le
// déroulé OAuth des connecteurs, qui garde ses propres contrôles (formulaire posté de la même origine, puis la
// session, sinon renvoi vers /sign-in ; retour lié à un cookie signé et à la même session), vérifiés par
// oauth-routes.db.test.ts.
//
// Une exception à la règle « requireApiToken ou requireSession », qui reste pourtant sous ce test : POST /api/v1/ordinateurs
// (`leon login`) n'a ni l'un ni l'autre, le jeton de la CLI n'étant pas encore en base. Elle est gardée par le code signé
// (K4) et par la forme du jeton, et répond 401 sans l'un ni l'autre ; ses cas sont dans computer-routes.db.test.ts.
//
// Le serveur d'autorisation OAuth du MCP distant (/api/oauth/clients et /api/oauth/jeton, une liste fermée) est public
// lui aussi : l'inscription d'un assistant (claude.ai, ChatGPT…) et l'échange de son code contre des jetons se font
// sans jeton ni session, par nature, puisqu'il n'a encore rien. Ses routes ont leurs propres contrôles (adresses de
// retour de la liste fermée L11, code signé à usage unique et PKCE, 4 puis 8 Ko d'entrée) ; leurs cas sont dans
// oauth-routes.db.test.ts, et api-contract.db.test.ts garde les deux routes (400 à un POST sans corps valide, ni 401 ni 404).
//
// Les notifications de Microsoft Graph (POST /api/microsoft/notifications) arrivent sans jeton ni session : seul le
// clientState de chacune, comparé en base à l'empreinte de son abonnement, la fait compter, et elle ne fait que rendre
// une connexion due. Ses cas sont dans microsoft-routes.db.test.ts.
//
// Les alertes de Gmail (POST /api/google/notifications) arrivent de Google Cloud Pub/Sub, sans jeton ni session : seul
// le secret au bout de l'adresse de l'abonnement (LEON_GMAIL_PUSH_TOKEN) les fait compter, et elles ne font que rendre
// dues les connexions Gmail d'une adresse. Ses cas sont dans google-routes.db.test.ts.
const PUBLIC = [
  /^\/api\/health$/,
  /^\/api\/auth\//,
  /^\/api\/v1\/connexions\/oauth\//,
  /^\/api\/oauth\/(clients|jeton)$/, // liste fermée : une route OAuth de plus se garde, ou s'ajoute ici à la main
  /^\/api\/microsoft\/notifications$/,
  /^\/api\/linear\/webhooks$/, // alertes signées de Linear : linear-routes.db.test.ts
  // Les alertes de Notion (POST /api/notion/webhooks) arrivent sans jeton ni session : seule leur signature, le HMAC
  // du corps avec LEON_NOTION_WEBHOOK_TOKEN, les fait compter (401 sinon), et elles ne font que rendre des connexions
  // dues. La demande de vérification d'un abonnement n'est que journalisée. Ses cas : notion-routes.db.test.ts.
  /^\/api\/notion\/webhooks$/,
  // Les alertes de Fathom (fathom/webhook.ts) : seul le jeton de leur adresse, comparé en base à son empreinte, les
  // fait compter, et elles ne font que rendre une connexion due. Leurs cas sont dans fathom-routes.db.test.ts.
  /^\/api\/fathom\/webhooks\/:jeton$/,
  /^\/api\/trello\/webhooks\/:token$/, // les alertes de Trello : la signature de chacune en fait foi
  /^\/api\/google\/notifications$/,
];

const isPublic = (path: string) => PUBLIC.some((pattern) => pattern.test(path));

const guarded = [...new Set(app.routes.map((route) => `${route.method} ${route.path}`))].filter(
  (route) => !isPublic(route.split(' ')[1] ?? ''),
);

describe('gardes des routes de l’API', () => {
  it('trouve les routes à garder : la lecture des routes de l’application fonctionne', () => {
    expect(guarded).toEqual(
      expect.arrayContaining([
        'POST /api/v1/ingest',
        'GET /api/v1/me',
        'ALL /api/mcp',
        'GET /api/v1/recherche/reponse',
        'POST /api/v1/ordinateurs',
      ]),
    );
  });

  // Liste fermée : une route de plus sous /api/oauth/ doit entrer ici à la main, sinon elle est gardée comme les autres.
  it('seules l’inscription et la route des jetons de OAuth sont publiques', () => {
    expect(['/api/oauth/clients', '/api/oauth/jeton'].every(isPublic)).toBe(true);
    for (const path of ['/api/oauth/autre', '/api/oauth/', '/api/oauth/jeton/x', '/api/oauth']) {
      expect(isPublic(path)).toBe(false);
    }
  });

  it.each(guarded)('%s répond 401 ou 403 sans identité', async (route) => {
    expect([401, 403]).toContain((await call(route)).status);
  });
});

// La sorte `extension` (X6 du plan de l'extension sur les magasins) : son jeton n'ouvre que ces trois routes. Refuser
// est le défaut du garde : toute autre route de la liste, une route ajoutée demain comprise, lui répond 401 ou 403.
// POST /api/v1/ordinateurs ne cherche pas le jeton en base, il l'enregistre : son code signé le garde (ses cas sont dans
// computer-routes.db.test.ts).
const EXTENSION_ROUTES = ['GET /api/v1/me', 'POST /api/v1/ingest', 'DELETE /api/v1/jeton'];

describe('gardes des routes de l’API, avec un jeton extension', () => {
  let paul: TenantContext;
  beforeAll(async () => {
    const { members } = await createTestTenant(['Paul']);
    if (!members[0]) throw new Error('membre de test manquant');
    paul = members[0];
  });

  it('les trois routes qu’il ouvre sont des routes gardées', () => {
    expect(guarded).toEqual(expect.arrayContaining(EXTENSION_ROUTES));
  });

  it.each(
    guarded.filter((route) => ![...EXTENSION_ROUTES, 'POST /api/v1/ordinateurs'].includes(route)),
  )('%s répond 401 ou 403 à un jeton extension', async (route) => {
    const token = generateApiToken();
    await registerApiToken(paul, 'Extension', token, 'extension');

    expect([401, 403]).toContain((await call(route, token)).status);
  });
});

// Appelle la route déclarée (« GET /api/v1/me »), ses paramètres remplacés, avec un corps vide et, s'il y en a un, le jeton.
async function call(route: string, token?: string): Promise<Response> {
  const [declared = 'GET', path = ''] = route.split(' ');
  const method = declared === 'ALL' ? 'POST' : declared;
  const withBody = method !== 'GET' && method !== 'HEAD';
  return app.request(path.replace(/:[^/]+/g, () => randomUUID()).replace(/\*/g, 'x'), {
    method,
    headers: {
      ...(withBody ? { 'content-type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: withBody ? '{}' : undefined,
  });
}
