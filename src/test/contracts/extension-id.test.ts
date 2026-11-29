import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  acceptedExtensionIds,
  EXTENSION_IDS,
  type ExtensionTarget,
  returnUrl,
} from '@/server/auth/computer-authorize';
import { DEV_PUBLIC_KEY } from '../../../extension/lib/extension-keys';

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

  it('les identifiants des magasins restent vides jusqu’au lot 5', () => {
    expect(EXTENSION_IDS.chrome.store).toBeNull();
    expect(EXTENSION_IDS.firefox.store).toBeNull();
  });
});

describe('les identifiants acceptés (X2)', () => {
  const filled = {
    chrome: { store: 'b'.repeat(32), dev: EXTENSION_IDS.chrome.dev },
    firefox: { store: 'leon-magasin@exemple.test', dev: EXTENSION_IDS.firefox.dev },
  };

  it('hors production : tous ceux qui sont remplis, ceux de développement compris', () => {
    expect(acceptedExtensionIds({ production: false })).toEqual([
      { browser: 'chrome', id: EXTENSION_IDS.chrome.dev },
      { browser: 'firefox', id: EXTENSION_IDS.firefox.dev },
    ]);
    expect(acceptedExtensionIds({ production: false, ids: filled })).toHaveLength(4);
  });

  it('en production : ceux des magasins seulement, donc aucun tant qu’ils sont vides', () => {
    expect(acceptedExtensionIds({ production: true })).toEqual([]);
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
