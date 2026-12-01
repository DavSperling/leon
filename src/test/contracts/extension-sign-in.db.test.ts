import { eq } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vitest';
import { EXTENSION_TOKEN_NAME } from '@/capture/api-contract';
import { app } from '@/server/api/app';
import { hashApiToken } from '@/server/auth/api-tokens';
import { EXTENSION_IDS, parseAuthorizeParams, returnUrl } from '@/server/auth/computer-authorize';
import { signComputerCode } from '@/server/auth/computer-code';
import { apiTokens } from '@/server/db/schema/api-tokens';
import { adminDb } from '@/test/db';
import { createTestTenant } from '@/test/fixtures';
import { deleteJeton, postOrdinateurs } from '../../../extension/lib/api';
import { createMemoryStore } from '../../../extension/lib/memory-store';
import { CONSENT_VERSION, loadSettings, saveSettings } from '../../../extension/lib/settings';
import { type SignInDeps, signIn } from '../../../extension/lib/sign-in';

// api.ts lit l'adresse du serveur dans une variable que WXT type pour l'extension ; le typage de la racine ne la connaît
// pas (extension/ en est exclu).
declare global {
  interface ImportMetaEnv {
    readonly WXT_PUBLIC_LEON_URL?: string;
  }
}

// X5 de bout en bout : les vraies requêtes de l'extension (api.ts) passent par l'app Hono, sans réseau. Le corps de
// l'échange, le nom de la 201 et la révocation sont ceux que le serveur sert, pas des réponses écrites à la main.
afterEach(() => vi.unstubAllGlobals());

const rowOf = async (token: string | null) => {
  const [row] = await adminDb
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.tokenHash, hashApiToken(token ?? '')));
  return row;
};

it('« Se connecter » enregistre un jeton d’extension, et une seconde connexion révoque la première', async () => {
  const {
    members: [paul],
  } = await createTestTenant(['Paul']);
  if (!paul) throw new Error('membre de test manquant');
  vi.stubGlobal('fetch', (url: URL, init: RequestInit) => app.request(url.pathname, init));
  const store = createMemoryStore();
  await saveSettings(store, {
    consentAt: '2026-11-29T09:00:00.000Z',
    consentVersion: CONSENT_VERSION,
  });
  const id = EXTENSION_IDS.chrome.dev;
  const deps: SignInDeps = {
    store,
    serverUrl: 'http://localhost:3000',
    runtimeId: id,
    getRedirectURL: () => `https://${id}.chromiumapp.org/`,
    // « Autoriser » sur la page : le code signé pour l'empreinte reçue, comme l'action de la page.
    launchWebAuthFlow: async ({ url }) => {
      const params = parseAuthorizeParams(Object.fromEntries(new URL(url).searchParams));
      if (!params?.extension) throw new Error('le serveur refuse le lien');
      const code = signComputerCode({
        e: params.empreinte,
        u: paul.userId,
        t: paul.tenantId,
        k: 'extension',
      });
      return returnUrl(params, { code });
    },
    contains: async () => true,
    exchange: postOrdinateurs,
    revoke: deleteJeton,
    random: (length) => crypto.getRandomValues(new Uint8Array(length)),
  };

  expect(await signIn(deps)).toMatchObject({ kind: 'connected', previous: 'none' });
  const first = (await loadSettings(store)).token;
  expect(await rowOf(first)).toMatchObject({
    userId: paul.userId,
    kind: 'extension',
    name: EXTENSION_TOKEN_NAME,
    revokedAt: null,
  });

  expect(await signIn(deps)).toMatchObject({ kind: 'connected', previous: 'revoked' });
  expect((await rowOf(first))?.revokedAt).not.toBeNull();
  expect(await rowOf((await loadSettings(store)).token)).toMatchObject({
    kind: 'extension',
    revokedAt: null,
  });
});
