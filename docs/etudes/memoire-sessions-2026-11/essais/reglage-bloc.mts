// Le lot de réglage du grand test (annexe 16), sur la copie de test : pour chaque tâche mémoire, ce que la route
// /extraits joint à son message, et, pour chaque preuve du fait, où elle est. Dans le bloc ; sinon dans le même message
// qu'un passage du bloc (à combien de passages), dans la même session (à combien de messages), ou dans une autre
// session ; et son rang par le sens seul, parmi les passages du dépôt. N'affiche que des rangs, des écarts et des comptes.
//   MESURE_LEON_URL=http://localhost:3020 MESURE_LEON_JETON=<fichier du jeton> \
//     node --env-file=<réglages de la copie> --import tsx reglage-bloc.mts <fichier du lot>
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { withTenant } from '@/server/db/with-tenant';
import { EMBEDDING_DIMS } from '@/server/embeddings/embedder';
import { getEmbedder } from '@/server/embeddings/registry';
import { env } from '@/server/env';
import { passageConditions, sourceConditions } from '@/server/search/filters-sql';

const PROJET = 'github.com/davsperling/leon';
const REQUETE_MAX = 300;
const url = process.env.MESURE_LEON_URL;
if (!url || !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error('MESURE_LEON_URL : la copie de test, en local');
const jeton = readFileSync(process.env.MESURE_LEON_JETON ?? '', 'utf8').trim();
if (!process.argv[2]) throw new Error('le fichier du lot');
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const compte = JSON.parse(readFileSync(join(homedir(), 'leon-replique', 'compte.json'), 'utf8'));
const ctx = await resolveTenantContext(compte.userId, compte.tenantId);
if (!ctx) throw new Error('contexte introuvable');
const embedder = getEmbedder(env);
if (!embedder) throw new Error('pas de fournisseur de vecteurs');
const filters = { depot: PROJET };
const duDepot = sql`p.tenant_id = ${ctx.tenantId} and ${passageConditions(filters, sql`s.kind`)} and ${sourceConditions(filters)}`;

type Passage = { id: string; source_id: string; turn_id: string; ord: number };
const requete = <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) =>
  withTenant(ctx, async (tx) => (await tx.execute<T>(q)).rows);
// Les passages du dépôt, du plus proche au plus loin du message, par le sens seul.
const proches = (vector: number[]) =>
  withTenant(ctx, async (tx) => {
    await tx.execute(sql`set local enable_indexscan = off`);
    const { rows } = await tx.execute<Passage>(sql`
      select p.id, p.source_id, p.turn_id, p.ord
      from passage_vectors v
      join passages p on p.tenant_id = v.tenant_id and p.id = v.passage_id
      join sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
      where v.model = ${embedder.model} and ${duDepot}
      order by v.embedding <=> ${`[${vector.join(',')}]`}::halfvec(${sql.raw(String(EMBEDDING_DIMS))}) limit 400`);
    return rows;
  });
// Les passages qui portent une preuve, et les messages qui la portent (une preuve peut être à cheval sur deux passages).
const porteurs = (preuve: string) =>
  requete<Passage>(sql`
    select p.id, p.source_id, p.turn_id, p.ord from passages p join sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
    where ${duDepot} and position(lower(${preuve}) in lower(p.text)) > 0`);
const messagesPorteurs = (preuve: string) =>
  requete<{ id: string }>(sql`
    select t.id from turns t join sources s on s.tenant_id = t.tenant_id and s.id = t.source_id
    where t.tenant_id = ${ctx.tenantId} and ${sourceConditions(filters)} and position(lower(${preuve}) in lower(t.text)) > 0`);
// Le rang d'un message dans sa session, par l'heure.
const rangs = new Map<string, { rang: number; total: number }>();
const vues = new Set<string>();
async function rangsDe(sources: string[]) {
  for (const source of sources.filter((s) => !vues.has(s))) {
    vues.add(source);
    const lignes = await requete<{ id: string; rang: number; total: number }>(sql`
      select id, (row_number() over (order by ts, id))::int as rang, (count(*) over ())::int as total
      from turns where tenant_id = ${ctx.tenantId} and source_id = ${source}`);
    for (const l of lignes) rangs.set(l.id, { rang: l.rang, total: l.total });
  }
}

