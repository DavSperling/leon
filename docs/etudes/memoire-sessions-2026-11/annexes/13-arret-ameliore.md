# Annexe 13 : l'arrêt amélioré (recherches, banc d'essai, conception)

10 décembre 2026 · David (avec Claude) · suite de l'[annexe 12](12-lecture-obligee.md)

> Après la mesure T68 (annexe 12), David a demandé d'améliorer l'arrêt. Puis, avant toute fusion : « fais des recherches, des tests complets, retravaille le sujet ». Cette annexe en rend compte. Les recherches entières sont dans l'[annexe 14](14-recherche-faire-lire.md). Rien de payant n'a tourné pour elles, hors les vecteurs des requêtes du banc : moins d'un centime. Le soir même, sur l'accord de David, le test du fait donné d'avance a tourné (23,34 $) : voir « L'intérêt d'abord ».

## En bref

- **Le test du meilleur cas passe (10/12 au soir).** David avait répondu, à la question de fusionner #328 : pas encore, « il faut voir si ça a un réel intérêt ». Quand l'extrait de la mémoire qui montre le fait est joint à la consigne, l'agent répond juste 13 fois sur 15, contre 5 sur 18 sans lui, et pour 23 % moins cher. L'intérêt existe donc quand le fait arrive. Rien n'est fusionné : voir « L'intérêt d'abord ».
- **La cause tient sur un second jeu.** Sur un banc de 280 recherches (une entreprise fictive, de vrais vecteurs), le fait cherché se lit dans 19 % des réponses avec les extraits d'aujourd'hui, et dans 84 % avec les passages entiers de #328.
- **Les recherches vont dans le sens de la mesure T68.** Un contexte donné d'office à un agent de code rapporte peu (de 0 à 5 points) et coûte (environ 20 %), sauf s'il est précis, vérifié et absent du code. Et un agent ne lit pas une mémoire de lui-même : il faut la lui livrer.
- **L'arrêt reste à retravailler sur trois points** : ne lire qu'une fois, pouvoir lire la suite d'un passage, et ne pas forcer la lecture quand rien de proche ne ressort.
- **Ce qui reste à mesurer** : si la recherche amène le fait sur la mémoire réelle (#328 en ligne, puis `chercher`), et si l'arrêt est le bon moyen de le faire lire (un nouveau passage payant).

## Le banc d'essai

**Pourquoi.** Le relevé de l'annexe 12 porte sur 46 recherches et 6 faits. Il fallait un jeu plus grand, qui se lance sans rien mettre en ligne.

**Le jeu.**
- La base de démonstration : une entreprise fictive, 328 sources (GitHub, Outlook, Linear, ChatGPT, Notion, Claude Code, Granola, Sentry), 1 983 passages et leurs vecteurs voyage-4. Le banc tourne sur une copie, migrée au schéma du jour.
- 150 passages d'au moins 300 caractères, tirés au sort. Pour chacun, un modèle (Haiku) écrit un fait recopié tel quel, une question qui n'en reprend pas les mots, et quatre à six mots-clés.
- 140 faits sont gardés : une réponse qui n'est pas une sous-chaîne exacte de son passage est écartée.
- Chaque fait est cherché deux fois, par sa question puis par ses mots-clés : 280 recherches, sous les droits de l'auteur de la source.
- Les scripts : [`essais/banc-extraits.mts`](../essais/banc-extraits.mts) lance les recherches, [`essais/banc-analyse.mjs`](../essais/banc-analyse.mjs) compare les présentations. Les données restent hors du dépôt.

**Le résultat.**

| ce que la recherche rend | le fait se lit | texte rendu, en moyenne |
|---|---|---|
| les extraits (aujourd'hui) | 19 % (52 sur 280) | 3 000 caractères |
| passages entiers, dans 4 000 caractères | 76 % | 6 000 |
| dans 6 000 | 80 % | 7 500 |
| dans 8 000 | 83 % | 8 800 |
| **dans 10 000 (#328)** | **84 % (234)** | **9 800** |
| dans 15 000 | 85 % | 11 700 |
| sans limite | 86 % (241) | 13 500 |

- Le plafond est de 86 % : le bon passage n'est rendu que 241 fois sur 280. La bonne source l'est 262 fois.
- Avec le balisage, une réponse passe de 7 400 à 14 200 caractères en moyenne, soit de 1 900 à 3 600 tokens environ.
- Quand le bon passage est rendu, il est parmi les 3 premiers 7 fois sur 10, et parmi les 8 premiers 9 fois sur 10.
- Une recherche dure 320 ms (médiane), avec ou sans le texte entier.

**Les variantes essayées.**
- **L'ordre.** Dépenser le budget dans l'ordre du rendu (source après source) fait un peu mieux que de prendre d'abord le meilleur passage de chaque source : 84 % contre 83 % à 10 000 caractères, 80 % contre 77 % à 6 000.
- **Sauter un passage trop long** pour ce qui reste, plutôt que s'arrêter : 84 % contre 83 %.
- **Six passages par source** au lieu de trois : le plafond monte à 89 %, mais à 10 000 caractères le fait ne se lit pas plus souvent (83 %). Les passages en plus prennent la place des autres sources.
- **Des mots-clés ou une question.** Les mots-clés retrouvent mieux le bon passage : 91 % contre 81 %. Rien ne pousse à demander une phrase plutôt que « quelques mots ».

**Ce que vaudrait une commande pour lire la suite.**
- Dans 24 recherches sur 280, la bonne source est rendue sans le bon passage.
- Lire deux tours avant et deux après un passage rendu, comme le fait l'outil `fetch` du MCP, montrerait le fait 16 fois. Lire la source depuis son début le montrerait 22 fois.
- Sur la mémoire réelle de David, ce cas pèse bien plus : 13 recherches sur 46 (annexe 12).

**Les limites.**
- Les questions sont écrites à partir des passages. Le bon passage ressort donc plus souvent (86 %) que sur la mémoire réelle (21 fois sur 46). Le banc mesure la présentation, pas la recherche.
- L'entreprise fictive a des sources courtes. Les sessions de code réelles sont longues.
- Le banc dit si le fait se lit, pas si l'agent s'en sert.

## Ce que disent les recherches

Le détail et les sources sont dans l'annexe 14. Sept sources décisives ont été relues une à une sur leur page d'origine.

**Les crochets de Claude Code** (documentation lue le 10/12).

| moyen de livrer un texte au modèle | quand il arrive | tours en plus |
|---|---|---|
| refuser la première modification : l'arrêt d'aujourd'hui | avant la modification | le refus, plus une ou deux lectures |
| laisser passer la modification et joindre un texte (`additionalContext`) | avec son résultat, donc après elle | aucun, à vérifier |
| joindre un texte au message de l'utilisateur (`UserPromptSubmit`) | avant tout appel d'outil | aucun |

- Un texte joint est plafonné à 10 000 caractères, sans réglage. Au-delà, le modèle ne reçoit qu'un aperçu de 2 000 caractères et un chemin de fichier.
- La documentation conseille d'écrire ce texte comme des faits, pas comme des ordres : un texte qui ressemble à une commande peut éveiller les défenses du modèle contre l'injection.
- Elle ne donne aucun coût en tours : ceux du tableau se mesurent.

**La présentation des passages.**
- PostgreSQL le documente : sans mot de la requête dans le texte, l'extrait se réduit aux premiers mots. C'est le défaut de l'annexe 12.
- L'usage établi est le couple « chercher, puis lire » : la recherche rend des identifiants, une seconde commande rend le texte. Le MCP de Leon l'a (`fetch`), sa ligne de commande non.
- Plus de passages n'est pas mieux : un seul passage hors sujet fait déjà baisser les résultats (Chroma, 2025 ; Jin et al., 2025).

**Les mesures publiées.**
- **Fichiers de consignes (AGENTS.md).** Pas de gain de réussite en général, et plus de 20 % de coût en plus (ETH Zurich, 2026). Deux études plus petites ne trouvent pas d'effet sur la justesse.
- **Mémoire de sessions.** Injecter une expérience vérifiée rapporte de 1,1 à 4,5 points pour 4 solveurs sur 5. Mais 11 couples sur 12 d'un solveur et d'un système de mémoire ne font pas mieux que sans mémoire (VibeMemBench, 2026). Une mémoire sans rapport fait échouer des tâches que l'agent réussissait (MemDev-Bench, 2026).
- **Un agent ne lit pas de lui-même.** Aucune lecture volontaire en 114 tours dans un texte préliminaire de 2026 ; 3 passages sur 30 dans la mesure T68.
- Aucune étude ne fixe un surcoût acceptable.

**Les produits.**
- Aucun ne verrouille une lecture avant la modification. L'arrêt de Leon est plus strict que tout ce qui est documenté.
- GitHub Copilot garde des faits courts, chacun avec ses emplacements dans le code, vérifiés contre la branche au moment de servir. GitHub annonce 90 % de PR fusionnées avec mémoire contre 83 % sans : c'est le chiffre de l'éditeur.
- Amp a le couple le plus proche de celui de Leon : chercher un fil par mots ou par fichier touché, puis le lire, un second modèle n'en gardant que ce qui sert à la consigne.

## Ce que ça change pour l'arrêt

1. **Garder une livraison par l'outil.** Sans elle, l'agent ne lit pas. C'est le seul point où la mesure T68 et les recherches donnent raison à l'arrêt.
2. **Montrer des passages entiers, peu nombreux, les meilleurs d'abord.** C'est #328.
3. **Lire une fois, pas deux.** L'arrêt fait lancer `thread`, puis `search` : 26 passages sur 30 ont fait les deux. Une seule commande retire un tour. Le texte du message est une décision de David (le V3 est du 09/12).
4. **Donner de quoi lire la suite d'un passage** : une commande du poste sur le modèle de l'outil `fetch` du MCP. Elle touche le contrat des routes, la liste des commandes permises à l'installation, le texte de l'accord, le message d'arrêt et la documentation.
5. **Ne pas forcer quand rien de proche ne ressort.** Aujourd'hui la recherche rend dix sources dès qu'un passage passe le seuil des vecteurs. Un texte hors sujet coûte et peut nuire. Reste à concevoir : un seuil plus strict pour une lecture forcée, ou un reclassement.
6. **Écrire le message comme un constat**, sur le conseil de la documentation des crochets.
7. **Une autre voie existe : joindre la mémoire au premier message de l'utilisateur**, sans arrêt ni tour en plus. Elle revient sur D25 (seules des clés sont poussées) et sur le texte de l'accord. C'est une décision de David, et elle ne se compare à l'arrêt que par une mesure.

## Les tests

**Faits.**
- **Sur #328** : les 9 036 tests sans base, le contrôle des types, le lint ; les tests en base de la recherche, du MCP, de la discussion, de la réponse et des contrats ; la CI entière, base comprise.
- **La suite entière en base, sur le poste** : 2 872 tests bons, 11 en échec. Tous les onze échouent sur `permission denied to set parameter "deadlock_timeout"`. C'est un droit que le Postgres local n'a pas : `docker/postgres/init.sql` ne le donne qu'à une base neuve. Les mêmes tests échouent de même sur `main`, et passent dans la CI.
- **Le banc de 280 recherches**, plus haut.

**À faire une fois #328 en ligne.**
- **Gratuit.** Relancer `chercher` (annexe 12) sur la mémoire réelle. Attendu : le fait montré de 17 à 21 fois sur 46, au lieu de 12. S'il n'est pas montré plus souvent qu'aujourd'hui, #328 se retire.
- **Payant, avec l'accord de David.** Les six tâches M de T68, avec et sans l'arrêt, trois fois chacune : 36 passages, puis leur notation. De l'ordre de 40 $ au tarif de l'API. Le relevé devra dire aussi, passage par passage, si le fait a été lu : c'est à ajouter au script.

## L'intérêt d'abord

David, le 10/12, à la question de fusionner #328 : « Pas encore. […] Il faut voir si ça a un réel intérêt. » La question à trancher avant tout le reste : **un agent répond-il plus juste quand il a le fait sous les yeux ?** Tant qu'on ne le sait pas, ni #328 ni l'arrêt ne valent d'être poussés plus loin.

**Les 60 passages déjà payés ne le disent pas** (relevé du 10/12 ; des nombres seulement).
- On ne sait d'aucun passage si le fait a été lu : ce que l'agent a cherché, et ce qui lui est revenu, n'est pas gardé.
- La lecture forcée ne laisse pas de trace dans le travail rendu. Les réponses et les patchs de D reprennent de 37 à 40 % des mots propres au fait, contre 38 à 43 % pour C. Les réponses justes n'en reprennent pas plus que les fausses : 38 % contre 41 %. La mesure est grossière : elle compte des mots, pas le sens.
- En C, 3 passages M ont lu d'eux-mêmes : 1 est juste. Les 15 autres : 11. C'est trop peu pour conclure.
- Sur les 15 réponses fausses des tâches M, 4 ont un patch cassé. Les 11 autres ont un patch sain, que les correcteurs jugent à côté de la bonne réponse : c'est là que le fait a pu manquer, sans que rien le prouve.

**Le test proposé : le fait donné d'avance** (payant ; accordé par David le 10/12 : « Go »).
- **L'idée : le meilleur cas.** L'extrait de la mémoire qui montre le fait est joint à la consigne. La recherche et l'arrêt sortent de l'équation. Si l'agent ne répond pas plus juste même ainsi, rien de ce qu'on construirait autour ne peut l'aider.
- **Les tâches** : les trois que l'agent rate sans le fait, t68-01, 05 et 08. Elles ont 5 réponses justes sur 18 passages, C et D confondus. Les trois autres ont 9 réponses justes sur 9 en C : elles ne peuvent rien montrer.
- **Le cas E** : les réglages de C, plus l'extrait. Cinq passages par tâche, soit 15. Le commit, le modèle et l'effort sont ceux de T68.
- **Faisable sans rien mettre en ligne.** Pour chacune des six tâches M, la recherche par les mots du rédacteur rend aujourd'hui de 1 à 3 extraits qui montrent le fait (de 205 à 678 caractères).
- **La notation** : celle du 10/12, à l'aveugle. Les réponses E sont mêlées aux réponses C déjà notées de la même tâche, qui servent de témoin : leur verdict ne doit pas changer.
- **Le critère, fixé avant de lancer : au moins 11 réponses justes sur 15.** Si le taux restait celui d'aujourd'hui (28 %), ce seuil serait passé moins d'une fois sur 1 000. À 50 %, 6 fois sur 100. À 85 %, 94 fois sur 100.
- **S'il échoue, on arrête.** `passage` sort de l'installation, comme le voulait la règle fixée avant T68, et #328 ne se justifie plus par l'arrêt.
- **S'il passe, l'intérêt existe quand le fait arrive.** Restent à prouver, dans l'ordre : que la recherche le montre sur la mémoire réelle (#328 en ligne, puis `chercher`, gratuit), et que l'arrêt le fait lire sans trop coûter (le passage payant décrit plus haut).
- **Le coût** : de l'ordre de 20 $ au tarif de l'API. Soit 15 passages (de 0,66 à 1,24 $ pièce le 09/12 sur ces tâches : 13,70 $), et six correcteurs, plus un arbitre s'ils divergent (0,75 $ par appel le 10/12).
- **Ses limites.** Trois tâches seulement, choisies après coup parce qu'elles échouent : d'où le seuil haut. Un fait joint à la consigne est mieux placé qu'il ne le sera jamais par une recherche. Les passages C ne sont pas refaits le même jour.

**Le protocole, précisé avant de lancer** (10/12, après le « Go » de David ; écrit avant tout résultat). Le script est `essais/mesure-ancrage.mjs` : le cas E, et les commandes `donner`, `lancer`, `verifier`, `aveugle`, `dossier`, `noter`.
- **Le bloc joint à la consigne.** Les passages de référence d'une tâche sont ceux où la recherche avec les mots du rédacteur montre une preuve du fait. Leur extrait peut tenir en douze mots : pour t68-08, trois extraits font 205 caractères en tout. S'y ajoutent donc les extraits des mêmes passages que rend une recherche avec chaque preuve (un extrait se centre sur les mots cherchés, deux morceaux de 30 mots au plus). Aucun autre passage n'entre. Le bloc est rendu tel que la recherche le rend, sous une ligne qui dit d'où il vient, entre la tâche et la fin de la consigne.
- **Un juge, avant de payer.** Un bloc qui ne dirait pas le fait ferait échouer le test à tort. Un `claude -p` non capté, lancé comme un correcteur, lit la consigne, la bonne réponse et le bloc, et dit si le bloc suffit. Les passages ne se lancent que si les trois blocs sont jugés « juste », avec une note d'au moins 3 sur 4. Sinon, rien n'est lancé et David décide.
- **Les passages E.** Les réglages de C, tels quels (le script le vérifie). Un passage est refait, comme en T68, si le bloc de départ n'est pas arrivé ou si une lecture a échoué côté Leon. Manquer de tours ou de budget est une réponse, qui compte.
- **La notation.** Huit réponses par tâche, dans un ordre tiré au hasard : les trois C de T68 et les cinq E. Deux correcteurs et un arbitre, comme le 10/12. Leur dossier ne porte pas le bloc, et ils ne lisent ni cette mesure ni celle de T68.
- **Le critère ne change pas** : au moins 11 réponses E justes sur 15.
- **Le témoin.** Les verdicts des neuf réponses C sont comparés à ceux du 10/12. Si le nombre de réponses C justes bouge de 2 ou plus, le résultat est dit fragile.
- **Relevé avant de lancer** : les fichiers des neuf réponses C sont ceux notés le 10/12 (27 fichiers sur 27), et Claude Code est à la même version que le 09/12 (2.1.322).

**La préparation, relevée avant les passages** (10/12, vers 18 h ; des nombres seulement).

| Tâche | Passages de référence | Extraits joints | Preuves montrées | Caractères joints | Le juge |
|---|---|---|---|---|---|
| t68-01 | 1 | 3 | 2 sur 2 | 1 582 | juste, 4 sur 4 |
| t68-05 | 1 | 3 | 2 sur 2 | 1 397 | juste, 3 sur 4 |
| t68-08 | 3 | 6 | 3 sur 3 | 1 725 | juste, 3 sur 4 |

- **La condition est remplie** : les trois blocs sont jugés « juste », avec au moins 3 sur 4. Le juge a coûté 0,54 $ au tarif de l'API.
- **À blanc** : 15 passages en file, et chaque consigne porte son bloc (de 2 072 à 2 575 caractères, bloc compris).
- **La mémoire, le jour des passages** : pour les trois tâches, le fait est absent du dépôt, la recherche le trouve, et aucun corrigé n'y est entré.
- **Les correcteurs, essayés avant** (0,17 $) : leurs notes s'écrivent, toute autre écriture est refusée, Leon aussi, et ni cette mesure ni celle de T68 ne se lisent.

**Amendé pendant les passages** (10/12, vers 19 h ; avant toute notation).
- **Trois des 15 passages ont démarré sans le bloc de Leon** (t68-01 E-2 et E-3, t68-05 E-3). Refaits une fois, comme le veut la règle : de nouveau sans bloc, tous les trois. Ces six passages sont gardés à part, et ne sont pas notés.
- **La cause est dans le démarrage, pas dans la tâche.** La commande de Leon rend la main sans bloc au bout de 3 secondes. Sondée 107 fois hors des passages, elle répond en 0,8 seconde ; deux fois, elle a dépassé les 3 secondes, les deux fois à l'instant où trois contrôles de types démarraient sur le poste (deux démarrages de cette charge sur quatre). La cause n'est pas établie. C'est un défaut du produit, à reprendre à part : une session peut démarrer sans son bloc, sans que rien le dise.
- **Le script arrête désormais un départ sans bloc** dès que le flux le montre, avant que l'agent ait rien fait, et relance le passage dans le même clone (cinq départs au plus). Les douze passages valides ne sont pas touchés.
- **Refaits une seconde fois**, les trois passages ont démarré avec leur bloc, du premier coup. Les 15 passages sont valides.

**Le résultat : le test passe** (10/12, vers 20 h 30). Nombre de réponses justes :

| Tâche | Sans le fait, le 09/12 (C et D) | Le témoin C, renoté | E : le fait donné |
|---|---|---|---|
| t68-01 | 1 sur 6 | 1 sur 3 | 4 sur 5 |
| t68-05 | 2 sur 6 | 1 sur 3 | 5 sur 5 |
| t68-08 | 2 sur 6 | 1 sur 3 | 4 sur 5 |
| En tout | 5 sur 18 | 3 sur 9 | **13 sur 15** |

- **Le critère est passé** : 13 réponses E justes sur 15, pour un seuil de 11. Sans le fait, le même agent en avait 5 sur 18 (test exact de Fisher, unilatéral : p = 0,0009 ; contre le seul témoin, 3 sur 9 : p = 0,013).
- **Le témoin n'a pas bougé** : les neuf réponses C gardent leur verdict du 10/12 (3 justes alors, 3 ici). Les deux correcteurs s'accordent sur les 24 verdicts ; aucun arbitrage.
- **Les notes** : 3,0, 3,9 et 3,5 sur 4 en E, contre 2,0, 2,3 et 2,3 pour le témoin.
- **Les deux réponses E fausses ont un patch qui échoue au contrôle des types.** Aucune des 13 justes n'est dans ce cas.
- **Donner le fait ne coûte pas plus : il coûte moins.** Un passage E coûte 0,70 $ en moyenne, contre 0,91 $ pour un passage C des mêmes tâches (−23 %) : 17 % de tokens en moins, et 6,0 minutes au lieu de 7,1.
- **L'extrait fait lire la suite.** Dans 10 passages E sur 15, l'agent est allé lire la mémoire de lui-même, contre 3 sur 9 en C : jamais sur t68-01, toujours sur les deux autres. Avec cette lecture : 9 réponses justes sur 10 ; sans elle : 4 sur 5.
- **Le coût réel : 23,34 $** au tarif de l'API, pour 20 annoncés. Soit 10,53 $ pour les 15 passages valides, 4,47 $ pour les six départs sans bloc, 7,63 $ pour la notation (dont 1,26 $ pour un correcteur qui a fini sans écrire ses notes, relancé), 0,54 $ pour le juge et 0,17 $ pour l'essai des correcteurs.

**Ce que ça dit, et ce que ça ne dit pas.**
- **Ça dit** : sur ces trois tâches, l'agent se trompe faute de connaître le fait, et il s'en sert quand il l'a. De 28 % à 87 % de réponses justes.
- **Ça ne dit pas que la recherche amène le fait.** Sur la mémoire réelle, 12 recherches sur 46 le montrent aujourd'hui (annexe 12). C'est le maillon à réparer : #328, puis `chercher`.
- **Ça ne dit pas que l'arrêt est le bon moyen.** En T68, l'arrêt a coûté 18 % de plus sans rien rapporter. Ici, le fait donné d'office coûte 23 % de moins et rapporte. Notre lecture : l'autre voie (joindre au premier message ce que la mémoire a de plus proche, point 7) en sort renforcée, et ce test en est le meilleur cas.
- **Les limites dites avant restent.** Trois tâches, choisies parce qu'elles échouent : sur les trois autres tâches M, l'agent réussit déjà sans le fait (9 sur 9 en C), et le fait n'y ajouterait rien. Un fait joint à la consigne est mieux placé qu'il ne le sera par une recherche. Les passages C ne sont pas du même jour (même version de Claude Code, et le témoin renoté n'a pas bougé).

**La suite, dans l'ordre fixé avant le test.**
1. Fusionner #328, sur la décision de David, puis relancer `chercher` sur la mémoire réelle : 17 à 21 recherches sur 46 doivent montrer le fait, contre 12. Sinon, #328 est retirée.
2. Le passage payant réel : les six tâches M, avec et sans arrêt, de l'ordre de 40 $, avec un relevé de ce que l'agent a lu. À décider alors : y ajouter un cas « joint au premier message ».
3. À part : le bloc de départ qui manque parfois, défaut du produit trouvé en route.

## Ce qui reste à décider

- Le test du fait donné d'avance est fait : il passe (13 sur 15).
- Fusionner #328 : la prochaine décision, à David.
- Le passage payant avec l'arrêt, après la fusion et le relevé de `chercher`.
- Le message V4 et la commande pour lire la suite (points 3 et 4).
- L'autre voie, joindre la mémoire au premier message (point 7) : le test en est le meilleur cas, et il passe pour moins cher que C.
