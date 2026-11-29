import type { UserManifest } from 'wxt';
import { DEV_PUBLIC_KEY, STORE_PUBLIC_KEY } from './extension-keys';
import { hostPermissionsFor } from './permissions';

// La même pour les deux cibles. Chez Mozilla, un numéro ne sert qu'une fois : on monte d'un cran à chaque envoi.
const VERSION = '1.0.1';

// Le serveur des magasins : une construction pour lui prend les identifiants des magasins, toute autre ceux de
// développement, que le serveur n'accepte qu'en développement et en test (X2).
const STORE_SERVER_URL = 'https://leonmemory.com';

// Les gecko.id de Leon (X2). Celui des magasins, accepté par Mozilla le 27/11, ne change plus. L'extension n'importe pas
// src/server : src/test/contracts/extension-id.test.ts les relie à EXTENSION_IDS.firefox.
const GECKO_IDS = { store: 'leon@leonmemory.com', dev: 'leon-dev@leonmemory.com' };

// Le manifeste d'une cible de WXT (-b chrome ou -b firefox), pour un serveur Leon donné. `store` : un paquet envoyé à
// un magasin, jamais avec `key` (O2).
export function manifestFor({
  serverUrl,
  browser,
  store,
}: {
  serverUrl: string;
  browser: string;
  store: boolean;
}): UserManifest {
  const forStoreServer = serverUrl === STORE_SERVER_URL;
  const manifest: UserManifest = {
    // Textes dans public/_locales/<langue>/messages.json ; l'anglais sert à défaut (default_locale).
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    version: VERSION,
    // identity : launchWebAuthFlow, la fenêtre de « Se connecter ».
    permissions: ['storage', 'alarms', 'identity'],
    host_permissions: hostPermissionsFor(serverUrl),
    incognito: 'not_allowed',
  };
  if (browser !== 'firefox') {
    // La clé fixe l'identifiant d'une extension non empaquetée, donc son retour chromiumapp.org (X3).
    // shortcut: tant que la clé du Store n'est pas connue, une construction pour leonmemory.com n'a pas de clé et
    // « Se connecter » y échoue (le jeton collé reste) ; remplir STORE_PUBLIC_KEY et EXTENSION_IDS.chrome.store dès
    // que l'article du Store existe (geste 9).
    const key = store ? null : forStoreServer ? STORE_PUBLIC_KEY : DEV_PUBLIC_KEY;
    return key === null ? manifest : { ...manifest, key };
  }
  return {
    ...manifest,
    browser_specific_settings: {
      gecko: {
        id: forStoreServer ? GECKO_IDS.store : GECKO_IDS.dev,
        // L'écran des données de Firefox existe depuis la 140 (le monde MAIN depuis la 128).
        strict_min_version: '140.0',
        // Firefox les montre à l'installation : c'est un texte d'accord, validé par Amos. authenticationInfo : le
        // jeton Leon de la personne part vers le serveur à chaque appel (lib/api.ts).
        data_collection_permissions: {
          required: ['personalCommunications', 'websiteContent', 'authenticationInfo'],
        },
      },
    },
  };
}
