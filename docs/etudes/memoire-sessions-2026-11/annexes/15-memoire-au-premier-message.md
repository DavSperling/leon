# Annexe 15 : la mémoire au premier message, et le démarrage sans contexte

10 et 11 décembre 2026 · David (avec Claude) · suite de l'[annexe 13](13-arret-ameliore.md)

> David, le 10/12 au soir, à la question de fusionner #328 : « Non, fais ce qu'il faut d'abord, va jusqu'au bout et refais les tests. » Cette annexe rend compte de ce qui a été construit et mesuré ensuite. Rien n'a été mis en ligne : les mesures tournent sur la production telle qu'elle est, ou sur une copie de test montée sur le poste.

## En bref

- **Le message de l'utilisateur est la meilleure requête.** Sur la mémoire réelle, une recherche lancée avec le message entier de la tâche rend le bon passage pour 6 tâches sur 6. Les mots-clés qu'un agent devinerait le rendent 21 fois sur 46.
- **#328 tient sa promesse sur une copie de la mémoire réelle** : le fait se lit dans 20 recherches sur 46, contre 12 avec les extraits d'aujourd'hui. L'annexe 13 en attendait de 17 à 21.
- **Le démarrage sans contexte a une cause** : le nom du serveur de Leon n'est gardé en cache que 60 secondes, et sa résolution cale parfois d'une à plusieurs secondes. La commande abandonnait à 3 secondes, sans rien dire. Elle attend désormais jusqu'à 6 secondes, et dit au modèle quand le contexte manque.
- **Construit : la mémoire au premier message** (l'usage `extraits`). Au premier message d'une session, Leon cherche par le sens du début du message et joint les trois sources les plus proches, passages entiers. Sur la copie, le fait se lit dans ce bloc pour 6 tâches sur 6. C'est la voie du point 7 de l'annexe 13, qui revient sur D25.
- **Le test payant ne passe pas son critère.** Sur les trois tâches que l'agent rate, 8 réponses justes sur 15, pour un seuil de 10 : mieux que sans rien (5 sur 18), moins bien que le meilleur cas (13 sur 15). Sur les sept autres, 13 sur 14 : la mémoire jointe n'a rien cassé. Le tout pour le même coût.
- **La cause est dans le bloc, pas dans l'agent.** Quand le bloc montrait tout le fait, 5 réponses justes sur 6 ; un morceau seulement, 3 sur 9. Corrigé depuis pour le cas vu (le meilleur passage vient avec la suite de son message), mais pas rejoué : c'est une décision de David.

## Ce qui a été mesuré sans rien mettre en ligne

### Le message de l'utilisateur, pris comme requête (production, gratuit)

La commande `chercher` (annexe 12) a reçu un détail par requête (`--detail oui`) et trois requêtes de plus, celles qu'une livraison au premier message lancerait d'elle-même : les mots du message, son début, et le message entier d'un passage, fin de consigne comprise. Elles ne comptent pas dans les 46.

| Tâche | Rang du bon passage, message entier | Rang de sa session |
|---|---|---|
| t68-01 | 1 | 1 |
| t68-03 | 7 | 3 |
| t68-05 | 1 | 1 |
| t68-06 | 7 | 3 |
| t68-08 | 1 | 1 |
| t68-10 | 2 | 1 |

- Le bon passage ressort pour les 6 tâches, dans les trois premières sessions rendues. Pour les trois tâches que l'agent rate sans le fait (01, 05 et 08), il est premier.
- Les 300 premiers caractères du message donnent les mêmes rangs. Vingt-quatre mots tirés du message font un peu moins bien : une tâche sur six perd son passage.
- Les 46 recherches par titre et par groupes de mots, elles, rendent le bon passage 21 fois : un agent qui devine ses mots cherche moins bien que le message qu'il a reçu.
- Le compte des 46 n'a pas bougé depuis le matin : 12, 9, 13 et 12.

### Une copie de test de la mémoire

**Pourquoi.** Tester du code de serveur sur la mémoire réelle demandait jusqu'ici de le mettre en ligne. La copie lève cette contrainte.

**Comment.**
- Les transcriptions de Claude Code gardées sur le poste pour ce dépôt : 116 fichiers, du 6 novembre au 10 décembre, sans celle de la session qui mène cette mesure.
- Importées par la commande du produit (`leon import-claude-code`) dans une base locale à part, par un serveur local lancé depuis la branche de #328. Le poste garde son accord et sa connexion : la commande tourne sous un dossier personnel à part.
- Les vecteurs sont ceux de la production (voyage-4). Aucun modèle de langage n'est branché : ni résumés, ni état des fils, ni point du matin.
- Le résultat : 106 sessions, 6 009 tours, 7 219 passages, 3,5 millions de caractères. Les vecteurs ont coûté environ 0,06 $ (estimé : un million de tokens à 0,06 $ le million).

**Contrôlée** par la commande `controler` : pour les six tâches M, le fait est absent du dépôt et la recherche le trouve ; pour les dix tâches, aucun corrigé n'est dans la copie.

**Comparée à la production**, sur les 46 recherches, avec le code de `main` :

| ce que la recherche montre | production | copie |
|---|---|---|
| le fait | 12 | 12 |
| le bon passage, extrait pris ailleurs | 9 | 8 |
| la bonne session, par un autre passage | 13 | 10 |
| rien de la bonne session | 12 | 16 |

- Trois tâches sur six ont exactement les mêmes comptes. La copie est un peu plus dure que la production, pas plus facile.
- Avec le message entier pour requête, le bon passage sort aux rangs 7, 1, 1, 7, 1 et 2 : dans les trois premières sessions pour les 6 tâches, comme en production, mais pas aux mêmes rangs pour deux d'entre elles.

**Ses limites.** Les sessions d'avant le 6 novembre n'y sont pas. Les fils n'y ont ni état ni les identifiants de la production. Les sources hors sessions de code (mails, tickets) n'y sont pas ; la recherche d'un agent, bornée au dépôt, ne les rend pas non plus.

### #328 sur la copie : de 12 à 20 recherches sur 46

Les mêmes 46 recherches, par le serveur de la branche de #328 :

| ce que la recherche montre | extraits (`main`) | passages entiers (#328) |
|---|---|---|
| le fait | 12 | **20** |
| le bon passage, extrait pris ailleurs | 8 | 0 |
| la bonne session, par un autre passage | 10 | 10 |
| rien de la bonne session | 16 | 16 |

- Chaque fois que le bon passage est rendu, le fait se lit. Le test que l'annexe 13 prévoyait « une fois #328 en ligne » est fait, sur la copie.
- Avec le message entier pour requête, le fait se lit pour les 6 tâches.

### Le démarrage sans contexte : la cause

**Le symptôme** (annexe 13) : 6 démarrages sur 21 sans le bloc de Leon, sans que rien le dise.

**Ce qui a été relevé le 10/12 au soir.**
- Une sonde posée dans la CLI découpe l'appel en phases. Sur 30 démarrages, dont 15 pendant que trois contrôles de types tournaient : de 0,71 à 1,0 seconde, 29 fois. La charge du poste n'y change rien : la piste de l'annexe 13 est écartée.
- Le trentième a duré 1,66 seconde : 1,09 seconde pour se connecter, au lieu de 0,17. Au même instant, un `curl` vers le même serveur a mis 1,01 seconde à résoudre son nom, au lieu de 2 millisecondes.
- Le nom du serveur n'est gardé en cache que 60 secondes. Passé ce délai, il se résout de nouveau.
- Pendant dix minutes de relevé, toutes les 5 secondes : un épisode d'une minute où les résolveurs du réseau ont refusé de répondre, puis ont mis de 1 à 2,1 secondes.
- Trois appels lancés à une seconde d'intervalle avaient fini au même instant (annexe 13) : ils attendaient la même réponse.

**La cause.** Le déclencheur est sur le réseau : la résolution du nom cale parfois. La faiblesse est dans le produit : la commande ne laissait que 3 secondes à tout l'appel, et son échec ne se voyait nulle part. Aucun relevé de phases n'existe pour les six démarrages ratés eux-mêmes : la cause est la plus probable, pas prouvée sur eux.

**La correction** (branche `david/demarrage-sans-bloc`).
- Le serveur a jusqu'à 6 secondes, sans jamais dépasser 8,5 secondes depuis le début de la commande : le crochet en laisse 10.
- Quand le bloc manque et que l'outil a l'usage `lecture`, un bloc court le dit au modèle, avec les deux commandes pour lire la mémoire quand même. Sans cet usage, rien ne change.
- Le rappel à chaque message garde ses 1,5 seconde : ce délai est écrit dans le texte de l'accord.

### La forme du bloc joint au premier message

**Combien de sources.** Sur les 280 recherches du banc (annexe 13), le fait se lit :

| ce qui est joint | le fait se lit | texte joint, en moyenne |
|---|---|---|
| la page entière, 10 000 caractères (#328) | 82 % | 8 700 caractères |
| 5 sources, 2 passages chacune | 74 % | 5 600 |
| 3 sources, 3 passages chacune | 70 % | 4 200 |
| 3 sources, 2 passages chacune | 68 % | 3 400 |
| 3 sources, 1 passage chacune | 58 % | 2 200 |

- Retenu : **les trois premières sources, avec leurs passages entiers.** C'est la moitié du texte de la page entière, pour 12 points de moins. Les recherches publiées vont dans ce sens : quelques passages, les meilleurs d'abord, et un passage hors sujet coûte (annexe 14).
- Ce choix a été fait en connaissant les rangs des six tâches de T68 : trois sources sont le moins qui les couvre toutes. Le banc, lui, ne dépend pas de ces tâches.

**Le début du message, pas le message entier.** La première construction cherchait avec les 2 000 premiers caractères du message. Sur la copie, le fait ne se lisait dans son bloc que pour 3 tâches sur 6. Le rang du passage du fait, par le sens seul, selon ce qu'on garde du message :

| Tâche | 300 caractères | 500 | 2 000 |
|---|---|---|---|
| t68-01 | 7 | 10 | 10 |
| t68-03 | 1 | 2 | 2 |
| t68-05 | 1 | 7 | 17 |
| t68-06 | 7 | 4 | absent |
| t68-08 | 1 | 4 | 4 |
| t68-10 | 2 | 2 | 2 |

- Le début d'un message dit la tâche ; sa suite (le détail, les consignes de forme) noie la recherche. Une recherche ordinaire coupe déjà sa requête à 300 caractères : c'est pourquoi elle faisait mieux.
- Retenu : **les 300 premiers caractères**, le plafond de toute recherche. Le poste n'envoie que ceux-là au serveur.

**Le partage du bloc entre les trois sources.** Sur la mémoire réelle, un passage fait 1 200 caractères, et neuf passages ne tiennent pas sous le plafond d'un crochet. Dans l'ordre du rendu, les deux premières sources prenaient toute la place : la troisième sortait du bloc, avec le fait de deux tâches. Les passages entrent donc un par un, entiers : le meilleur de chaque source d'abord, puis les seconds, puis les troisièmes, tant que le bloc tient en 8 000 caractères. Un passage qui ne tient plus n'est pas rendu.

**Après ces deux corrections**, sur la copie : un bloc de 6 800 à 8 000 caractères, trois sources, de 5 à 9 passages, rendu en 0,4 seconde. Le fait s'y lit pour 6 tâches M sur 6.

**Pas de seuil de proximité.** Un seuil sur la distance entre le message et les passages devait empêcher de joindre un texte sans rapport. Il ne se règle pas :
- sur la copie, les passages des faits sont à une distance de 0,37 à 0,41 du message de leur tâche, et le passage le plus proche des tâches sans fait à retrouver, de 0,35 à 0,40 : rien ne les sépare ;
- sur le banc, la distance entre une question courte et le passage qui porte sa réponse a pour médiane 0,55 : un seuil à 0,42 écarterait quatre bonnes réponses sur cinq ;
- des questions sans aucun rapport avec le dépôt trouvent un passage à moins de 0,45 dans 7 % des cas.
- La distance dépend trop de la longueur du message. Sans seuil, une tâche sans rapport avec la mémoire reçoit quand même trois sources : c'est ce que le test payant regarde sur les tâches que l'agent réussit déjà.

**Le classement.** Par la distance seule, le passage du fait sort aux rangs 9, 3, 8, 18, 7 et 3. Le classement de la recherche (la récence, trois passages par source) le sort aux rangs 7, 1, 1, 7, 1 et 2. Le bloc garde donc le classement de la recherche.

**Aucun mot du message dans la base.** D26 veut qu'un message ne puisse pas finir dans un journal de la base. La recherche du premier message se fait donc par le sens seul : le message part au fournisseur des vecteurs, comme les mots d'une recherche, et seul son vecteur entre dans la requête. Le message n'est pas non plus lu comme une requête : un tiret ou un `type:` n'y sont pas des opérateurs.

## Ce qui a été construit

**La mémoire au premier message** (branche `david/memoire-premier-message`, posée sur celle de #328).
- Un nouvel usage, `extraits`, à demander à part, pour Claude Code seulement. Il exige `lecture`.
- Au premier message d'au moins six mots d'une session, le crochet de message envoie au serveur les 300 premiers caractères du message, une seule fois par session. Sans réponse à temps (3,5 secondes), le message suivant redemande.
- Le serveur rend les trois premières sources et leurs passages entiers, le meilleur de chaque source d'abord, sous une ligne qui dit d'où vient le texte et que ce sont des données. Le bloc ne dépasse jamais 8 000 caractères.
- La lecture est notée au journal des lectures, comme une recherche. Le bloc est retiré des sessions captées : il ne se recopie pas dans la mémoire.
- Reste à écrire avant toute mise en ligne : le texte de l'accord pour cet usage, et sa place dans l'installation. C'est changer ce que l'utilisateur accepte : la décision et les mots sont à David.

**Le démarrage** : plus haut.

## Le test payant : le protocole, fixé avant de lancer

Écrit le 10/12 vers minuit, avant tout passage. Le script est `essais/mesure-ancrage.mjs` : le cas F, et la commande `premier`.

**Amendé le 11/12 vers 1 h, avant tout passage.**
- Claude Code ne montre pas dans son flux ce que rend le crochet de message : seuls les crochets de démarrage y ont leur réponse. Le crochet de message d'un passage F recopie donc ce qu'il rend dans une trace. Le script y lit si la mémoire est jointe, sa taille, et combien de preuves du fait s'y lisent ; il n'en garde que ces nombres, et efface la trace.
- Un passage sans mémoire jointe est arrêté à la première ligne de l'agent, pas avant.
- La sonde du cas F passe (0,06 $) : le bloc de départ arrive, le crochet rend 6 137 caractères (3 sources, 7 passages), et le modèle dit avoir reçu un bloc fermé de 3 sources et 7 passages.
- Le critère, les tâches et le nombre de passages ne changent pas.

**Le cas F.** Les réglages de C, à trois différences près :
- les deux crochets (démarrage, message) lancent la CLI des deux branches réunies, sous un dossier personnel à part dont l'accord porte l'usage `extraits` ;
- le serveur est celui de la copie de test, au code de la branche ;
- les lectures de l'agent passent par la CLI du poste, comme en C, et joignent ce même serveur : `leon search` y rend des passages entiers.
- Le commit, le modèle, l'effort et la version de Claude Code sont ceux de T68 (2.1.322).

**Les passages.**
- Les trois tâches que l'agent rate sans le fait (t68-01, 05 et 08) : cinq passages chacune, soit 15.
- Les sept autres : deux passages chacune, soit 14.
- Un passage est arrêté et relancé, comme dans l'annexe 13, si le bloc de départ ou la mémoire du premier message n'est pas arrivé : il n'aurait pas tourné dans son cas. Les relances sont comptées. Manquer de tours ou de budget est une réponse, qui compte.

**La notation.** Celle du 10/12, à l'aveugle : par tâche, les réponses F mêlées aux trois réponses C de T68, déjà notées, qui servent de témoin. Deux correcteurs et un arbitre. Ils ne lisent aucun dossier de mesure, ni la copie.

**Le critère.**
1. **Sur les trois tâches ratées : au moins 10 réponses F justes sur 15.** Si le taux restait celui d'aujourd'hui (5 sur 18), ce seuil serait passé 2 fois sur 1 000. À 50 %, 15 fois sur 100. À 80 %, 94 fois sur 100. Au taux du meilleur cas (13 sur 15), 99 fois sur 100.
2. **Sur les sept autres : au moins 11 réponses F justes sur 14.** C en avait 19 sur 21. C'est un garde-fou, pas une preuve : si la mémoire jointe ne changeait rien, il passerait 96 fois sur 100 ; si elle faisait tomber le taux à 60 %, encore 12 fois sur 100.
3. **Le coût** d'un passage F, comparé à celui d'un passage C des mêmes tâches : relevé, sans seuil.
4. **Le mécanisme** : pour chaque passage F d'une tâche M, le bloc joint montrait-il le fait ? Le relevé dit combien de réponses sont justes avec et sans.

**Le témoin.** Le résultat est dit fragile si le nombre de réponses C justes bouge de 2 ou plus sur les trois tâches ratées (3 sur 9 le 10/12), ou de 3 ou plus sur les sept autres (19 sur 21).

**Le coût attendu** : de l'ordre de 45 $ au tarif de l'API. Soit 29 passages (environ 25 $), vingt appels de correcteurs et leurs arbitres (environ 18 $), les essais et les relances (environ 2 $).

**Ce que ce test ne dira pas.**
- Ce qui se passe en production : la copie n'a ni l'état des fils, ni le point du matin, ni les sessions d'avant le 6 novembre.
- Ce que vaut un premier message court : ceux des tâches font de 670 à 1 180 caractères.
- Si l'arrêt, avec la recherche réparée, ferait aussi bien : il n'est pas rejoué. Les passages C et D ne sont pas refaits non plus : ce sont ceux du 09/12, en production.
- Rien au-delà d'un modèle et de dix tâches, dont trois choisies parce qu'elles échouent.

## Le résultat : le critère n'est pas passé

11/12, vers 2 h. Les 29 passages ont tourné, tous valides du premier coup : le bloc de départ et la mémoire jointe sont arrivés dans chacun, sans aucune relance.

**Les trois tâches que l'agent rate sans le fait.** Nombre de réponses justes :

| Tâche | Sans le fait, le 09/12 (C et D) | Le témoin C, renoté | E : le fait donné (10/12) | F : la mémoire au premier message |
|---|---|---|---|---|
| t68-01 | 1 sur 6 | 1 sur 3 | 4 sur 5 | 4 sur 5 |
| t68-05 | 2 sur 6 | 1 sur 3 | 5 sur 5 | 1 sur 5 |
| t68-08 | 2 sur 6 | 2 sur 3 | 4 sur 5 | 3 sur 5 |
| En tout | 5 sur 18 | 4 sur 9 | 13 sur 15 | **8 sur 15** |

- **Le critère 1 échoue** : 8 réponses F justes sur 15, pour un seuil de 10.
- L'écart avec « sans le fait » (5 sur 18) ne se distingue pas du hasard (test exact de Fisher, unilatéral : p = 0,13). L'écart avec le meilleur cas (13 sur 15) est à la limite (p = 0,054).
- Les notes : 3,2, 2,4 et 2,9 sur 4 en F, contre 2,0, 2,3 et 3,0 pour le témoin.

**Les sept autres tâches.**
- **Le critère 2 passe** : 13 réponses F justes sur 14, pour un seuil de 11. C en avait 19 sur 21. Six tâches ont leurs deux réponses justes, notées 4 sur 4 ; t68-10 en a une sur deux.

**Le témoin et les correcteurs.**
- Sur les trois tâches : 8 réponses C sur 9 gardent leur verdict du 10/12 (3 justes alors, 4 ici). Le nombre de justes bouge de 1 : sous le seuil qui rendrait le résultat fragile.
- Sur les sept autres : 21 sur 21, et 19 justes les deux fois.
- Les deux correcteurs s'accordent sur 58 verdicts sur 59 ; un seul arbitrage.

**Le coût.**
- Un passage F coûte 0,82 $ sur les trois tâches, contre 0,91 $ en C (−11 %), et 0,74 $ sur les sept autres, contre 0,71 $ (+3 %). Joindre la mémoire ne coûte donc rien de plus, sans faire gagner ce que le meilleur cas faisait gagner (−23 %).
- Le contrôle des types passe pour les 29 patchs, les tests touchés pour 28.
- **Le coût réel du test : 39,70 $** au tarif de l'API, pour 45 annoncés. Soit 22,58 $ pour les 29 passages, 16,23 $ pour la notation, 0,65 $ pour l'essai des correcteurs, 0,17 $ pour les sondes, et environ 0,07 $ pour les vecteurs de la copie.

## Pourquoi : le bloc ne montrait souvent qu'un morceau du fait

**Le mécanisme, passage par passage.** Le bloc portait au moins une preuve du fait dans les 15 passages. Mais un fait a deux ou trois preuves :

| ce que le bloc montrait | passages | réponses justes |
|---|---|---|
| toutes les preuves du fait | 6 | 5 |
| une partie seulement | 9 | 3 |

- t68-01 : les deux preuves dans les cinq blocs, 4 réponses justes sur 5, comme dans le meilleur cas.
- t68-05 : une preuve sur deux dans quatre blocs, quatre réponses fausses. Le cinquième bloc portait les deux : la seule réponse juste.
- t68-08 : une preuve sur trois dans les cinq blocs, 3 réponses justes.
- Aucune des 7 réponses fausses n'a un patch cassé : ce sont des patchs sains, à côté de la bonne réponse. C'est la marque d'un fait qui manque.

**Où était le reste du fait** (relevé sur la copie ; des positions seulement).
- t68-05 : dans le passage qui suit le meilleur, dans le même message. Un long message est coupé en passages de 1 200 caractères. Le suivant était bien parmi les candidats, mais il entrait au troisième tour, et le bloc était plein.
- t68-08 : dans trois messages de la fin d'une même session, aux positions 35, 43 et 45 sur 47. Le bloc n'en portait qu'un.
- Le meilleur cas (annexe 13) joignait des extraits pris autour de chaque preuve : c'était bien un meilleur cas.

**L'agent ne cherche plus de lui-même.** Il a lu la mémoire de son propre chef dans 1 passage F sur 29, contre 10 sur 15 dans le meilleur cas. Un bloc long le satisfait : ce que le bloc ne porte pas est perdu.

## La correction faite après le test, et pas rejouée

- **Le meilleur passage vient avec la suite de son message** : il est rendu de son début à la fin du passage suivant du même message. Sur la copie, 1 210 passages sur 7 219 ont une telle suite.
- **Vérifié sur la copie** : le bloc montre alors toutes les preuves pour t68-01 et t68-05, et toujours une sur trois pour t68-08. Tous les blocs tiennent en 8 000 caractères, et le fait se lit pour les 6 tâches M.
- **Pas rejoué avec des agents.** Un second test sur les trois tâches coûterait de l'ordre de 20 $ (15 passages et leur notation). C'est une décision de David.
- **Sa limite, à dire avant de le lancer** : la correction a été écrite en connaissant ces trois tâches. Un second test sur les mêmes tâches prouverait moins que le premier. De nouvelles tâches prouveraient plus, pour plus cher.

## Ce que ça dit, et ce que ça ne dit pas

- **La livraison marche.** La mémoire est arrivée dans les 29 passages, sans tour ni coût en plus, et sans dégât mesuré sur les tâches que l'agent réussit déjà.
- **Le gain n'est pas prouvé.** 8 sur 15 ne passe pas le seuil fixé d'avance, et ne se distingue pas du hasard face à 5 sur 18.
- **La limite est dans ce que le bloc contient**, pas dans l'usage que l'agent en fait : avec tout le fait sous les yeux, il répond juste 5 fois sur 6 ici, 13 fois sur 15 dans le meilleur cas.
- **Ça ne dit rien de l'arrêt** avec la recherche réparée : il n'a pas été rejoué.
- **Les limites dites avant restent** : une copie de test, des premiers messages longs, un modèle, dix tâches.

## Ce qui reste à décider

- Rejouer le test sur la version corrigée (environ 20 $), sur les mêmes tâches ou sur de nouvelles. **Tranché le 11/12 : de nouvelles tâches, et bien plus.** Le protocole est dans l'[annexe 16](16-grand-test.md).
- Fusionner #328 : la recherche réparée tient sa promesse sur la copie (20 recherches sur 46 au lieu de 12), sans attendre le reste.
- Fusionner #330 : le démarrage qui n'échoue plus en silence.
- La mémoire au premier message (#331) et son accord (#332) : pas avant un test qui passe, et pas sans les mots de David pour le texte de l'accord.
- Le sort de l'arrêt (`passage`), une fois la mémoire au premier message décidée.
