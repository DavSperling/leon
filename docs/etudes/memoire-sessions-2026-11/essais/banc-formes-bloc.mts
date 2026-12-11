// Deux façons de remplir le bloc joint au premier message (annexe 16), comparées sur le banc (une entreprise fictive,
// 140 questions dont le passage de la réponse est connu), par le sens seul et à place égale :
//   - « sources » : les trois sources les plus proches, leurs trois meilleurs passages, servis tour à tour ;
//   - « proches » : les passages les plus proches, d'où qu'ils viennent, dans l'ordre.
// Le passage de la réponse est-il dans le bloc ? N'affiche que des comptes.
//   BANC_DATABASE_URL=postgres://…/<base du banc> node --env-file=<réglages> --import tsx <ce fichier>
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { EMBEDDING_DIMS } from '@/server/embeddings/embedder';
import { getEmbedder } from '@/server/embeddings/registry';
import { env } from '@/server/env';

const DIR = process.env.BANC_DIR ?? join(homedir(), 'leon-mesure', 'banc-recherche');
const pool = new pg.Pool({ connectionString: process.env.BANC_DATABASE_URL });
const embedder = getEmbedder(env);
if (!embedder) throw new Error('pas de fournisseur de vecteurs');
const echantillon: Array<{ id: string; text: string }> = JSON.parse(readFileSync(`${DIR}/echantillon.json`, 'utf8'));
const textes = new Map(echantillon.map((p) => [p.id, p.text]));
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const questions = [1, 2, 3]
  .flatMap((i): Array<{ id: string; reponse: string | null; question: string }> =>
    existsSync(`${DIR}/questions-${i}.json`) ? JSON.parse(readFileSync(`${DIR}/questions-${i}.json`, 'utf8')) : [],
  )
  .filter((q) => typeof q.reponse === 'string' && q.reponse.trim().length >= 3 && norm(textes.get(q.id) ?? '').includes(norm(q.reponse)));
// La place : celle du bloc (8 000 caractères), moins son en-tête, et ce que pèsent les balises d'une source et d'un
// passage (ordres de grandeur relevés sur la copie de test).
const [PLACE, ENTETE, SOURCE, PASSAGE] = [8000, 300, 160, 70];
type Ligne = { id: string; source_id: string; taille: number };
function remplir(ordre: Ligne[]) {
  const pris: Ligne[] = [];
  const sources = new Set<string>();
  let reste = PLACE - ENTETE;
  for (const l of ordre) {
    const cout = l.taille + PASSAGE + (sources.has(l.source_id) ? 0 : SOURCE);
    if (cout > reste) continue;
    reste -= cout;
    sources.add(l.source_id);
    pris.push(l);
  }
  return pris;
}
const formes: Record<string, (lignes: Ligne[]) => Ligne[]> = {
  sources: (lignes) => {
    const trois = [...new Set(lignes.map((l) => l.source_id))].slice(0, 3);
    const parSource = trois.map((s) => lignes.filter((l) => l.source_id === s).slice(0, 3));
    return remplir([0, 1, 2].flatMap((rang) => parSource.map((ps) => ps[rang]).filter(Boolean)));
  },
  proches: (lignes) => remplir(lignes),
};
const vecteurs = await embedder.embed(questions.map((q) => q.question), 'requete');
const bilan = Object.fromEntries(Object.keys(formes).map((f) => [f, { faits: 0, passages: 0, sources: 0, car: 0 }]));
for (const [i, q] of questions.entries()) {
  const { rows } = await pool.query<Ligne & { dist: number }>(
    `select p.id, p.source_id, length(p.text)::int as taille, (v.embedding <=> $1::halfvec(${EMBEDDING_DIMS}))::float8 as dist
     from passage_vectors v join passages p on p.id = v.passage_id where v.model = $2 order by dist limit 300`,
    [`[${vecteurs[i].join(',')}]`, embedder.model],
  );
  const lignes = rows.filter((r) => r.dist < 0.6);
  for (const [nom, forme] of Object.entries(formes)) {
    const pris = forme(lignes);
    const b = bilan[nom];
    if (pris.some((l) => l.id === q.id)) b.faits += 1;
    b.passages += pris.length;
    b.sources += new Set(pris.map((l) => l.source_id)).size;
    b.car += pris.reduce((s, l) => s + l.taille, 0);
  }
}
for (const [nom, b] of Object.entries(bilan))
  console.log(
    `${nom} : le passage de la réponse est dans le bloc pour ${b.faits} questions sur ${questions.length} ; en moyenne ${(b.passages / questions.length).toFixed(1)} passages, ${(b.sources / questions.length).toFixed(1)} sources, ${Math.round(b.car / questions.length)} caractères`,
  );
await pool.end();
process.exit(0);
