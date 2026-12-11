// Annexe 16, « L'essai de l'en-tête » : le relevé, en nombres. Par tâche, les réponses justes de G et de F à leur
// première notation, puis celles de F et de H notées ensemble pour l'essai ; ce que le bloc portait dans chaque cas ;
// si les réponses F gardent leur verdict d'une notation à l'autre ; les coûts. Rien n'est lancé, rien n'est payé, et
// aucun texte de tâche, de réponse ou de mémoire n'est montré.
//   MESURE_DIR=~/leon-mesure-grand node docs/etudes/memoire-sessions-2026-11/essais/essai-entete.mjs
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.MESURE_DIR ?? join(homedir(), 'leon-mesure-grand');
const json = (...chemin) => JSON.parse(readFileSync(join(BASE, ...chemin), 'utf8'));
const essai = json('essai-h', 'taches.json');
const notes = json('essai-h', 'notes.json');
// La première notation : celle de l'examen (lots b et c) ou du lot de plus (d), selon la tâche.
const premieres = ['grand', 'grand2'].filter((m) => existsSync(join(BASE, m, 'notes.json'))).map((m) => json(m, 'notes.json'));
const verdicts = (n, id) => Object.fromEntries(Object.entries(n.correspondance[id] ?? {}).map(([e, nom]) => [nom, n.retenues[id]?.[e]?.verdict]));
const justes = (v, cas) => Object.entries(v).filter(([nom, verdict]) => nom.startsWith(`${cas}-`) && verdict === 'juste').length;
const passage = (id, nom) => (existsSync(join(BASE, 'sorties', id, `${nom}.json`)) ? json('sorties', id, `${nom}.json`) : null);

const total = { memes: 0, compares: 0, cout: 0, passages: 0, tours: 0 };
const groupes = { examen: { G: 0, F1: 0, F: 0, H: 0, n: 0 }, neuves: { G: 0, F1: 0, F: 0, H: 0, n: 0 }, temoins: { G: 0, F1: 0, F: 0, H: 0, n: 0 } };
console.log("tâche | G et F à leur première notation | F et H notées ensemble | bloc de F, bloc de H (car., preuves) | même contenu");
for (const t of essai.taches) {
  const avant = verdicts(premieres.find((n) => n.correspondance[t.id]) ?? { correspondance: {}, retenues: {} }, t.id);
  const ici = verdicts(notes, t.id);
  for (const nom of Object.keys(ici).filter((n) => n.startsWith('F-'))) {
    if (avant[nom] === undefined || ici[nom] === undefined) continue;
    total.compares += 1;
    if (avant[nom] === ici[nom]) total.memes += 1;
  }
  const blocs = {};
  for (const cas of ['F', 'H']) {
    const ms = [1, 2, 3].map((n) => passage(t.id, `${cas}-${n}`)).filter(Boolean);
    blocs[cas] = { octets: ms.map((m) => m.memoire_jointe?.octets ?? 0), preuves: ms.map((m) => m.memoire_jointe?.preuves) };
    if (cas === 'H')
      for (const m of ms) {
        total.cout += m.resultat?.total_cost_usd ?? 0;
        total.tours += m.resultat?.num_turns ?? 0;
        total.passages += 1;
      }
  }
  // À contenu égal, le crochet de H rend 635 caractères de plus que celui de F : l'en-tête, et rien d'autre.
  const memeContenu = blocs.H.octets.length > 0 && blocs.H.octets.every((o) => blocs.F.octets.includes(o - 635));
  const ligne = { G: justes(avant, 'G'), F1: justes(avant, 'F'), F: justes(ici, 'F'), H: justes(ici, 'H') };
  const groupe = groupes[t.memoire !== true ? 'temoins' : t.id.startsWith('d-') ? 'neuves' : 'examen'];
  for (const k of ['G', 'F1', 'F', 'H']) groupe[k] += ligne[k];
  groupe.n += 1;
  const preuves = (cas) => (t.memoire === true ? `, preuves ${blocs[cas].preuves.join(' ')} sur ${t.preuves.length}` : '');
  console.log(
    `${t.id} ${t.memoire === true ? 'M' : 'N'} | G ${ligne.G}/3, F ${ligne.F1}/3 | F ${ligne.F}/3, H ${ligne.H}/3 | F ${blocs.F.octets.join(' ')}${preuves('F')} ; H ${blocs.H.octets.join(' ')}${preuves('H')} | ${memeContenu ? 'oui' : 'NON'}`,
  );
}
console.log('');
for (const [nom, g] of Object.entries(groupes))
  console.log(
    `${nom} (${g.n} tâches, ${g.n * 3} réponses par cas) : G ${g.G}, F ${g.F1} à la première notation ; F ${g.F}, H ${g.H} notées ensemble`,
  );
console.log(`les réponses F gardent leur verdict d'une notation à l'autre : ${total.memes}/${total.compares}`);
const couts = existsSync(join(BASE, 'essai-h', 'notes', 'couts.jsonl'))
  ? readFileSync(join(BASE, 'essai-h', 'notes', 'couts.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).cout ?? 0)
  : [];
const notation = couts.reduce((s, c) => s + c, 0);
console.log(
  `passages H : ${total.passages}, ${total.cout.toFixed(2)} $ (${(total.cout / (total.passages || 1)).toFixed(2)} $ chacun, ${(total.tours / (total.passages || 1)).toFixed(1)} tours) ; notation ${notation.toFixed(2)} $ (${couts.length} appels) ; en tout ${(total.cout + notation).toFixed(2)} $ au tarif API`,
);
