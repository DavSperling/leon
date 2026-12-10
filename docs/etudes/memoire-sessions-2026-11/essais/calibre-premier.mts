// Sur la copie de test : pour le message de chaque tâche de T68, les passages du projet les plus proches par le sens
// seul (distance cosinus des vecteurs). Où sort le passage du fait, à quelle distance, et ce qu'un bloc de quelques
// passages contiendrait. En négatif : les questions du banc (une entreprise fictive), sans rapport avec ce dépôt.
// N'affiche que des rangs, des distances et des tailles.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { withTenant } from '@/server/db/with-tenant';
import { EMBEDDING_DIMS } from '@/server/embeddings/embedder';
import { getEmbedder } from '@/server/embeddings/registry';
import { env } from '@/server/env';
import { passageConditions, sourceConditions } from '@/server/search/filters-sql';

const HOME = homedir();
const PROJET = 'github.com/davsperling/leon';
const plan = JSON.parse(readFileSync(join(HOME, 'leon-mesure', 't68', 'taches.json'), 'utf8'));
const compte = JSON.parse(readFileSync(join(HOME, 'leon-replique', 'compte.json'), 'utf8'));
const ctx = await resolveTenantContext(compte.userId, compte.tenantId);
if (!ctx) throw new Error('contexte introuvable');
const embedder = getEmbedder(env);
if (!embedder) throw new Error('pas de fournisseur de vecteurs');
const filters = { depot: PROJET };
type Ligne = { id: string; source_id: string; dist: number; text: string };
const proches = (vector: number[], n = 60) =>
  withTenant(ctx, async (tx) => {
    await tx.execute(sql`set local enable_indexscan = off`);
    const literal = `[${vector.join(',')}]`;
    const { rows } = await tx.execute<Ligne>(sql`
      select p.id, p.source_id, (v.embedding <=> ${literal}::halfvec(${sql.raw(String(EMBEDDING_DIMS))}))::float8 as dist, p.text
      from passage_vectors v
      join passages p on p.tenant_id = v.tenant_id and p.id = v.passage_id
      join sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
      where v.tenant_id = ${ctx.tenantId} and v.model = ${embedder.model}
        and ${passageConditions(filters, sql`s.kind`)} and ${sourceConditions(filters)}
      order by dist limit ${sql.raw(String(n))}`);
    return rows;
  });
const a = (x: number) => x.toFixed(3);
const bloc = (lignes: Ligne[], k: number, parSource: number, budget: number) => {
  const vus = new Map<string, number>();
  const pris: Ligne[] = [];
  let reste = budget;
  for (const l of lignes) {
    if (pris.length >= k) break;
    if ((vus.get(l.source_id) ?? 0) >= parSource || l.text.length > reste) continue;
    vus.set(l.source_id, (vus.get(l.source_id) ?? 0) + 1);
    reste -= l.text.length;
    pris.push(l);
  }
  return pris;
};
const messages = plan.taches.map((t: { consigne: string; nature: string }) => `${t.consigne}\n\n${plan.suffixes[t.nature]}`.slice(0, 2000));
const vecteurs = await embedder.embed(messages, 'requete');
console.log(`modèle ${embedder.model} ; ${plan.taches.length} tâches`);
for (const [i, t] of plan.taches.entries()) {
  const lignes = await proches(vecteurs[i]);
  const preuves: string[] = t.memoire === true ? t.preuves.map((p: string) => p.trim().toLowerCase()) : [];
  const aLeFait = (l: Ligne) => preuves.some((p) => l.text.toLowerCase().includes(p));
  const rang = lignes.findIndex(aLeFait);
  const formes = [[3, 2, 4000], [4, 2, 5000], [5, 2, 6000], [6, 2, 7000], [6, 3, 7000], [8, 3, 9000]].map(([k, s, b]) => {
    const pris = bloc(lignes, k, s, b);
    return `${k}p/${s}s/${b}: ${t.memoire === true ? (pris.some(aLeFait) ? 'fait' : 'sans') : '-'} ${pris.reduce((n, l) => n + l.text.length, 0)}c`;
  });
  console.log(
    `${t.id} ${t.memoire === true ? 'M' : 'hors M'} : 1er ${a(lignes[0].dist)}, 3e ${a(lignes[2].dist)}, 5e ${a(lignes[4].dist)}, 10e ${a(lignes[9].dist)} ; sous 0,30 : ${lignes.filter((l) => l.dist < 0.3).length}, 0,35 : ${lignes.filter((l) => l.dist < 0.35).length}, 0,40 : ${lignes.filter((l) => l.dist < 0.4).length}, 0,45 : ${lignes.filter((l) => l.dist < 0.45).length}` +
      (t.memoire === true ? ` ; passage du fait : rang ${rang + 1 || '-'}${rang >= 0 ? `, distance ${a(lignes[rang].dist)}, ${lignes[rang].text.length} car.` : ''}` : '') +
      `\n    blocs : ${formes.join(' | ')}`,
  );
}
const DIR = join(HOME, 'leon-mesure', 'banc-recherche');
const questions: string[] = [1, 2, 3].flatMap((i) => (existsSync(`${DIR}/questions-${i}.json`) ? JSON.parse(readFileSync(`${DIR}/questions-${i}.json`, 'utf8')) : [])).map((q: { question: string }) => q.question).filter(Boolean);
if (questions.length) {
  const v = await embedder.embed(questions, 'requete');
  const premiers: number[] = [];
  for (const x of v) premiers.push((await proches(x, 1))[0].dist);
  premiers.sort((x, y) => x - y);
  const q = (p: number) => a(premiers[Math.floor(p * (premiers.length - 1))]);
  console.log(`négatifs : ${questions.length} questions du banc contre la copie ; distance du plus proche : min ${q(0)}, 5 % ${q(0.05)}, 10 % ${q(0.1)}, médiane ${q(0.5)}, 90 % ${q(0.9)} ; sous 0,35 : ${premiers.filter((d) => d < 0.35).length}, sous 0,40 : ${premiers.filter((d) => d < 0.4).length}, sous 0,45 : ${premiers.filter((d) => d < 0.45).length}, sous 0,50 : ${premiers.filter((d) => d < 0.5).length}`);
}
process.exit(0);
