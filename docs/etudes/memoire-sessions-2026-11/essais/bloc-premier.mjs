#!/usr/bin/env node
// Ce que la route /extraits rend pour le message de chaque tâche (T68, annexe 15 ; le lot de réglage du grand test,
// annexe 16), sur la copie de test : la durée, la taille du bloc, ses sources et ses passages, et combien de preuves du
// fait s'y lisent. Jamais le texte du bloc.
//   MESURE_LEON_URL=http://localhost:3020 MESURE_LEON_JETON=<fichier du jeton> node bloc-premier.mjs [fichier des tâches]
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const url = process.env.MESURE_LEON_URL;
if (!url || !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error('MESURE_LEON_URL : la copie de test, en local, jamais le serveur du poste');
const jeton = readFileSync(process.env.MESURE_LEON_JETON ?? '', 'utf8').trim();
const plan = JSON.parse(readFileSync(process.argv[2] ?? join(homedir(), 'leon-mesure', 't68', 'taches.json'), 'utf8'));
const compte = (texte, motif) => (texte.match(motif) ?? []).length;
let faits = 0;
let entiers = 0;
let memoire = 0;
for (const t of plan.taches) {
  const message = `${t.consigne}\n\n${plan.suffixes[t.nature]}`.slice(0, 2000);
  const debut = Date.now();
  const reponse = await fetch(new URL('/api/v1/extraits', url), {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ projet: 'github.com/davsperling/leon', branche: null, session: randomUUID(), message, outil: 'claude_code', usages: ['lecture', 'extraits'] }),
  });
  const ms = Date.now() - debut;
  const texte = reponse.ok ? ((await reponse.json()).texte ?? '') : '';
  const bas = texte.toLowerCase();
  const preuves = t.memoire === true ? t.preuves.filter((p) => bas.includes(p.trim().toLowerCase())).length : null;
  if (t.memoire === true) {
    memoire += 1;
    if (preuves > 0) faits += 1;
    if (preuves === t.preuves.length) entiers += 1;
  }
  const longueurs = [...texte.matchAll(/<passage[^>]*>([\s\S]*?)<\/passage>/g)].map((m) => m[1].length);
  console.log(
    `${t.id} ${t.memoire === true ? 'M' : 'hors M'} : ${reponse.status} en ${ms} ms ; bloc de ${texte.length} car., ${compte(texte, /<source[\s>]/g)} sources, ${longueurs.length} passages (${longueurs.join(', ')} car.)${preuves === null ? '' : ` ; preuves ${preuves}/${t.preuves.length}`}`,
  );
}
console.log(`le fait se lit dans le bloc pour ${faits} tâches M sur ${memoire} ; toutes ses preuves, pour ${entiers}`);
