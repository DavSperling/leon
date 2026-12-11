// Le seuil de la livraison au premier message, réglé hors des tâches du test (annexe 15) : sur la base du banc (une
// entreprise fictive, vecteurs voyage-4), la distance cosinus entre chaque question et le passage qui porte sa réponse,
// et son rang par le sens seul. En négatif : les messages des tâches de T68, sans rapport avec cette entreprise.
// N'affiche que des distances, des rangs et des comptes.
//   BANC_DATABASE_URL=postgres://leon_owner:…@127.0.0.1:54329/<base du banc> node --env-file=<réglages> --import tsx <ce fichier>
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
  .flatMap((i): Array<{ id: string; reponse: string | null; question: string; mots: string }> =>
    existsSync(`${DIR}/questions-${i}.json`) ? JSON.parse(readFileSync(`${DIR}/questions-${i}.json`, 'utf8')) : [],
  )
  .filter((q) => typeof q.reponse === 'string' && q.reponse.trim().length >= 3 && norm(textes.get(q.id) ?? '').includes(norm(q.reponse)));
const lit = (v: number[]) => `[${v.join(',')}]`;
const quantiles = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.floor(p * (s.length - 1))].toFixed(3);
  return `min ${q(0)}, 10 % ${q(0.1)}, médiane ${q(0.5)}, 90 % ${q(0.9)}, 95 % ${q(0.95)}, max ${q(1)}`;
};
for (const forme of ['question', 'mots'] as const) {
  const vecteurs = await embedder.embed(questions.map((q) => String(q[forme])), 'requete');
  const dBon: number[] = [];
  const dPremier: number[] = [];
  const rangs: number[] = [];
  for (const [i, q] of questions.entries()) {
    const { rows } = await pool.query(
      `select p.id, (v.embedding <=> $1::halfvec(${EMBEDDING_DIMS}))::float8 as dist
       from passage_vectors v join passages p on p.id = v.passage_id where v.model = $2 order by dist`,
      [lit(vecteurs[i]), embedder.model],
    );
    const rang = rows.findIndex((r) => r.id === q.id);
    if (rang < 0) continue;
    dBon.push(rows[rang].dist);
    dPremier.push(rows[0].dist);
    rangs.push(rang + 1);
  }
  const sous = (t: number) => dBon.filter((d) => d < t).length;
  console.log(
    `${forme} : ${dBon.length} faits ; distance au bon passage : ${quantiles(dBon)} ; sous 0,40 : ${sous(0.4)}, 0,42 : ${sous(0.42)}, 0,45 : ${sous(0.45)}, 0,50 : ${sous(0.5)} ; bon passage au rang 1 : ${rangs.filter((r) => r === 1).length}, ${[3, 4, 5, 6, 7, 9, 12].map((k) => `dans les ${k} : ${rangs.filter((r) => r <= k).length}`).join(', ')} ; distance du plus proche : ${quantiles(dPremier)}`,
  );
}
const plan = JSON.parse(readFileSync(join(homedir(), 'leon-mesure', 't68', 'taches.json'), 'utf8'));
const messages: string[] = plan.taches.map((t: { consigne: string; nature: string }) => `${t.consigne}\n\n${plan.suffixes[t.nature]}`.slice(0, 2000));
const v = await embedder.embed(messages, 'requete');
const premiers: number[] = [];
for (const x of v) {
  const { rows } = await pool.query(`select min(v.embedding <=> $1::halfvec(${EMBEDDING_DIMS}))::float8 as d from passage_vectors v where v.model = $2`, [lit(x), embedder.model]);
  premiers.push(rows[0].d);
}
console.log(`négatifs : les ${messages.length} messages de T68 contre le banc ; distance du plus proche : ${quantiles(premiers)}`);
await pool.end();
process.exit(0);
