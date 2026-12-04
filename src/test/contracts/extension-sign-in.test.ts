import { describe, expect, it } from 'vitest';
import { EXTENSION_TOKEN_NAME } from '@/capture/api-contract';
import { EXTENSION_IDS, parseAuthorizeParams, returnUrl } from '@/server/auth/computer-authorize';
import { createMemoryStore } from '../../../extension/lib/memory-store';
import { CONSENT_VERSION, saveSettings } from '../../../extension/lib/settings';
import { type SignInDeps, signIn } from '../../../extension/lib/sign-in';
import en from '../../../messages/en.json';
import fr from '../../../messages/fr.json';
import { readText } from './files';

// « Se connecter » (W14) contre la page d'autorisation du serveur (X1, X3) : l'adresse que l'extension ouvre doit
// passer parseAuthorizeParams, et le retour que bâtit returnUrl doit passer le contrôle de l'extension. Sous Chrome,
// getRedirectURL rend https://<id>.chromiumapp.org/ ; sous Firefox, l'adresse calculée à la main dans
// extension-id.test.ts (printf '%s' 'leon-dev@leonmemory.com' | shasum -a 1).
const SERVER = 'http://localhost:3000';
const CASES = [
  ['Chrome', EXTENSION_IDS.chrome.dev, `https://${EXTENSION_IDS.chrome.dev}.chromiumapp.org/`],
  [
    'Firefox',
    EXTENSION_IDS.firefox.dev,
    'https://97ecdf90eebb1bb3f839bc8c4c860aba15c9a3bd.extensions.allizom.org/',
  ],
] as const;

async function depsFor(
  id: string,
  redirect: string,
  outcome: { code: string } | 'refus',
): Promise<SignInDeps> {
  const store = createMemoryStore();
  await saveSettings(store, {
    consentAt: '2026-11-29T09:00:00.000Z',
    consentVersion: CONSENT_VERSION,
  });
  return {
    store,
    serverUrl: SERVER,
    runtimeId: id,
    getRedirectURL: () => redirect,
    launchWebAuthFlow: async ({ url }) => {
      const page = new URL(url);
      expect(`${page.origin}${page.pathname}`).toBe(`${SERVER}/computer/authorize`);
      const params = parseAuthorizeParams(Object.fromEntries(page.searchParams));
      if (!params?.extension) throw new Error('le serveur refuse le lien');
      expect(params.extension.id).toBe(id);
      return returnUrl(params, outcome);
    },
    contains: async () => true,
    exchange: async () =>
      Response.json(
        { espace: 'Atelier', ordinateur: EXTENSION_TOKEN_NAME, compte: 'ada@example.com' },
        { status: 201 },
      ),
    revoke: async () => new Response(null, { status: 204 }),
    random: (length) => crypto.getRandomValues(new Uint8Array(length)),
  };
}

describe('« Se connecter » et la page d’autorisation du serveur', () => {
  it.each(CASES)(
    '%s : le serveur accepte l’adresse, l’extension accepte son retour',
    async (_, id, redirect) => {
      const outcome = await signIn(await depsFor(id, redirect, { code: 'code-signe' }));
      expect(outcome).toMatchObject({ kind: 'connected' });
    },
  );

  it.each(CASES)('%s : « Annuler » sur la page est lu comme un refus', async (_, id, redirect) => {
    expect(await signIn(await depsFor(id, redirect, 'refus'))).toEqual({ kind: 'refused' });
  });
});

// W14, D4 : six textes du site citent le bouton « Se connecter » des options de l'extension mot pour mot, entre
// guillemets. Renommer le bouton oblige à les changer.
describe('les textes du site citent le vrai nom du bouton « Se connecter »', () => {
  const [, english = '', french = ''] =
    /<button[^>]*\bid="sign-in"[^>]*\bdata-en="([^"]+)"[^>]*>\s*([^<]*?)\s*<\/button>/.exec(
      readText('extension/entrypoints/options/index.html'),
    ) ?? [];
  const citing = (messages: typeof en) => ({
    extensionToken: messages.reglages.extensionToken,
    extensionPrompt: messages.settings.extensionPrompt,
    warning: messages.computer.authorize.extension.warning,
    invalidText: messages.computer.authorize.extension.invalidText,
    // plus affichés depuis la refonte des Réglages (#301) ; cités tant que leurs clés restent dans les fichiers
    step3: messages.settings.step3,
    extensionRevokeDescription: messages.settings.extensionRevokeDescription,
  });

  it('lit le nom du bouton dans la page d’options', () => {
    expect([french, english]).toEqual(['Se connecter', 'Sign in']);
  });

  it.each(Object.keys(citing(en)))('%s le cite, en français et en anglais', (key) => {
    expect(citing(fr)[key as keyof ReturnType<typeof citing>]).toContain(`« ${french} »`);
    expect(citing(en)[key as keyof ReturnType<typeof citing>]).toContain(`“${english}”`);
  });
});
