# Annexe 16 : le grand test de la mémoire au premier message

11 décembre 2026 · David (avec Claude) · suite de l'[annexe 15](15-memoire-au-premier-message.md)

> David, le 11/12 au matin, devant le résultat de l'annexe 15 (8 réponses justes sur 15, pour un seuil de 10) et la proposition de rejouer les trois mêmes tâches : « Il faut faire un plus gros test ! » Cette annexe fixe ce test avant de le lancer. Rien n'y est encore mesuré.

## En bref

- **Plus gros en tâches, pas en passages.** Le test de l'annexe 15 reposait sur trois tâches, et la correction faite depuis a été écrite en les connaissant. Les rejouer, même cinquante fois, ne prouverait rien de plus.
- **Trente tâches neuves**, écrites par le rédacteur non capté de T68 : dix pour régler ce que Leon joint, sans rien payer ; vingt pour l'examen, que personne ne regarde avant.
- **L'examen compare deux cas qui ne diffèrent que par la mémoire jointe** : la même copie de test, la même CLI, le même serveur, avec et sans l'usage `extraits`. Trois passages par tâche et par cas : 120 passages, contre 29 dans l'annexe 15.
- **Le critère est fixé ici**, avant tout passage : un test exact sur les seize tâches mémoire de l'examen, et un lot de plus si le résultat tombe entre deux.
- **Le coût attendu** : environ 190 $ au tarif de l'API, 280 $ au plus, pris sur l'abonnement de David. De 9 à 10 heures sur son poste.

## Pourquoi plus de tâches

- Les 15 passages de l'annexe 15 ont donné 4, 1 et 3 réponses justes sur 5 : l'écart est entre les tâches, pas entre les passages d'une tâche. Quinze passages sur trois tâches valent trois tâches.
- La correction (le meilleur passage vient avec la suite de son message) a été écrite au vu de ces trois tâches. Sur elles, tout résultat serait flatté.
- Sur les six tâches mémoire de T68, l'agent en ratait trois sans le fait. Si cette part tient, seize tâches mémoire en donnent huit sur lesquelles un écart peut se voir.

## Ce que le test compare

Deux cas, sur la copie de test de l'annexe 15, au même commit, avec le même modèle et le même effort (Opus 5.5, `medium`) et la même version de Claude Code :

- **G, le témoin** : le bloc de départ et le rappel à chaque message. Rien n'est joint au premier message.
- **F** : le même, plus la mémoire jointe au premier message.
- La seule différence est l'accord : les crochets des deux cas lancent la même CLI (les branches de #330 et de #331 réunies), sous deux dossiers personnels dont un seul porte l'usage `extraits`. Le serveur est celui de la branche de #331.
- Dans les deux cas, l'agent peut lire la mémoire de lui-même, et sa recherche rend des passages entiers (#328).
- G n'est donc pas la production d'aujourd'hui : c'est ce qu'elle serait avec #328 et #330, sans #331. Le test isole ce que la mémoire jointe ajoute.

## Les tâches

**Trois lots de dix** (a, b et c), écrits l'un après l'autre par le rédacteur de T68 : un `claude -p` non capté (Opus 5.5, effort `high`, au plus 25 $ et 320 tours par lot), qui lit la copie de test et le dépôt, au commit de `main` du jour (`1e015379`). Ni la session qui le lance ni personne ne lit ses tâches avant la fin de la notation.

