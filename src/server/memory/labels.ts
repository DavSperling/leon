// Les libellés vivent dans src/lib (aussi lus par l'interface, qui n'importe rien de src/server).
export * from '@/lib/labels';

import { oneLine } from '@/lib/labels';

// Le nom de l'auteur d'un fil ou d'une ligne ouverts : choisi par la personne, il va au modèle, dans le texte comme
// dans la sortie structurée du MCP ; sur une ligne, borné. Sans rien de visible (vide, contrôle ou format seulement),
// un nom de repli : une ligne ouverte porte toujours un auteur, qui la distingue des miennes.
const AUTEUR_MAX = 80;
const AUTEUR_REPLI = 'un coéquipier';
export const auteurDe = (name: string) => {
  const nom = oneLine(name).slice(0, AUTEUR_MAX).toWellFormed();
  // Décidé sans les \p{Cf}, les contrôles ni les blancs : « \u200b \u200b » n'est pas un nom.
  return oneLine(nom.replace(/\p{Cf}/gu, '')) === '' ? AUTEUR_REPLI : nom;
};