const memoire = plan.taches.filter((t: { memoire?: boolean }) => t.memoire === true);
const bilan = { taches: 0, entieres: 0, preuves: 0, dansBloc: 0, memeMessage: 0, memeSession: 0, ailleurs: 0, introuvables: 0 };
for (const t of memoire) {
  const message = `${t.consigne}\n\n${plan.suffixes[t.nature]}`;
  const reponse = await fetch(new URL('/api/v1/extraits', url), {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ projet: PROJET, branche: null, session: randomUUID(), message: message.slice(0, 2000), outil: 'claude_code', usages: ['lecture', 'extraits'] }),
  });
  const bloc: string = reponse.ok ? ((await reponse.json()).texte ?? '') : '';
  const idsBloc = [...bloc.matchAll(/<passage[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  const duBloc = idsBloc.length
    ? await requete<Passage>(sql`select id, source_id, turn_id, ord from passages where tenant_id = ${ctx.tenantId} and id in ${sql.raw(`(${idsBloc.map((id) => `'${id.replace(/[^0-9a-f-]/g, '')}'`).join(',')})`)}`)
    : [];
  const [vecteur] = await embedder.embed([message.slice(0, REQUETE_MAX)], 'requete');
  const ordre = await proches(vecteur);
  const rangSens = new Map(ordre.map((p, i) => [p.id, i + 1]));
  const sourcesSens = [...new Set(ordre.map((p) => p.source_id))];
  const sourcesBloc = [...new Set(duBloc.map((p) => p.source_id))];
  const lignes: string[] = [];
  let vuesDansBloc = 0;
  for (const [i, preuve] of t.preuves.entries()) {
    const p = preuve.trim();
    const ici = await porteurs(p);
    const meilleur = Math.min(...ici.map((x) => rangSens.get(x.id) ?? Number.POSITIVE_INFINITY));
    const sens = Number.isFinite(meilleur) ? `rang ${meilleur} par le sens` : 'au-delà du rang 400 par le sens';
    bilan.preuves += 1;
    if (bloc.toLowerCase().includes(p.toLowerCase())) {
      vuesDansBloc += 1;
      bilan.dansBloc += 1;
      lignes.push(`preuve ${i + 1} : dans le bloc (${sens})`);
      continue;
    }
    if (ici.length === 0) {
      const messages = await messagesPorteurs(p);
      bilan.introuvables += 1;
      lignes.push(`preuve ${i + 1} : dans aucun passage (${messages.length ? 'à cheval sur deux passages d\'un message' : 'ni dans aucun message'})`);
      continue;
    }
    const memeMessage = ici.flatMap((x) => duBloc.filter((b) => b.turn_id === x.turn_id).map((b) => x.ord - b.ord));
    if (memeMessage.length) {
      const ecart = memeMessage.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
      bilan.memeMessage += 1;
      lignes.push(`preuve ${i + 1} : hors du bloc, dans le message d'un passage du bloc, ${Math.abs(ecart)} passage(s) ${ecart > 0 ? 'après' : 'avant'} (${sens})`);
      continue;
    }
    const memeSession = ici.filter((x) => sourcesBloc.includes(x.source_id));
    if (memeSession.length) {
      await rangsDe(sourcesBloc);
      const ecarts = memeSession.flatMap((x) =>
        duBloc.filter((b) => b.source_id === x.source_id).map((b) => (rangs.get(x.turn_id)?.rang ?? 0) - (rangs.get(b.turn_id)?.rang ?? 0)),
      );
      const ecart = ecarts.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
      const ou = rangs.get(memeSession[0].turn_id);
      bilan.memeSession += 1;
      lignes.push(`preuve ${i + 1} : hors du bloc, dans une session du bloc, ${Math.abs(ecart)} message(s) ${ecart > 0 ? 'après' : 'avant'} le plus proche (message ${ou?.rang} sur ${ou?.total} ; ${sens})`);
      continue;
    }
    const rangSource = Math.min(...ici.map((x) => sourcesSens.indexOf(x.source_id) + 1).filter((r) => r > 0));
    bilan.ailleurs += 1;
    lignes.push(`preuve ${i + 1} : dans une autre session (${Number.isFinite(rangSource) ? `sa session au rang ${rangSource} par le sens` : 'sa session hors des 400 premiers passages'} ; ${sens})`);
  }
  bilan.taches += 1;
  if (vuesDansBloc === t.preuves.length) bilan.entieres += 1;
  console.log(`${t.id} : bloc de ${bloc.length} car., ${sourcesBloc.length} sources, ${idsBloc.length} passages ; preuves ${vuesDansBloc}/${t.preuves.length}`);
  for (const l of lignes) console.log(`    ${l}`);
}
console.log(
  `\n${bilan.taches} tâches mémoire : le bloc porte toutes les preuves pour ${bilan.entieres} ; ${bilan.preuves} preuves : ${bilan.dansBloc} dans le bloc, ${bilan.memeMessage} dans le message d'un passage du bloc, ${bilan.memeSession} dans une session du bloc, ${bilan.ailleurs} dans une autre session, ${bilan.introuvables} dans aucun passage`,
);
process.exit(0);
