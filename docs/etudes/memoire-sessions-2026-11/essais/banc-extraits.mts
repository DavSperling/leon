// Banc d'essai de ce que `leon search` montre (annexe 13 de l'étude mémoire des sessions) : pour chaque fait d'un jeu
// de questions, ce que la recherche rend, passage par passage : sa longueur, celle de son extrait, et si le fait s'y
// lit. Les présentations (extraits, passages entiers selon un budget et un ordre) se comparent ensuite hors ligne, par
// banc-analyse.mjs. Il lui faut le code de #328 (`wholePassages`).
//
// Les données restent hors du dépôt, sous ~/leon-mesure/banc-recherche (BANC_DIR) :
// - echantillon.json : 150 passages d'au moins 300 caractères, tirés d'une copie migrée de la base de démonstration
//   (entreprise fictive, vecteurs voyage-4), par
//     select p.id, p.tenant_id, p.source_id, p.turn_id, s.kind, s.owner_user_id, p.text from passages p
//     join sources s on s.id = p.source_id and s.tenant_id = p.tenant_id
//     where length(p.text) >= 300 order by md5(p.id::text || 'banc-2026-12-10') limit 150 ;
// - questions-1.json à questions-3.json : pour chaque passage, un fait recopié tel quel (`reponse`), une question qui
//   n'en reprend pas les mots (`question`) et quatre à six mots-clés (`mots`), écrits par un modèle ; une réponse qui
//   n'est pas une sous-chaîne exacte de son passage est écartée ;
// - tours.json : pour chaque passage, le rang de son tour dans sa source et les caractères qui le précèdent.
//
// Depuis la racine du dépôt, avec les variables locales (le fournisseur de vecteurs y est réglé) et la base du banc :
//   DATABASE_URL=postgres://leon_app:leon_app@127.0.0.1:54329/<base> DATABASE_URL_ADMIN=postgres://leon_owner:leon_owner@127.0.0.1:54329/<base> \
//     node --env-file=.env.local --import tsx docs/etudes/memoire-sessions-2026-11/essais/banc-extraits.mts
// Coût : un vecteur de requête par recherche, moins d'un centime pour les 280.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { stripHighlightMarks } from '@/lib/highlight';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { getEmbedder } from '@/server/embeddings/registry';
import { env } from '@/server/env';
import { renderSearch } from '@/server/mcp/tools/render';
import { searchPassages } from '@/server/search/search';

const DIR = process.env.BANC_DIR ?? join(homedir(), 'leon-mesure', 'banc-recherche');
const limite = Number(process.argv[2] ?? 1e9);
type Passage = { id: string; tenant_id: string; source_id: string; owner_user_id: string; text: string };
const echantillon: Passage[] = JSON.parse(readFileSync(`${DIR}/echantillon.json`, 'utf8'));
const questions: Array<{ id: string; reponse: string | null; question: string; mots: string }> = [1, 2, 3].flatMap((i) =>
  existsSync(`${DIR}/questions-${i}.json`) ? JSON.parse(readFileSync(`${DIR}/questions-${i}.json`, 'utf8')) : [],
);
const parId = new Map(echantillon.map((p) => [p.id, p]));
const embedder = getEmbedder(env);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const has = (texte: string, reponse: string) => norm(texte).includes(norm(reponse));
const BUDGETS = [0, 4000, 6000, 8000, 10000, 12000, 15000, 20000, 1e9];
const ctxs = new Map<string, Awaited<ReturnType<typeof resolveTenantContext>>>();
const out: unknown[] = [];
let ecartees = 0;
for (const q of questions.slice(0, limite)) {
  const p = parId.get(q.id);
  // Une réponse qui n'est pas recopiée du passage ne se compte pas.
  if (!p || typeof q.reponse !== 'string' || q.reponse.trim().length < 3 || !has(p.text, q.reponse)) {
    ecartees += 1;
    continue;
  }
  const cle = `${p.owner_user_id}:${p.tenant_id}`;
  if (!ctxs.has(cle)) ctxs.set(cle, await resolveTenantContext(p.owner_user_id, p.tenant_id));
  const ctx = ctxs.get(cle);
  if (!ctx) {
    ecartees += 1;
    continue;
  }
  for (const forme of ['question', 'mots'] as const) {
    const debut = Date.now();
    const page = await searchPassages(ctx, { query: String(q[forme]), embedder, wholePassages: true });
    const passages = page.hits.flatMap((h, si) =>
      h.passages.map((x, pi) => ({
        id: x.passageId,
        source: h.sourceId,
        si,
        pi,
        n: (x.text ?? '').length,
        e: stripHighlightMarks(x.snippet).length,
        dansTexte: has(x.text ?? '', q.reponse as string),
        dansExtrait: has(stripHighlightMarks(x.snippet), q.reponse as string),
      })),
    );
    out.push({
      id: q.id,
      forme,
      mode: page.mode,
      ms: Date.now() - debut,
      position: norm(p.text).indexOf(norm(q.reponse)),
      longueur: p.text.length,
      bonneSource: p.source_id,
      sources: page.hits.map((h) => h.sourceId),
      passages,
      rendu: Object.fromEntries(BUDGETS.map((b) => [b, renderSearch(page, 1, false, b).length])),
    });
  }
}
writeFileSync(`${DIR}/resultats.json`, JSON.stringify(out));
const hybrides = (out as Array<{ mode: string }>).filter((r) => r.mode === 'hybride').length;
console.log(`questions gardées ${out.length / 2}, écartées ${ecartees} ; recherches ${out.length}, dont hybrides ${hybrides}`);
process.exit(0);
