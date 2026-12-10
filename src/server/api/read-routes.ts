import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { z } from 'zod';
import {
  ChercherRequestSchema,
  DossierRequestSchema,
  FilRequestSchema,
  LeconsRequestSchema,
  READ_BODY_MAX_BYTES,
  type ReadResponse,
  VersionsRequestSchema,
} from '@/capture/api-contract';
import { maskSecrets } from '@/capture/mask-secrets';
import type { CodeSessionKind } from '@/capture/turn';
import type { TenantContext } from '@/server/auth/tenant-context';
import { getEmbedder } from '@/server/embeddings/registry';
import { env } from '@/server/env';
import {
  LESSON_NOT_FOUND,
  renderDossier,
  renderFil,
  renderLessons,
  renderSearch,
  renderVersions,
  THREAD_NOT_FOUND,
} from '@/server/mcp/tools/render';
import { logHits, mentionThreads } from '@/server/mcp/tools/search-tool';
import { readLessons } from '@/server/memory/lessons';
import type { ReadTool } from '@/server/memory/read-log';
import { searchPassages } from '@/server/search/search';
import { type Journal, readDossier, readThread, readVersions } from '@/server/sessions/thread-read';
import { type ApiEnv, requireApiToken } from './require-api-token';

// Les routes de lecture (T44, T54, T55 ; C9, C11, C12, C13, D27, D30 du plan de la mémoire à disposition), qu'appellent
// `leon threads`, `leon thread`, `leon search`, `leon versions` et `leon lessons`. Chacune : le jeton avant le corps, 4 Kio au plus en
// `.strict()`, un 400 qui ne recopie aucune valeur, l'usage `lecture` de l'outil, puis la lecture commune sous les
// droits du porteur (thread-read.ts), notée au journal, et son rendu gardé, le même que le MCP. `outil` et `session`
// vont au journal (D35) ; sans outil, la lecture vient de la CLI seule.
// - Un usage absent : 403. Un fil introuvable : 200 et un texte fixe, jamais 404, que la CLI lit comme un serveur
//   ancien (C11).
// - /chercher : la recherche existante, bornée au dépôt du projet par le filtre `depot`, qui ne vient que des
//   paramètres (search.ts) : la requête ne peut pas l'élargir. Sans paramètre `type` : les appels d'outils ne viennent
//   que demandés dans la requête, par `type:"tool call"` (décision d'Amos du 18/11). Une page, sans pages. Une session
//   trouvée cite son fil et ses PR, comme au MCP. Les premiers passages se rendent entiers (WHOLE_PASSAGES_CHARS) :
//   la CLI n'a pas d'outil pour lire la suite d'un extrait.
// - /versions : l'historique d'un fil ou d'une leçon, sans aucune restauration (D33 : le site seul restaure).
// - /lecons : les leçons du dépôt et celles sans dépôt, ou une seule par son id ; aucune écriture : les leçons
//   s'écrivent sur le site seulement (D37).

type ReadBody = { session?: string; outil?: CodeSessionKind; usages: string[] };

// La place des passages entiers dans la réponse de `leon search`, mesurée le 10/12/2026.
// - Sur 46 recherches faites avec les mots de tâches réelles (mesure T68) : 86 % des extraits rendus ne montraient que
//   les douze premiers mots de leur passage, et le bon passage, quand il était rendu, était 17 fois sur 21 parmi les 8
//   premiers. 8 passages de 1 200 caractères (chunk.ts) en font 10 000.
// - Sur 280 recherches d'un banc d'essai (entreprise fictive, vrais vecteurs, 140 faits) : le fait se lit dans 19 % des
//   réponses avec les extraits, 80 % à 6 000 caractères, 84 % à 10 000, 85 % à 15 000 et 86 % sans limite. Six passages
//   par source au lieu de trois n'y changent rien à budget égal.
const WHOLE_PASSAGES_CHARS = 10_000;

const limit = bodyLimit({
  maxSize: READ_BODY_MAX_BYTES,
  onError: (c) => c.json({ error: 'Request too large' }, 413),
});

async function answer<T extends ReadBody>(
  c: Context<ApiEnv>,
  schema: z.ZodType<T>,
  tool: ReadTool,
  read: (body: T, journal: Journal, lecteur: TenantContext) => Promise<string>,
) {
  const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
  // Sans les valeurs reçues : une adresse de remote peut porter un jeton.
  if (!parsed.success) return c.json({ error: 'Invalid request' }, 400);
  if (!parsed.data.usages.includes('lecture')) return c.json({ error: 'Reading not allowed' }, 403);
  const { outil, session } = parsed.data;
  // Toutes ces routes lisent pour le porteur du jeton, ce qu'on lui a ouvert compris (0109) : un contexte à elles, pas
  // celui de la requête.
  const lecteur = { ...c.var.ctx, partages: true };
  const texte = await read(
    parsed.data,
    { tool, client: outil ?? 'cli', session: session ?? null },
    lecteur,
  );
  return c.json({ texte } satisfies ReadResponse);
}

export const readRoutes = new Hono<ApiEnv>()
  .post('/dossier', requireApiToken, limit, (c) =>
    answer(c, DossierRequestSchema, 'threads', async (body, journal, lecteur) =>
      renderDossier(await readDossier(lecteur, body, journal)),
    ),
  )
  .post('/fil', requireApiToken, limit, (c) =>
    answer(c, FilRequestSchema, 'thread', async (body, journal, lecteur) => {
      const read = await readThread(lecteur, body, journal);
      return read === null ? THREAD_NOT_FOUND : renderFil(read);
    }),
  )
  .post('/chercher', requireApiToken, limit, (c) =>
    answer(c, ChercherRequestSchema, 'search', async (body, journal, lecteur) => {
      const page = await searchPassages(lecteur, {
        // Masquée de nouveau, avant la recherche et le calcul de son vecteur (D40, C11), comme le rappel (D26).
        query: maskSecrets(body.requete),
        filters: { depot: body.projet },
        page: 1,
        embedder: getEmbedder(env),
        wholePassages: true,
      });
      await logHits(lecteur, page, journal);
      await mentionThreads(lecteur, page);
      return renderSearch(page, 1, false, WHOLE_PASSAGES_CHARS);
    }),
  )
  .post('/versions', requireApiToken, limit, (c) =>
    answer(c, VersionsRequestSchema, 'versions', async (body, journal, lecteur) => {
      const read = await readVersions(lecteur, body, journal);
      return read === null ? THREAD_NOT_FOUND : renderVersions(read);
    }),
  )
  .post('/lecons', requireApiToken, limit, (c) =>
    answer(c, LeconsRequestSchema, 'lessons', async (body, journal, lecteur) => {
      const read = await readLessons(lecteur, body, journal);
      return read === null ? LESSON_NOT_FOUND : renderLessons(read);
    }),
  );
