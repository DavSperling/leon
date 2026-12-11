#!/usr/bin/env node
// Le grand test (annexe 16) : ce que sa règle laisse passer, par simulation, sans rien lancer ni payer.
// La règle : 16 tâches mémoire, 3 passages par cas (G sans la mémoire jointe, F avec). Le test par échange (exact,
// apparié par tâche, unilatéral) passe sous 0,05. Entre 0,05 et 0,25, 8 tâches de plus, et le test est refait sur le
// tout, au même seuil. Une tâche est « ratée » quand l'agent n'y a que 30 % de réponses justes sans le fait, comme sur
// les trois tâches de T68 (5 sur 18) ; les autres en ont 90 %.
//   node grand-test-puissance.mjs
const TIRAGES = 20000;
const PASSAGES = 3;
const [SEUIL, SUITE] = [0.05, 0.25];
let graine = 987654321;
const alea = () => (graine = (graine * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const binomiale = (n, p) => {
  let x = 0;
  for (let i = 0; i < n; i++) if (alea() < p) x++;
  return x;
};
const combinaisons = (n, r) => {
  if (r < 0 || r > n) return 0;
  let v = 1;
  for (let i = 1; i <= r; i++) v = (v * (n - r + i)) / i;
  return v;
};
// Le même calcul que pEchange de mesure-ancrage.mjs, avec le même nombre de passages des deux côtés.
function pEchange(paires) {
  let loi = new Map([[0, 1]]);
  for (const [g, f] of paires) {
    const justes = g + f;
    const suite = new Map();
    for (let x = Math.max(0, justes - PASSAGES); x <= Math.min(PASSAGES, justes); x++) {
      const p = (combinaisons(PASSAGES, x) * combinaisons(PASSAGES, justes - x)) / combinaisons(2 * PASSAGES, justes);
      for (const [s, q] of loi) suite.set(s + x, (suite.get(s + x) ?? 0) + q * p);
    }
    loi = suite;
  }
  const observe = paires.reduce((s, [, f]) => s + f, 0);
  let p = 0;
  for (const [s, q] of loi) if (s >= observe) p += q;
  return p;
}
// `ratees` : la part des tâches que l'agent rate sans le fait ; `sans`, `avec` : leur taux de réponses justes dans
// chaque cas. `partout` : toutes les tâches au même taux (le pire cas pour un faux positif).
function scenario(nom, ratees, sans, avec, partout = false) {
  const taches = (n) =>
    Array.from({ length: n }, (_, i) => {
      const ratee = partout || i < Math.round(n * ratees);
      return [binomiale(PASSAGES, ratee ? sans : 0.9), binomiale(PASSAGES, ratee ? avec : 0.9)];
    });
  let [passe, premier, suite] = [0, 0, 0];
  for (let i = 0; i < TIRAGES; i++) {
    const seize = taches(16);
    const p1 = pEchange(seize);
    if (p1 < SEUIL) {
      passe++;
      premier++;
    } else if (p1 < SUITE) {
      suite++;
      if (pEchange([...seize, ...taches(8)]) < SEUIL) passe++;
    }
  }
  const pc = (n) => `${((100 * n) / TIRAGES).toFixed(0)} %`.padStart(5);
  console.log(`${nom.padEnd(46)} passe ${pc(passe)} · dès 16 tâches ${pc(premier)} · lot de plus joué ${pc(suite)}`);
}
scenario('rien · la moitié des tâches ratées', 1 / 2, 0.3, 0.3);
scenario('rien · un tiers', 1 / 3, 0.3, 0.3);
scenario('rien · toutes les tâches à 50 %', 0, 0.5, 0.5, true);
scenario('rien · toutes les tâches à 70 %', 0, 0.7, 0.7, true);
for (const [nom, part] of [['la moitié des tâches ratées', 1 / 2], ['un tiers', 1 / 3]])
  for (const avec of [0.5, 0.65, 0.85]) scenario(`de 30 à ${100 * avec} % · ${nom}`, part, 0.3, avec);
