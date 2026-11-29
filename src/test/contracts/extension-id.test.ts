import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  acceptedExtensionIds,
  EXTENSION_IDS,
  type ExtensionTarget,
  returnUrl,
} from '@/server/auth/computer-authorize';
import { DEV_PUBLIC_KEY, STORE_PUBLIC_KEY } from '../../../extension/lib/extension-keys';
import { manifestFor } from '../../../extension/lib/manifest';

// Le calcul de Chromium : SHA-256 de la clé publique (DER, ici en base64), 32 premiers chiffres hexadécimaux, 0 à f
// changés en a à p. Aucune page officielle ne le décrit : l'essai du lot 5 le compare à chrome://extensions.
const chromeIdOf = (publicKey: string) =>
  createHash('sha256')
    .update(Buffer.from(publicKey, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/[0-9a-f]/g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)));

// Calculée une fois à la main, le 27/11 : printf '%s' 'leon-dev@leonmemory.com' | shasum -a 1
const FIREFOX_DEV_RETURN =
  'https://97ecdf90eebb1bb3f839bc8c4c860aba15c9a3bd.extensions.allizom.org/';
// Calculée une fois à la main, le 28/11 : printf '%s' 'leon@leonmemory.com' | shasum -a 1
const FIREFOX_STORE_RETURN =
  'https://165e4084843cc3bf5db09b156f399d566a24827e.extensions.allizom.org/';

const STORE_SERVER = 'https://leonmemory.com';
const LOCAL_SERVER = 'http://localhost:3000';

const ETAT = 'AbCdEfGhIjKlMnOpQrStUv';

// Le retour sans sa requête : ce que l'extension compare à browser.identity.getRedirectURL().
const base = (extension: ExtensionTarget) => {
  const url = new URL(returnUrl({ extension, etat: ETAT }, 'refus'));
  return `${url.origin}${url.pathname}`;
};

// Un caractère changé : le dernier, remplacé par un autre du même alphabet.
const oneCharOff = (value: string, other: string) =>
  `${value.slice(0, -1)}${value.endsWith(other) ? 'A' : other}`;

describe('les identifiants de développement (X2, W12)', () => {
  it('Chrome : l’identifiant est celui que donne la clé publique de développement', () => {
    expect(EXTENSION_IDS.chrome.dev).toMatch(/^[a-p]{32}$/);
    expect(chromeIdOf(DEV_PUBLIC_KEY)).toBe(EXTENSION_IDS.chrome.dev);
  });

  it('Chrome : une clé changée d’un caractère donne un autre identifiant', () => {
    expect(chromeIdOf(oneCharOff(DEV_PUBLIC_KEY, 'B'))).not.toBe(EXTENSION_IDS.chrome.dev);
  });

  it('Firefox : le gecko.id de développement, et le retour que Firefox lui réserve', () => {
    expect(EXTENSION_IDS.firefox.dev).toBe('leon-dev@leonmemory.com');
    expect(base({ browser: 'firefox', id: EXTENSION_IDS.firefox.dev })).toBe(FIREFOX_DEV_RETURN);
  });

  it('Firefox : un gecko.id changé d’un caractère donne un autre retour', () => {
    expect(base({ browser: 'firefox', id: oneCharOff(EXTENSION_IDS.firefox.dev, 'n') })).not.toBe(
      FIREFOX_DEV_RETURN,
    );
  });

  it('Chrome : le retour est l’adresse chromiumapp.org de l’identifiant', () => {
    expect(base({ browser: 'chrome', id: EXTENSION_IDS.chrome.dev })).toBe(
      `https://${EXTENSION_IDS.chrome.dev}.chromiumapp.org/`,
    );
  });

  it('returnUrl porte le code ou le refus, et l’etat, sur le retour de l’extension', () => {
    const extension = { browser: 'firefox', id: EXTENSION_IDS.firefox.dev } as const;
    expect(returnUrl({ extension, etat: ETAT }, { code: 'a.b' })).toBe(
      `${FIREFOX_DEV_RETURN}?code=a.b&etat=${ETAT}`,
    );
    expect(returnUrl({ extension, etat: ETAT }, 'refus')).toBe(
      `${FIREFOX_DEV_RETURN}?refus=1&etat=${ETAT}`,
    );
  });
});

