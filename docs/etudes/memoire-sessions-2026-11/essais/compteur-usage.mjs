#!/usr/bin/env node
// Le compteur d'usage (annexe 16, « La suite ») : semaine par semaine, sur les sessions de Claude Code gardées sur le
// poste pour ce dépôt, combien ont reçu la mémoire de Leon, et combien de fois l'assistant est allé la lire de lui-même.
// Il ne lit que la forme des transcriptions : le type de chaque entrée, la présence d'une balise de Leon dans la sortie
// d'un crochet, le nom d'une commande. Il n'affiche que des comptes, jamais un texte.
//   node compteur-usage.mjs [--projet leon] [--semaines 8]
// Une session = un fichier de transcription. Sa semaine est celle de sa première entrée datée (lundi, heure locale).
// Les passages des mesures n'y sont pas : ils ne gardent aucune transcription.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const option = (nom, defaut) => (argv.includes(`--${nom}`) ? argv[argv.indexOf(`--${nom}`) + 1] : defaut);
const PROJET = new RegExp(option('projet', 'leon'), 'i');
const SEMAINES = Number(option('semaines', 8));
const BASE = join(homedir(), '.claude', 'projects');

// Une lecture de la mémoire par l'assistant : la commande de Leon lancée par le terminal, ou un outil de son serveur MCP.
// La commande doit ouvrir un des morceaux de la première ligne (`cd … && leon thread`) : un script qui cite « leon
// search » dans un texte, comme ceux des mesures, n'est pas une lecture.
const COMMANDE = /^\s*(?:pnpm\s+(?:run\s+)?)?(?:\S*\/)?leon\s+(threads?|search|lessons|versions)\b/;
const estLecture = (commande) => String(commande).split('\n')[0].split(/&&|;/).some((morceau) => COMMANDE.test(morceau));
const OUTIL_MCP = /^mcp__.*leon.*__(search|fetch|threads?|lessons|versions)$/i;
const ARRET = 'Leon : cette modification attend.';

const lundi = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function lireSession(fichier) {
  const s = { debut: null, messages: 0, bloc: false, rappels: 0, jointe: false, lectures: 0, arrets: 0 };
  for (const ligne of readFileSync(fichier, 'utf8').split('\n')) {
    if (!ligne) continue;
    let e;
    try {
      e = JSON.parse(ligne);
    } catch {
      continue;
    }
    if (!s.debut && typeof e.timestamp === 'string') s.debut = e.timestamp;
    // Ce que rend un crochet de Leon, tel que Claude Code le garde : jamais une mention dans la conversation.
    if (e.type === 'attachment' && e.attachment?.type === 'hook_success') {
      const sortie = JSON.stringify(e.attachment);
      if (e.attachment.hookEvent === 'SessionStart' && sortie.includes('<contexte-leon>')) s.bloc = true;
      if (e.attachment.hookEvent === 'UserPromptSubmit') {
        if (sortie.includes('<rappel-leon>')) s.rappels += 1;
        if (sortie.includes('<memoire-leon>')) s.jointe = true;
      }
      continue;
    }
    const contenu = Array.isArray(e.message?.content) ? e.message.content : [];
    if (e.type === 'user' && !e.isMeta && !e.toolUseResult && (typeof e.message?.content === 'string' || contenu.some((c) => c.type === 'text')))
      s.messages += 1;
    if (e.type === 'assistant')
      for (const c of contenu) {
        if (c.type !== 'tool_use') continue;
        if (c.name === 'Bash' && estLecture(c.input?.command ?? '')) s.lectures += 1;
        else if (OUTIL_MCP.test(String(c.name ?? ''))) s.lectures += 1;
      }
    if (e.type === 'user' && e.toolUseResult && ligne.includes(ARRET)) s.arrets += 1;
  }
  return s;
}

const semaines = new Map();
let sessions = 0;
for (const dossier of existsSync(BASE) ? readdirSync(BASE).filter((d) => PROJET.test(d)) : []) {
  for (const f of readdirSync(join(BASE, dossier)).filter((x) => x.endsWith('.jsonl'))) {
    const s = lireSession(join(BASE, dossier, f));
    if (!s.debut || s.messages === 0) continue;
    sessions += 1;
    const cle = lundi(s.debut);
    const t = semaines.get(cle) ?? { sessions: 0, bloc: 0, rappel: 0, rappels: 0, jointe: 0, lu: 0, lectures: 0, arret: 0 };
    t.sessions += 1;
    if (s.bloc) t.bloc += 1;
    if (s.rappels > 0) t.rappel += 1;
    t.rappels += s.rappels;
    if (s.jointe) t.jointe += 1;
    if (s.lectures > 0) t.lu += 1;
    t.lectures += s.lectures;
    if (s.arrets > 0) t.arret += 1;
    semaines.set(cle, t);
  }
}
const cles = [...semaines.keys()].sort().slice(-SEMAINES);
console.log(`Claude Code, dossiers « ${option('projet', 'leon')} » : ${sessions} sessions gardées sur le poste`);
console.log('semaine du | sessions | bloc de départ | au moins un rappel (rappels) | mémoire jointe | lue par l\'assistant (lectures) | arrêtée');
const total = { sessions: 0, bloc: 0, rappel: 0, rappels: 0, jointe: 0, lu: 0, lectures: 0, arret: 0 };
for (const cle of cles) {
  const t = semaines.get(cle);
  for (const k of Object.keys(total)) total[k] += t[k];
  console.log(`${cle} | ${t.sessions} | ${t.bloc} | ${t.rappel} (${t.rappels}) | ${t.jointe} | ${t.lu} (${t.lectures}) | ${t.arret}`);
}
console.log(`en tout   | ${total.sessions} | ${total.bloc} | ${total.rappel} (${total.rappels}) | ${total.jointe} | ${total.lu} (${total.lectures}) | ${total.arret}`);
