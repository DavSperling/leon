import { describe, expect, it } from 'vitest';
import { nextAfterTools } from '@/components/verre/onboarding/tools-model';
import { tabOf } from '@/components/verre/reglages/settings-tabs';
import { OAUTH_RETURN_PATHS } from '@/lib/connection-form';
import { OLD_PATHS } from '@/lib/old-paths';
import { AUTHORIZE_PATH } from '@/server/oauth/metadata';
import { listFiles, productionSources, readText } from './files';

// Chemin d'URL d'un page.tsx (ou route.ts) : sans « src/app », sans groupe de routes (x), sans « page.tsx ».
const routeOf = (file: string): string =>
  `/${file
    .replace(/^src\/app\//, '')
    .split('/')
    .slice(0, -1)
    .filter((segment) => !/^\(.*\)$/.test(segment))
    .join('/')}`;

// Les pages, et les route handlers hors de l'API (/install, /documentation.md) que des liens visent aussi.
const ROUTES = [
  ...listFiles('src/app/**/page.tsx'),
  ...listFiles('src/app/**/route.ts').filter((file) => !file.startsWith('src/app/api/')),
].map(routeOf);

// Un segment dynamique [x] de la route accepte n'importe quel segment du lien.
function matchesRoute(path: string): boolean {
  const segments = path.split('/');
  return ROUTES.some((route) => {
    const routeSegments = route.split('/');
    return (
      routeSegments.length === segments.length &&
      routeSegments.every((segment, i) => /^\[.+\]$/.test(segment) || segment === segments[i])
    );
  });
}