describe('les identifiants des magasins (X2, W13)', () => {
  it('Firefox : le gecko.id des magasins, accepté par Mozilla le 27/11, et le retour que Firefox lui réserve', () => {
    expect(EXTENSION_IDS.firefox.store).toBe('leon@leonmemory.com');
    expect(base({ browser: 'firefox', id: 'leon@leonmemory.com' })).toBe(FIREFOX_STORE_RETURN);
  });

  // Vides jusqu'à l'article du Store (geste 9) : on les remplit ensemble, sans toucher aux tests.
  it('Chrome : la clé et l’identifiant du Store sont vides ensemble ou remplis ensemble', () => {
    expect(STORE_PUBLIC_KEY === null).toBe(EXTENSION_IDS.chrome.store === null);
  });

  it('Chrome : remplis, la clé du Store donne son identifiant', () => {
    expect(STORE_PUBLIC_KEY && chromeIdOf(STORE_PUBLIC_KEY)).toBe(EXTENSION_IDS.chrome.store);
  });
});

// L'extension n'importe pas src/server : le manifeste écrit ses propres identifiants, que ce test relie à EXTENSION_IDS.
describe('le manifeste porte les identifiants que le serveur accepte (X2, X8)', () => {
  const manifest = (serverUrl: string, browser: string) =>
    manifestFor({ serverUrl, browser, store: false });
  const geckoIdOf = (serverUrl: string) =>
    manifest(serverUrl, 'firefox').browser_specific_settings?.gecko?.id ?? '';

  it('Firefox : pour leonmemory.com le gecko.id des magasins, ailleurs celui de développement, et leurs retours', () => {
    expect(geckoIdOf(STORE_SERVER)).toBe(EXTENSION_IDS.firefox.store);
    expect(geckoIdOf(LOCAL_SERVER)).toBe(EXTENSION_IDS.firefox.dev);
    expect(base({ browser: 'firefox', id: geckoIdOf(STORE_SERVER) })).toBe(FIREFOX_STORE_RETURN);
    expect(base({ browser: 'firefox', id: geckoIdOf(LOCAL_SERVER) })).toBe(FIREFOX_DEV_RETURN);
  });

  it('Chrome : pour un autre serveur, la clé donne l’identifiant de développement', () => {
    expect(chromeIdOf(manifest(LOCAL_SERVER, 'chrome').key ?? '')).toBe(EXTENSION_IDS.chrome.dev);
  });

  it('Chrome : pour leonmemory.com, la clé du Store, ou aucune tant qu’elle n’est pas connue', () => {
    expect(manifest(STORE_SERVER, 'chrome').key ?? null).toBe(STORE_PUBLIC_KEY);
  });
});

describe('les identifiants acceptés (X2)', () => {
  const filled = {
    chrome: { store: 'b'.repeat(32), dev: EXTENSION_IDS.chrome.dev },
    firefox: { store: 'leon-magasin@exemple.test', dev: EXTENSION_IDS.firefox.dev },
  };

  // Celui du Store Chrome une fois rempli (geste 9), rien d'ici là.
  const chromeStore = EXTENSION_IDS.chrome.store
    ? [{ browser: 'chrome', id: EXTENSION_IDS.chrome.store }]
    : [];
  const firefoxStore = { browser: 'firefox', id: 'leon@leonmemory.com' };

  it('hors production : tous ceux qui sont remplis, ceux de développement compris', () => {
    expect(acceptedExtensionIds({ production: false })).toEqual([
      ...chromeStore,
      { browser: 'chrome', id: EXTENSION_IDS.chrome.dev },
      firefoxStore,
      { browser: 'firefox', id: EXTENSION_IDS.firefox.dev },
    ]);
    expect(acceptedExtensionIds({ production: false, ids: filled })).toHaveLength(4);
  });

  it('en production : ceux des magasins seulement, aujourd’hui le gecko.id de Firefox', () => {
    expect(acceptedExtensionIds({ production: true })).toEqual([...chromeStore, firefoxStore]);
    expect(
      acceptedExtensionIds({
        production: true,
        ids: {
          chrome: { ...filled.chrome, store: null },
          firefox: { ...filled.firefox, store: null },
        },
      }),
    ).toEqual([]);
    expect(acceptedExtensionIds({ production: true, ids: filled })).toEqual([
      { browser: 'chrome', id: filled.chrome.store },
      { browser: 'firefox', id: filled.firefox.store },
    ]);
    expect(
      acceptedExtensionIds({
        production: true,
        ids: { ...filled, firefox: { ...filled.firefox, store: null } },
      }),
    ).toEqual([{ browser: 'chrome', id: filled.chrome.store }]);
  });
});
