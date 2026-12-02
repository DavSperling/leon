# Point du matin : ce qui s'est passé hier, sinon rien (02/12/2026)

Demande de David : « le but est de voir chaque matin ce qu'il y a eu d'important hier ; s'il n'y a rien eu, rien ».
Avant, le point lisait 14 jours : une conversation commencée le 12/11 et reprise ensuite ressortait son début le 02/12.

## Ce qui change dans Leon

- **La matière** (`src/server/briefing/gather.ts`) : Leon lit 2 jours en arrière, puis `sinceYesterday` ne garde que
  les tours, mentions et changements d'hier ou d'aujourd'hui (heure de Paris). Le début ancien d'une session reprise
  hier n'est plus donné au modèle. Sans rien d'hier, le point est vide sans appel au modèle, et l'Accueil ne le montre pas.
- **La consigne** (`briefing-prompt.ts`) : elle dit que le point couvre hier et aujourd'hui, et qu'une journée de
  routine seule (tri, retouches, notifications) donne « Nothing to report. ».
- **Le tic du matin** (`briefings.ts`) : un point préparé un autre jour n'est jamais « à jour » ; il est refait chaque
  matin (gratuit quand il n'y a rien d'hier).

## Mesure (banc `banc/`, Sonnet 5.5, juges GPT-6.1 Terra et Gemini 4 Hydrogen)

5 cas neufs (`jeux-hier/point/`) : une conversation du 12/11 reprise hier, rien hier, que de la routine hier, une offre
hier au milieu de vieux sujets, la demande d'un collègue hier. 2 passages par cas.

| | Point actuel (main) | Nouveau |
|---|---|---|
| « Rien » quand il ne s'est rien passé d'important | 0 / 4 | **4 / 4** |
| Fautes par point (vieux sujet ressorti, routine) | 1,17 | **0,33** |
| Faits importants d'hier gardés | 100 % | 100 % |
| Préféré à l'aveugle | 0 / 12 | **12 / 12** |

Sur les 20 anciens cas, la consigne retouchée (sans le filtre) fait jeu égal : première puce juste 79 % contre 79 %,
essentiel gardé 90 % contre 87 %, duels 18 contre 17. Détail : `resultats/point-hier2/` et
`resultats/point-hier/comparaison-avant-contre-apres3.md`.

Essais écartés (même série) : « le récent d'abord » dans la consigne, une échelle d'importance en 6 niveaux et « finir
chaque puce par l'action » faisaient moins bien que main (première puce 79 % → 63 %, duels perdus 47 contre 24).

Coût de toute l'étude : environ 4,70 $ (montants débités par OpenRouter).

## Ce qui reste à savoir

- Le lundi, « hier » est dimanche : ce qui s'est passé vendredi n'entre pas dans le point du lundi.
- Le même point sert au démarrage d'une session de code : après deux jours sans activité, elle ne reçoit plus rien.

Relancer : `POINT_HIER=1 SERIE=point-hier2 JEUX=jeux-hier npx tsx docs/etudes/resumes-2026-11/banc/lancer.ts --etapes point --modeles anthropic/claude-sonnet-5.5@NOM --reps 2`.
