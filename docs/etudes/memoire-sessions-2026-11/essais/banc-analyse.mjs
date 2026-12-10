// Analyse du banc d'essai de `leon search` (annexe 13) : pour chaque présentation, le fait se lit-il dans ce que la
// recherche rend, et pour combien de caractères ? Lit resultats.json, écrit par banc-extraits.mts.
//   node docs/etudes/memoire-sessions-2026-11/essais/banc-analyse.mjs
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const DIR = process.env.BANC_DIR ?? join(homedir(), 'leon-mesure', 'banc-recherche');
const R = JSON.parse(readFileSync(`${DIR}/resultats.json`, 'utf8'));
const T = JSON.parse(readFileSync(`${DIR}/tours.json`, 'utf8')); // passage → [rang du tour, caractères avant le tour, début dans le tour]
const pct = (n, d) => `${((100 * n) / d).toFixed(0)} %`;
const moy = (l) => Math.round(l.reduce((s, x) => s + x, 0) / l.length);

// Les passages rendus entiers : dans l'ordre donné, tant que leur texte tient (gourmand : un trop long est sauté).
function entiers(r, budget, ordre = 'profondeur', gourmand = true) {
  const idx = r.passages.map((_, i) => i);
  if (ordre === 'largeur') idx.sort((a, b) => r.passages[a].pi - r.passages[b].pi || r.passages[a].si - r.passages[b].si);
  const set = new Set();
  let reste = budget;
  for (const i of idx) {
    const n = r.passages[i].n;
    if (n > reste) { if (gourmand) continue; break; }
    reste -= n;
    set.add(i);
  }
  return set;
}
const visible = (r, set) => r.passages.some((p, i) => (set.has(i) ? p.dansTexte : p.dansExtrait));
const texte = (r, set) => r.passages.reduce((s, p, i) => s + (set.has(i) ? p.n : p.e), 0);

for (const forme of ['question', 'mots', 'les deux']) {
  const L = R.filter((r) => forme === 'les deux' || r.forme === forme);
  console.log(`\n== ${forme} : ${L.length} recherches`);
  const dansPage = L.filter((r) => r.passages.some((p) => p.dansTexte)).length;
  const source = L.filter((r) => r.sources.includes(r.bonneSource)).length;
  console.log(`plafonds : bon passage rendu ${pct(dansPage, L.length)} (${dansPage}), bonne source rendue ${pct(source, L.length)} (${source})`);
  const ligne = (nom, f) => {
    const v = L.filter((r) => visible(r, f(r))).length;
    console.log(`${nom.padEnd(34)} réponse visible ${pct(v, L.length).padStart(5)} (${v}) ; texte rendu ${moy(L.map((r) => texte(r, f(r))))} car.`);
  };
  ligne('extraits seuls (aujourd\'hui)', () => new Set());
  for (const b of [4000, 6000, 8000, 10000, 12000, 15000, 20000]) ligne(`entiers, ${b}, dans l'ordre`, (r) => entiers(r, b));
  ligne('entiers, 10000, sans sauter', (r) => entiers(r, 10000, 'profondeur', false));
  for (const b of [6000, 10000, 15000]) ligne(`entiers, ${b}, en largeur`, (r) => entiers(r, b, 'largeur'));
  ligne('tout entier', (r) => entiers(r, 1e9));
  console.log(`taille totale rendue (balisage compris) : extraits ${moy(L.map((r) => r.rendu[0]))}, budget 6000 ${moy(L.map((r) => r.rendu[6000]))}, 10000 ${moy(L.map((r) => r.rendu[10000]))}, 15000 ${moy(L.map((r) => r.rendu[15000]))}, tout ${moy(L.map((r) => r.rendu[1e9]))}`);
}

// Où est le bon passage quand il est rendu, et que vaudrait une commande de lecture quand il ne l'est pas ?
const rangs = [], extraits = [];
let manques = 0, voisin = 0, debutSource = 0, sansSource = 0;
for (const r of R) {
  const i = r.passages.findIndex((p) => p.dansTexte);
  if (i !== -1) { rangs.push(i); continue; }
  if (!r.sources.includes(r.bonneSource)) { sansSource += 1; continue; }
  manques += 1;
  const but = T[r.id];
  // Lire autour d'un passage rendu de la bonne source : deux tours avant, deux après (l'outil fetch du MCP).
  if (r.passages.some((p) => p.source === r.bonneSource && Math.abs(T[p.id][0] - but[0]) <= 2)) voisin += 1;
  // Lire la source depuis son début : 20 000 caractères.
  if (but[1] + but[2] + r.position < 20000) debutSource += 1;
}
const quantile = (l, q) => [...l].sort((a, b) => a - b)[Math.floor(q * (l.length - 1))];
console.log(`\n== le rang du bon passage quand il est rendu (${rangs.length} fois) : médiane ${quantile(rangs, 0.5)}, trois quarts ${quantile(rangs, 0.75)}, neuf dixièmes ${quantile(rangs, 0.9)}, maximum ${quantile(rangs, 1)}`);
console.log(`parmi les 3 premiers ${rangs.filter((x) => x < 3).length}, les 5 premiers ${rangs.filter((x) => x < 5).length}, les 8 premiers ${rangs.filter((x) => x < 8).length}, les 12 premiers ${rangs.filter((x) => x < 12).length}`);
console.log(`== bonne source rendue, mais pas le bon passage : ${manques} fois ; lire autour d'un passage rendu le montrerait ${voisin} fois ; lire la source depuis son début ${debutSource} fois`);
console.log(`== bonne source absente : ${sansSource} fois sur ${R.length}`);
for (const r of R) for (const p of r.passages) extraits.push([p.e, p.n]);
console.log(`== ${extraits.length} passages rendus : extrait médian ${quantile(extraits.map((x) => x[0]), 0.5)} car., passage médian ${quantile(extraits.map((x) => x[1]), 0.5)} car. ; extraits sous 150 car. ${pct(extraits.filter((x) => x[0] < 150).length, extraits.length)} ; passages sous 150 car. ${pct(extraits.filter((x) => x[1] < 150).length, extraits.length)}`);
console.log(`== durée d'une recherche : médiane ${quantile(R.map((r) => r.ms), 0.5)} ms, neuf dixièmes ${quantile(R.map((r) => r.ms), 0.9)} ms`);
