// Annexe 16, « Le lot de plus » : ce que le quatrième lot doit apporter pour que le test par échange passe sur le tout.
// Des nombres seulement : par tâche mémoire, les réponses justes sans (G) et avec (F) la mémoire jointe, sur trois
// passages chacun, tels que l'annexe les donne. Rien n'est lancé, rien n'est payé.
//   node docs/etudes/memoire-sessions-2026-11/essais/grand-test-lot-de-plus.mjs
import assert from 'node:assert/strict';

const NOTEES = { 'b-01': [0, 0], 'b-03': [0, 2], 'b-04': [0, 0], 'b-05': [0, 0], 'b-07': [0, 3], 'b-08': [2, 1], 'b-09': [1, 0], 'b-10': [3, 2], 'c-01': [3, 3], 'c-03': [3, 3], 'c-04': [0, 3], 'c-05': [3, 3], 'c-07': [0, 0], 'c-08': [3, 3] };

const parmi = (n, k) => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};
// Une tâche de j réponses justes sur 6 : si les six s'échangent entre les deux cas, la part des tirages qui en donnent x à F.
const loi = (j) => [0, 1, 2, 3].map((x) => (x <= j && j - x <= 3 ? (parmi(j, x) * parmi(6 - j, 3 - x)) / 20 : 0));
// Le test exact, unilatéral : la part des échanges qui donnent à F au moins autant de réponses justes qu'observé.
function pEchange(paires) {
  let total = [1];
  for (const [g, f] of paires) {
    const suivant = new Array(total.length + 3).fill(0);
    total.forEach((a, i) => loi(g + f).forEach((b, x) => (suivant[i + x] += a * b)));
    total = suivant;
  }
  const observe = paires.reduce((s, [, f]) => s + f, 0);
  return total.slice(observe).reduce((s, a) => s + a, 0);
}

const paires = Object.values(NOTEES);
const p = pEchange(paires);
assert.equal(p.toFixed(4), '0.0882'); // le p du relevé (`grand`), refait ici
console.log(`les ${paires.length} tâches notées : p = ${p.toFixed(4)} ; ${paires.filter(([g, f]) => g + f > 0 && g + f < 6).length} portent une information`);

const SCENARIOS = {
  "des tâches qui ne bougent pas, et rien d'autre": [[0, 0], [3, 3]],
  'une tâche qui bascule (0 → 3)': [[0, 3]],
  'une tâche qui bascule à moitié (0 → 2)': [[0, 2]],
  'une tâche qui gagne une réponse (0 → 1)': [[0, 1]],
  'une tâche qui bascule, et une qui perd une réponse (2 → 1)': [[0, 3], [2, 1]],
  'une tâche qui bascule, et deux qui perdent une réponse': [[0, 3], [2, 1], [2, 1]],
  'deux tâches qui basculent, et deux qui perdent une réponse': [[0, 3], [0, 3], [2, 1], [2, 1]],
  "une tâche qui perd une réponse, et rien d'autre": [[2, 1]],
};
for (const [nom, plus] of Object.entries(SCENARIOS)) {
  const tout = pEchange([...paires, ...plus]);
  console.log(`avec en plus ${nom} : p = ${tout.toFixed(4)} ${tout < 0.05 ? '(passe)' : '(échoue)'}`);
}