// Chaînes qui commencent par « / » : '…', "…" et `…` (avec ses ${…}, qui peuvent contenir des guillemets),
// quand elles suivent href=, href:, redirect(, revalidatePath(, router.push( ou go( : les src="/logo.svg" ne sont pas des liens.
const PATH_LITERAL =
  /(?:href\s*[=:]\s*\{?|redirect\(|revalidatePath\(|push\(|go\()\s*(?:'(\/[^'\n]*)'|"(\/[^"\n]*)"|`(\/(?:[^`$]|\$\{[^}]*\})*)`)/g;

// Sans requête ni ancre, ${…} (suite de ${…} comprise) remplacé par [id].
const normalize = (literal: string): string =>
  literal
    .replace(/(?:\$\{[^}]*\})+/g, '[id]')
    .replace(/[?#].*$/, '')
    .replace(/(.)\/$/, '$1');

// Tous les chemins écrits dans les pages, les composants et la session (liens, redirections).
function writtenPaths(): Array<{ file: string; path: string }> {
  return productionSources(
    'src/app/**/*.{ts,tsx}',
    'src/components/**/*.tsx',
    'src/server/auth/*.ts',
  )
    .filter(({ path }) => !path.startsWith('src/app/api/'))
    .flatMap(({ path, text }) =>
      [...text.matchAll(PATH_LITERAL)].map((match) => ({
        file: path,
        path: normalize(match[1] ?? match[2] ?? (match[3] as string)),
      })),
    );
}

describe('liens entre pages', () => {
  it('connaît les routes de l’application', () => {
    expect(ROUTES).toEqual(
      expect.arrayContaining(['/', '/discussions', '/connections', '/settings']),
    );
  });

  // La documentation est publique (groupe `(site)`) : le pied du site et « Vos outils de code » de l'onboarding y
  // mènent (le panneau « Connecter un ordinateur » de Réglages, dessiné d'après la maquette du 02/12, n'a plus le lien).
  it('mène chaque lien vers /documentation à sa page, depuis le pied du site et l’onboarding', () => {
    expect(ROUTES).toContain('/documentation');
    const from = writtenPaths()
      .filter(({ path }) => path === '/documentation')
      .map(({ file }) => file);
    expect(from.toSorted()).toEqual([
      'src/components/site/site-footer.tsx',
      'src/components/verre/onboarding/code-tools-card.tsx',
    ]);
  });

  it('ne garde aucune page retirée : fiches, à vérifier, journal, sources', () => {
    for (const removed of ['/fiches/[id]', '/a-verifier', '/journal', '/sources']) {
      expect(ROUTES).not.toContain(removed);
    }
  });

  // Une ancre ne casse aucun test quand sa section disparaît : #claude-code a survécu ainsi à « Brancher Claude Code ».
  it('mène chaque ancre /settings#… à un onglet de Réglages et à une section qui existe', () => {
    const anchors = new Set(
      productionSources('src/**/*.{ts,tsx}').flatMap(({ text }) =>
        [...text.matchAll(/\/settings#([a-z-]+)/g)].map((match) => match[1] as string),
      ),
    );
    const sections = productionSources(
      'src/components/verre/reglages/*.tsx',
      'src/app/(app)/settings/page.tsx',
    )
      .map(({ text }) => text)
      .join('\n');

    expect(anchors).toContain('assistants');
    for (const anchor of anchors) {
      const tab = tabOf(`#${anchor}`);
      expect(tab, anchor).toBeDefined();
      // un onglet porte son propre nom ; toute autre ancre est l'id d'une section, écrit tel quel ou dans la table des
      // tuiles de l'onglet Assistants (TILE_IDS)
      if (tab !== anchor)
        expect(sections, anchor).toMatch(new RegExp(`id="${anchor}"|: '${anchor}',`));
    }
  });

  it('trouve les liens écrits dans le code', () => {
    expect(writtenPaths().length).toBeGreaterThan(15);
  });

  it('mène chaque lien écrit dans le code à une page', () => {
    const broken = writtenPaths().filter(({ path }) => !matchesRoute(path));
    expect(broken).toEqual([]);
  });

  // La requête (`?supprime=…`) n'entre pas dans les liens ci-dessus : une valeur que la page de connexion ne lit pas
  // renverrait la personne sans le message qui lui dit que sa suppression est faite.
  it('lit sur la page de connexion chaque ?supprime= écrit par les actions de suppression', () => {
    const written = new Set(
      [...readText('src/app/(app)/settings/actions.ts').matchAll(/\?supprime=([a-z]+)/g)].map(
        (match) => match[1],
      ),
    );
    const page = readText('src/app/(auth)/sign-in/page.tsx');

    expect([...written].toSorted()).toEqual(['compte', 'organisation']);
    for (const value of written) expect(page).toContain(`'${value}'`);
  });

  // ONBOARDING_PATH passe par une constante : le balayage des redirect('…') ne le voit pas.
  it('mène ONBOARDING_PATH à une page', () => {
    const path = /ONBOARDING_PATH\s*=\s*'(\/[^']*)'/.exec(
      readText('src/server/auth/session.ts'),
    )?.[1];
    expect(path).toBeDefined();
    expect(matchesRoute(path as string)).toBe(true);
  });

  // La CLI bâtit les adresses de la page d'autorisation et de la page « connecté » sur l'adresse du serveur
  // (`${origin}/…`) : le balayage des pages ci-dessus ne lit pas src/cli.
  it('mène chaque page de Leon que la CLI ouvre à une page', () => {
    const paths = productionSources('src/cli/*.ts').flatMap(({ path, text }) =>
      [...text.matchAll(/\$\{origin\}(\/[a-z/-]+)/g)].map((match) => ({
        file: path,
        path: match[1],
      })),
    );
    expect(paths.map(({ path }) => path).toSorted()).toEqual(
      expect.arrayContaining(['/computer/authorize', '/computer/connected']),
    );
    expect(paths.filter(({ path }) => !matchesRoute(path as string))).toEqual([]);
  });

  // « Se connecter » de l'extension ouvre la page d'autorisation sur l'adresse du serveur (new URL('/…', serverUrl)) : une
  // extension déjà installée garde ce chemin, la page ne peut pas en changer sans une redirection.
  it('mène chaque page de Leon que l’extension ouvre à une page', () => {
    const paths = productionSources('extension/lib/*.ts').flatMap(({ path, text }) =>
      [...text.matchAll(/new URL\('(\/[a-z/-]+)'/g)].map((match) => ({
        file: path,
        path: match[1],
      })),
    );
    expect(paths.map(({ path }) => path)).toEqual(['/computer/authorize']);
    expect(paths.filter(({ path }) => !matchesRoute(path as string))).toEqual([]);
  });

  // L'adresse d'autorisation que les métadonnées OAuth annoncent aux assistants (authorization_endpoint) passe par
  // une constante : le balayage des liens ci-dessus ne la voit pas.
  // Une redirection passe avant la page : une ancienne adresse qui serait aussi une route la cacherait.
  it('renvoie chaque ancienne adresse française vers une page, sans en cacher aucune', () => {
    for (const [source, destination] of OLD_PATHS) {
      expect(matchesRoute(destination.replace(':slug', 'x')), destination).toBe(true);
      expect(matchesRoute(source.replace(':slug', 'x')), source).toBe(false);
    }
    expect(OLD_PATHS.map(([source]) => source)).toEqual(
      expect.arrayContaining([
        '/connexion',
        '/reglages',
        '/ordinateur/autoriser',
        '/oauth/autoriser',
      ]),
    );
  });

  it('mène AUTHORIZE_PATH, l’adresse annoncée aux assistants, à une page', () => {
    expect(matchesRoute(AUTHORIZE_PATH)).toBe(true);
  });

  // Ces adresses passent par une constante ou une fonction : le balayage des href= et redirect(' ci-dessus ne les voit pas.
  it('mène chaque retour OAuth et chaque suite de Vos outils à une page', () => {
    for (const path of [...OAUTH_RETURN_PATHS, nextAfterTools(true), nextAfterTools(false)]) {
      expect(matchesRoute(path), path).toBe(true);
    }
  });
});
