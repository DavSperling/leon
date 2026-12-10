import { describe, expect, it } from 'vitest';
import { pathExists, productionSources, readText } from './files';

// Le drapeau `partages: true` de withTenant (0109) ouvre à la lecture ce qu'un coéquipier a ouvert à la personne. Il
// ne se pose que pour une lecture faite pour elle, jamais pour un travail de fond, qui rangerait alors chez elle des
// lignes de l'auteur : ce test liste chaque endroit qui le pose, avec son nombre, et en refuse un de plus.

const POSE = /\bpartages\s*:\s*true\b/g;

const poses = (): Record<string, number> =>
  Object.fromEntries(
    productionSources('src/**/*.{ts,tsx}')
      .map(({ path, text }) => [path, text.match(POSE)?.length ?? 0] as const)
      .filter(([, count]) => count > 0)
      .sort(([one], [other]) => one.localeCompare(other)),
  );

describe('le drapeau partages', () => {
  it('seuls les points d’entrée prévus le posent, une fois chacun', () => {
    expect(poses()).toEqual({
      // L'aperçu d'un résultat.
      'src/app/(app)/actions.ts': 1,
      // La recherche de la page d'accueil.
      'src/components/search/run-search.ts': 1,
      // Le bloc de démarrage (readStartContext seulement).
      'src/server/api/context-routes.ts': 1,
      // Le rappel, et la mémoire au premier message (/extraits).
      'src/server/api/reminder-routes.ts': 2,
      // Les routes de lecture de la CLI : un seul point, `answer`.
      'src/server/api/read-routes.ts': 1,
      // La réponse en tête de la page de résultats.
      'src/server/api/session-routes.ts': 1,
      // Les outils de lecture du MCP : search, fetch, threads, thread, versions.
      'src/server/mcp/server.ts': 1,
    });
  });

  it('aucun travail de fond ne le pose (rangement, état, résumé, point du matin, rêve, indexation, relève)', () => {
    const fond = [
      'src/server/sessions/threads.ts',
      'src/server/sessions/thread-links.ts',
      'src/server/sessions/thread-state-worker.ts',
      'src/server/sessions/resume-worker.ts',
      'src/server/briefing/worker.ts',
      'src/server/memory/dream-worker.ts',
      'src/server/search/index-run.ts',
      'src/server/search/embed-missing.ts',
      'src/server/connectors/sync.ts',
    ];
    // Un fichier renommé sortirait de la garde sans bruit.
    expect(fond.filter((path) => !pathExists(path))).toEqual([]);
    expect(fond.filter((path) => readText(path).match(POSE) !== null)).toEqual([]);
  });

  it('les routes de lecture de la CLI posent le drapeau sur un contexte à elles, pas sur celui de la requête', () => {
    // Un `c.set('ctx', ...)` laisserait le drapeau au contexte que la suite de la requête relirait.
    expect(readText('src/server/api/read-routes.ts')).not.toMatch(/\bc\.set\(/);
  });

  it('au MCP, briefing, remember et lessons gardent le contexte de la personne, sans le drapeau', () => {
    const server = readText('src/server/mcp/server.ts');

    for (const outil of ['Briefing', 'Remember', 'Lessons'])
      expect(server).toMatch(new RegExp(`register${outil}Tool\\(server, ctx, client\\)`));
    for (const outil of ['Search', 'Fetch', 'Thread'])
      expect(server).toMatch(new RegExp(`register${outil}Tools?\\(server, lecteur, client`));
  });
});