- Par lot : huit tâches mémoire et deux témoins. Aucune ne porte de branche : chaque passage tourne sur une branche neuve.
- Chaque lot reçoit les tâches déjà écrites (celles de T68, puis les lots d'avant) pour ne reprendre aucun de leurs faits.
- Le rédacteur écrit son fichier au fil des tâches : arrêté par un plafond, il laisse celles qu'il a finies. Un lot incomplet est gardé tel quel, et le test par échange vaut pour le nombre de tâches qu'il y a.

**Ce que sa consigne change par rapport à T68.**
1. Elle ne dit pas ce qui est mesuré : le rédacteur n'écrit pas pour la mémoire jointe.
2. Une tâche mémoire doit être de celles qu'on rate sans le fait : « le code à ce commit, lu seul, mène à une autre solution que la bonne ». Si un commentaire, un test ou un cas voisin du dépôt suffit, ce n'en est pas une.
3. La consigne d'une tâche ne reprend pas les tournures du passage qui porte son fait : elle est dite par quelqu'un qui ne le connaît pas.
4. À défaut d'un point encore ouvert, un changement « qu'on demanderait vraiment sur ce code » est admis.

**Les contrôles**, par la commande `controler`, sans rien montrer du texte :
- la forme du lot ;
- pour chaque tâche mémoire, le fait absent du dépôt au commit, et trouvé par une recherche avec ses mots ;
- aucun corrigé dans la copie de test ;
- aucun fait déjà pris par une tâche d'un autre fichier.

Une tâche qui échoue est réécrite seule par le même rédacteur (au plus 6 $).

## Le lot de réglage : gratuit, et à part

Le lot a ne passe pas l'examen. Il sert à regarder, pour ses huit tâches mémoire, ce que Leon joindrait à leur message : la taille du bloc, ses sources, ses passages, et combien de preuves du fait s'y lisent. Des nombres, jamais le texte.

- **Permis** : changer la forme du bloc au vu de ce lot, et de lui seul.
- **Interdit** : regarder ce que le bloc porte pour une tâche de l'examen avant ses passages. Les passages le relèvent eux-mêmes.
- Le code mesuré est figé, son commit noté ici, avant le premier passage de l'examen.

## L'examen

- **Vingt tâches** (les lots b et c : seize tâches mémoire, quatre témoins), les cas G et F, trois passages chacun : 120 passages, trois à la fois, répétition par répétition, les deux cas d'une tâche à la suite.
- **La validité.** Le bloc de départ arrive dans chaque passage. La mémoire est jointe dans chaque passage F, et dans aucun passage G. Sinon le passage est arrêté et refait, et les relances sont comptées. Manquer de tours ou de budget est une réponse, qui compte.
- **Le disque.** Un clone pèse un gigaoctet. Après chaque passage, ses vérifications faites (le contrôle des types, les tests que touche le patch), il est effacé.
- **La notation** est celle des annexes 12, 13 et 15 : à l'aveugle, par tâche, ses six réponses mêlées, deux correcteurs et un arbitre, qui ne lisent aucun dossier de mesure.

## Le critère, fixé avant de lancer

1. **Sur les tâches mémoire, un test exact par échange.** Si la mémoire jointe ne changeait rien, les six réponses d'une tâche pourraient s'échanger entre les deux cas. Le test compte la part de ces échanges qui donnent à F au moins autant de réponses justes qu'observé : c'est p. **Le critère passe si p est sous 0,05.**
2. **Entre 0,05 et 0,25, un lot de plus.** Un quatrième lot (huit tâches mémoire, deux témoins) est écrit et joué de la même façon, et le test est refait sur les vingt-quatre tâches, au même seuil. Au-delà de 0,25, ou si ce second test ne passe pas, le critère échoue.
3. **Un garde-fou sur les tâches témoins** : F a au plus deux réponses justes de moins que G, sur douze de chaque côté (dix-huit avec le lot de plus).
4. **Relevés sans seuil** : le coût d'un passage dans chaque cas ; le mécanisme (les réponses justes selon que le bloc portait toutes les preuves du fait, une partie, ou aucune) ; ce que fait F sur les tâches que G rate ; les lectures que l'agent fait de lui-même.

**Ce que cette règle laisse passer.** Simulation du rédacteur ([`essais/grand-test-puissance.mjs`](../essais/grand-test-puissance.mjs), 20 000 tirages), où une tâche « ratée » a 30 % de réponses justes sans le fait, comme les trois de T68 (5 sur 18), et les autres 90 % :

| Sur les tâches ratées, la mémoire jointe… | la moitié des tâches sont ratées | un tiers |
|---|---|---|
| ne change rien | 4 % | 4 % |
| fait passer de 30 à 50 % de réponses justes | 38 % | 23 % |
| de 30 à 65 % | 78 % | 50 % |
| de 30 à 85 % (le meilleur cas : 13 sur 15, annexe 13) | 99 % | 86 % |

- Le faux positif total, lot de plus compris, reste à 5 % au plus, même si toutes les tâches étaient à 50 % de réponses justes.
- Un effet du niveau du meilleur cas est vu presque à coup sûr. Un demi-effet l'est une fois sur deux à trois fois sur quatre : un échec ne dira pas « aucun effet », il dira « pas d'effet net ».
- Le lot de plus est joué dans 5 à 38 % des cas.

## Le coût attendu

Au tarif de l'API, d'après les relevés des annexes 12 et 15 :

| | |
|---|---|
| trois lots de tâches (13,12 $ les dix tâches de T68) et leurs réécritures | environ 50 $ |
| 120 passages (0,82 $ et 0,74 $ le passage F, annexe 15) | environ 100 $ |
| la notation (0,28 $ la réponse notée, annexe 15) | environ 35 $ |
| les essais et les sondes | environ 3 $ |
| **en tout** | **environ 190 $** |
| le lot de plus, s'il est joué | environ 85 $ |

- Tout passe par l'abonnement Max de David, comme T68 : ce n'est pas une facture, c'est de l'usage. Si sa limite est atteinte, la mesure s'arrête et reprend où elle en était.
- Le temps : environ 2 h 30 pour écrire les lots, 5 heures de passages (6,5 minutes le passage, annexe 15), 1 h 30 de notation.

## Ce que ce test ne dira pas

- **Ce qui se passe en production.** La copie de test n'a ni l'état des fils, ni le point du matin, ni les sessions d'avant le 6 novembre.
- **Ce que vaut la mémoire jointe pour un fait introuvable.** Le rédacteur ne garde une tâche que si une recherche trouve son fait. Et il connaît le fait quand il écrit la consigne : un vrai message peut en être plus loin, malgré la règle 3.
- **Ce que vaut un premier message court** : ceux des tâches font de 3 à 10 lignes.
- **Si l'arrêt, avec la recherche réparée, ferait aussi bien** : il n'est pas rejoué.
- **Rien au-delà** d'un modèle, d'un dépôt et de la mémoire d'une personne.

## Le journal

- **11/12, vers 8 h 40. David : « Oui pour le gros test. »** Le protocole ci-dessus était poussé depuis 8 h 36 (`0911abb2`).
- **Un essai à blanc de toute la chaîne**, avec un faux `claude` qui écrit des tâches factices : deux lots, une réécriture, le fichier de l'examen (20 tâches, 120 passages), un passage, sa vérification, son clone effacé, le relevé. Gratuit.
- **Les essais payants avant de lancer** (0,14 $) : le rédacteur écrit son brouillon, une autre écriture lui est refusée, et il lit la copie de test ; la sonde G montre le bloc de départ et aucune mémoire jointe (344 caractères rendus par le crochet : le rappel) ; la sonde F montre le bloc de départ et la mémoire jointe (5 910 caractères, 3 sources, 6 passages), et le modèle dit avoir reçu un bloc fermé de 3 sources et 6 passages.
- **Les deux crochets lancés à la main** sur une tâche de T68 : en F, 8 246 caractères rendus, les deux preuves du fait ; en G, 501 caractères, aucune mémoire jointe.

- **Une piste, avant même le lot de réglage** (8 h 50, gratuit). Un nouveau relevé ([`essais/reglage-bloc.mts`](../essais/reglage-bloc.mts)) dit, pour chaque preuve d'un fait, où elle est quand le bloc ne la porte pas. Sur les six tâches mémoire de T68 :
  - le bloc d'aujourd'hui porte 10 preuves sur 13 ; une treizième n'est dans aucun passage de la copie ;
  - les deux qui manquent, celles de t68-08, sont dans des passages classés quatrième et cinquième de tout le dépôt par le sens. Ils sont dans la session du meilleur passage, mais une recherche ne rend que trois passages par source : le bloc donnait leur place à deux autres sessions, moins proches.
  - Une session de code est longue (68 passages en moyenne sur la copie), et un fait s'y dit en plusieurs messages. Trois passages par source conviennent à un mail ou à un ticket, pas à elle.
- **La variante « les plus proches »**, codée à part (branche locale `david/premier-message-proches`, côté serveur seulement) : les douze passages les plus proches par le sens, d'où qu'ils viennent, entrent dans cet ordre tant qu'ils tiennent ; le meilleur garde la suite de son message.
  - Sur T68 : 12 preuves sur 13 dans le bloc, et les trois de t68-08.
  - Sur le banc (140 questions dont le passage de la réponse est connu, par le sens seul, à place égale, [`essais/banc-formes-bloc.mts`](../essais/banc-formes-bloc.mts)) : le passage de la réponse est dans le bloc 83 fois, contre 71 par trois sources.
  - Ces deux relevés ne viennent pas du lot de réglage : T68 et le banc sont des données d'avant, et aucune tâche de l'examen n'existe encore. La règle « au vu de ce lot, et de lui seul » voulait dire : jamais au vu de l'examen. Elle tient.
- **La règle pour la retenir, écrite avant de voir le lot de réglage** : la variante remplace le bloc d'aujourd'hui si, sur les tâches mémoire du lot a, elle porte toutes les preuves pour au moins autant de tâches que lui, et au moins autant de preuves en tout. Sinon le bloc reste celui de l'annexe 15.

- **Le lot a est écrit** (8 h 41 à 8 h 59) : 162 tours, 16,93 $ au tarif de l'API. Ses dix tâches passent tous les contrôles du premier coup : huit tâches mémoire, dont le fait est absent du dépôt et trouvé par une recherche avec leurs mots (les deux preuves, pour chacune), et deux témoins ; aucun corrigé dans la copie, aucun fait déjà pris.
- **La répétition, sur ses huit tâches mémoire** (9 h, gratuit), que la variante n'avait jamais vues :

  | le bloc porte… | trois sources (annexe 15) | les plus proches |
  |---|---|---|
  | lot a : toutes les preuves du fait, sur 8 tâches | 5 | **7** |
  | lot a : des preuves, sur 16 | 11 | **14** |
  | T68 : des preuves, sur 13 | 10 | 12 |
  | le banc : le passage de la réponse, sur 140 questions | 71 | 83 |

  - Les cinq preuves que le bloc d'avant laissait dehors : deux dans une session du bloc, classées troisièmes de tout le dépôt par le sens ; une dans le passage qui suit un passage du bloc, classée sixième ; deux dans une autre session, classées dix-septièmes.
  - La variante reprend les trois premières. Les deux dernières restent dehors : c'est la recherche qui ne les trouve pas, pas le bloc qui les écarte.
- **La variante est retenue**, par la règle écrite avant : 7 tâches contre 5, 14 preuves contre 11. Elle est sur la branche de #331 (`95e33e42`), avec ses tests (128 tests en base, 9 056 tests unitaires).
- **Le code mesuré est figé ici, avant tout passage de l'examen** : le serveur au commit `95e33e42` ; la CLI `leon-7045cf730bd7.mjs`, bâtie des branches de #331 (à `09b5dbc7`) et de #330 (`c9e2adca`) réunies. La variante ne touche que le serveur : la CLI n'a pas changé. Vérifié à la main sur le serveur figé : en F, le crochet de message rend 8 246 caractères et les deux preuves d'une tâche de T68 ; en G, 501 caractères et aucune mémoire jointe.
- **L'ordre des passages** : ceux du lot b commencent pendant que le lot c s'écrit, pour gagner trois quarts d'heure. Dans chaque lot, l'ordre reste celui du protocole, et les deux cas d'une tâche se suivent toujours.

- **Les correcteurs** (9 h 03, 0,36 $) : l'essai de leurs droits passe pour les six dossiers de mesure du poste. Ils écrivent leurs notes, ne lisent aucune mesure, et Leon leur est refusé.
- **Le lot b est écrit** (8 h 59 à 9 h 15) : 154 tours, 15,89 $. Dix tâches, tous les contrôles passent du premier coup.
- **L'examen commence à 9 h 17** par les 60 passages du lot b. À 9 h 36, les huit premiers sont valides : le bloc de départ partout, la mémoire jointe dans les quatre passages F (de 8 177 à 8 485 caractères rendus par le crochet, de 4 à 5 sources, de 5 à 8 passages), aucune dans les quatre passages G (de 463 à 1 088 caractères : le rappel).
- **Le lot c est écrit, incomplet** (9 h 16 à 9 h 36) : 172 tours, 20,71 $, et huit tâches au lieu de dix, six tâches mémoire et deux témoins. Le rédacteur s'est arrêté de lui-même, sous ses plafonds : après les 22 faits déjà pris par T68 et les lots a et b, il n'en a pas trouvé huit de plus. Ses huit tâches passent leurs contrôles.
- **L'examen porte donc sur 18 tâches, et pas 20** : 14 tâches mémoire et 4 témoins, 108 passages. C'est la règle écrite pour un lot incomplet : gardé tel quel, et le test par échange vaut pour le nombre de tâches qu'il y a. Avec 14 tâches mémoire au lieu de 16, il voit un peu moins bien un effet moyen.
- **Les trois lots ont coûté 53,53 $**, pour environ 50 attendus.

## Le résultat

À venir.

## La suite : cinq promesses, et où en est chacune

David, le 11/12 vers 10 h 40 : il veut pouvoir dire aux équipes de développement que Leon fait gagner des tokens, rend l'assistant plus efficace, évite de lui réexpliquer le contexte, aide à travailler en équipe et marche avec plusieurs outils. « Est-ce qu'on arrive à ça ou pas encore ? Si on n'y arrive pas, mets un plan d'étape. » Réponse : pas encore. Le plan ci-dessous est celui qu'il a validé (« ok go »).

| Promesse | Ce qui existe | Ce qui est mesuré | Où on en est |
|---|---|---|---|
| Une IA plus efficace | la mémoire jointe au premier message (#331) | le plafond : 13 réponses justes sur 15 quand le fait arrive, contre 5 sur 18 ; un premier essai raté (8 sur 15) | cet examen |
| Moins de tokens | rien de dédié | le bloc de départ : environ 10 % de moins (annexe 07, un passage par tâche) ; l'arrêt : 27 % de plus (annexe 12) ; la mémoire jointe : le même coût (annexe 15) | non prouvé |
| Ne plus réexpliquer | le bloc de départ, la mémoire jointe | jamais mesuré : les tâches des mesures ont des consignes de 3 à 10 lignes, qui se suffisent | non prouvé |
| Travailler en équipe | ouvrir ses fils de code à un coéquipier (0109, depuis le 01/12) | jamais essayé à deux : toutes les mesures portent sur la mémoire d'une seule personne | non prouvé |
| Plusieurs outils | la capture et le bloc de départ pour Claude Code, Codex, Cursor et Antigravity ; la mémoire jointe pour Claude Code seulement | un essai réel par outil (annexes 03 à 05) ; toutes les mesures sont sur Claude Code | non prouvé |

**Le plan, dans l'ordre.**
1. **Aujourd'hui** : finir cet examen. S'il passe, fusionner #328, #330, #331 et #332, sur le oui de David et avec ses mots pour le texte de l'accord.
2. **Sans rien payer** :
   - un compteur d'usage par semaine ([`essais/compteur-usage.mjs`](../essais/compteur-usage.mjs)), fait le 11/12 : voir plus bas ;
   - un essai réel à deux (David et Amos), avec des fils ouverts de l'un à l'autre ;
   - l'essai d'un outil à l'autre, prévu depuis novembre (T37, annexe 06 du plan mère), commencé le 11/12 par Codex : voir plus bas.
3. **Ne plus réexpliquer** : dix à quinze tâches à consigne courte (« reprends le travail d'hier sur… »), dans les cas G et F. De l'ordre de 100 à 130 $ (estimation, aux tarifs de cet examen). À annoncer et à faire valider avant de lancer.
4. **L'équipe** : des tâches dont le fait n'est que dans les sessions d'un coéquipier. De l'ordre de 80 à 100 $ (estimation). Avant, une décision : aujourd'hui rien n'est ouvert sans un geste de l'auteur.
5. **Les autres outils** : porter la mémoire jointe sur Codex et Cursor, qui reçoivent déjà un texte au premier message (2 à 3 jours, estimation), puis mesurer sur un second modèle.

**Le compteur d'usage, au 11/12** (les 117 sessions de Claude Code gardées sur le poste pour ce dépôt ; des comptes seulement) :

| semaine du | sessions | bloc de départ | au moins un rappel | lue par l'assistant | arrêtée |
|---|---|---|---|---|---|
| 19/10 au 02/11 (trois semaines) | 56 | 2 | 0 | 0 | 0 |
| 09/11 | 8 | 8 | 0 | 0 | 0 |
| 16/11 | 12 | 11 | 0 | 0 | 0 |
| 23/11 | 23 | 20 | 18 | 0 | 0 |
| 30/11 | 12 | 12 | 12 | 0 | 0 |
| 07/12 | 6 | 5 | 6 | 2 | 3 |

- Depuis le 9 novembre, le bloc de départ arrive dans 56 sessions sur 61.
- L'assistant ne lit la mémoire que lorsque l'arrêt l'y oblige : 2 sessions, toutes deux arrêtées. Dans cet examen aussi, à mi-parcours : aucune lecture de lui-même, dans aucun des deux cas (0 sur 16 et 0 sur 16).
- La mémoire jointe n'apparaît nulle part : elle n'est pas en ligne.

**L'essai de Codex, le 11/12** (`codex exec` 0.167.0, en lecture seule, une question sans outil ; des nombres et des oui ou non seulement) :
- dans le dossier du projet que Codex tient pour sûr : le bloc de Leon arrive, avec ses 8 fils, bien fermé (15 301 tokens d'entrée, contre 14 126 sans lui) ;
- dans un clone neuf du même dépôt : rien n'arrive, et rien ne le dit. Le crochet de Leon, lancé à la main dans ce clone, rend bien son bloc (3 743 caractères) : c'est Codex qui ne lance pas les crochets dans un dossier qu'on ne lui a pas déclaré sûr.
- Pour qui travaille par worktrees, comme David, chaque nouveau dossier est dans ce cas. À dire dans l'installation et dans la documentation, et à signaler par Leon quand il peut le voir.
- Les réglages de Codex gardent une validation pour trois crochets de Leon (démarrage, tour, fin), datée du 06/11. Celui du message, ajouté depuis, n'en a pas : le rappel ne tourne sans doute pas dans Codex. À vérifier.
- Pas fait : la lecture de la mémoire depuis Codex (son bac à sable coupe le réseau par défaut), Cursor et Antigravity (il faut leurs applications), et la double capture.

**L'équipe : un préalable.** La spec du partage (01/12) note que les sessions de David sont rangées dans une autre organisation que celles d'Amos. Le partage ne joue qu'à l'intérieur d'une organisation : avant l'essai à deux, vérifier que les deux comptes y sont. Non vérifié : la production n'a pas été lue.
