import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEV_PUBLIC_KEY, STORE_PUBLIC_KEY } from './extension-keys';
import { manifestFor } from './manifest';

const SERVER_URL = 'https://leonmemory.com';
const LOCAL_URL = 'http://localhost:3000';
const LOCALES_DIR = new URL('../public/_locales/', import.meta.url);

const messagesOf = (locale: string): Record<string, { message: string }> =>
  JSON.parse(readFileSync(new URL(`${locale}/messages.json`, LOCALES_DIR), 'utf8'));

// Les clés __MSG_<clé>__ que le manifeste demande aux traductions.
const messageKeys = (manifest: object): string[] =>
  [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((match) => match[1] as string);

const geckoIdOf = (serverUrl: string, store: boolean) =>
  manifestFor({ serverUrl, browser: 'firefox', store }).browser_specific_settings?.gecko?.id;

describe('manifestFor', () => {
  it('Chrome, paquet du magasin : version 1.0.1, nom et description traduits, les deux sites et le serveur, aucune clé', () => {
    const manifest = manifestFor({ serverUrl: SERVER_URL, browser: 'chrome', store: true });
    expect(manifest).toMatchObject({
      version: '1.0.1',
      name: '__MSG_extName__',
      description: '__MSG_extDescription__',
      default_locale: 'en',
      incognito: 'not_allowed',
    });
    expect(manifest.host_permissions).toEqual([
      'https://claude.ai/*',
      'https://chatgpt.com/*',
      'https://leonmemory.com/*',
    ]);
    expect(manifest).not.toHaveProperty('browser_specific_settings');
    expect(manifest).not.toHaveProperty('key');
  });

  it('Firefox, paquet du magasin : l’identifiant de Leon, Firefox 140 au moins, les données montrées à l’installation', () => {
    const manifest = manifestFor({ serverUrl: SERVER_URL, browser: 'firefox', store: true });
    expect(manifest.browser_specific_settings).toEqual({
      gecko: {
        id: 'leon@leonmemory.com',
        strict_min_version: '140.0',
        data_collection_permissions: {
          required: ['personalCommunications', 'websiteContent', 'authenticationInfo'],
        },
      },
    });
    expect(manifest).toMatchObject({
      version: '1.0.1',
      name: '__MSG_extName__',
      description: '__MSG_extDescription__',
      default_locale: 'en',
    });
    expect(manifest).not.toHaveProperty('key');
  });

  it.each(['chrome', 'firefox'])(
    '%s : storage, alarms et identity (« Se connecter »), pour tout serveur',
    (browser) => {
      for (const serverUrl of [SERVER_URL, LOCAL_URL]) {
        for (const store of [true, false]) {
          // Une permission de plus se voit à l'installation et repasse en relecture : elle ne s'ajoute pas par mégarde.
          expect(manifestFor({ serverUrl, browser, store }).permissions).toEqual([
            'storage',
            'alarms',
            'identity',
          ]);
        }
      }
    },
  );

  it.each([SERVER_URL, LOCAL_URL])('un paquet des magasins n’a jamais de clé (%s)', (serverUrl) => {
    for (const browser of ['chrome', 'firefox']) {
      expect(manifestFor({ serverUrl, browser, store: true })).not.toHaveProperty('key');
    }
  });

  it('Chrome hors magasin, pour un autre serveur que leonmemory.com : la clé de développement', () => {
    expect(manifestFor({ serverUrl: LOCAL_URL, browser: 'chrome', store: false }).key).toBe(
      DEV_PUBLIC_KEY,
    );
  });

  it('Chrome hors magasin, pour leonmemory.com : la clé du Store une fois connue, aucune clé d’ici là (aujourd’hui)', () => {
    const manifest = manifestFor({ serverUrl: SERVER_URL, browser: 'chrome', store: false });
    expect(Object.hasOwn(manifest, 'key')).toBe(STORE_PUBLIC_KEY !== null);
    expect(manifest.key ?? null).toBe(STORE_PUBLIC_KEY);
  });

  it('Firefox : le gecko.id des magasins pour leonmemory.com, celui de développement ailleurs, jamais de clé', () => {
    for (const store of [true, false]) {
      expect(geckoIdOf(SERVER_URL, store)).toBe('leon@leonmemory.com');
      expect(geckoIdOf(LOCAL_URL, store)).toBe('leon-dev@leonmemory.com');
      for (const serverUrl of [SERVER_URL, LOCAL_URL]) {
        expect(manifestFor({ serverUrl, browser: 'firefox', store })).not.toHaveProperty('key');
      }
    }
  });

  it('les deux cibles ne diffèrent que par les réglages de Firefox, et la clé de Chrome hors magasin', () => {
    const { browser_specific_settings: _gecko, ...firefox } = manifestFor({
      serverUrl: SERVER_URL,
      browser: 'firefox',
      store: true,
    });
    expect(firefox).toEqual(manifestFor({ serverUrl: SERVER_URL, browser: 'chrome', store: true }));

    const { browser_specific_settings: _localGecko, ...localFirefox } = manifestFor({
      serverUrl: LOCAL_URL,
      browser: 'firefox',
      store: false,
    });
    const { key: _key, ...localChrome } = manifestFor({
      serverUrl: LOCAL_URL,
      browser: 'chrome',
      store: false,
    });
    expect(localFirefox).toEqual(localChrome);
  });

  it('les hôtes suivent le serveur', () => {
    expect(
      manifestFor({ serverUrl: LOCAL_URL, browser: 'firefox', store: false }).host_permissions,
    ).toEqual(['https://claude.ai/*', 'https://chatgpt.com/*', 'http://localhost:3000/*']);
  });
});

describe('les traductions du manifeste', () => {
  it('existent en anglais (default_locale) et en français, avec les mêmes clés', () => {
    expect(readdirSync(LOCALES_DIR).sort()).toEqual(['en', 'fr']);
    expect(Object.keys(messagesOf('fr')).sort()).toEqual(Object.keys(messagesOf('en')).sort());
  });

  it.each(['chrome', 'firefox'])(
    '%s : chaque clé __MSG_ du manifeste a un texte dans chaque langue',
    (browser) => {
      const keys = messageKeys(manifestFor({ serverUrl: SERVER_URL, browser, store: true }));
      expect(keys).toEqual(['extName', 'extDescription']);
      for (const locale of ['en', 'fr']) {
        for (const key of keys)
          expect(messagesOf(locale)[key]?.message, `${locale} ${key}`).toBeTruthy();
      }
    },
  );

  it.each(['en', 'fr'])(
    '%s : la description tient en 132 caractères (limite de Chrome)',
    (locale) => {
      expect([...(messagesOf(locale).extDescription?.message ?? '')].length).toBeLessThanOrEqual(
        132,
      );
    },
  );
});
