# Annexe 4 : ce que Leon doit en tirer

Classé par effet attendu. Pour chaque point : ce que fait Fivo, ce que ça donne chez nous, et où on en est. « Fait » veut dire fait le 2 décembre 2026 et proposé dans deux PR à part de cette étude : le parcours d'arrivée avec la lecture du site web, et l'accueil du site public.

## Repris de Fivo

### 1. Arriver vite : six clics au lieu d'une vingtaine (fait)

C'était le plus gros écart. David a tranché : inscription à trois champs, plus de service ni de poste à l'arrivée, l'accord d'un admin inchangé.

| | Avant | Maintenant | Fivo |
|---|---|---|---|
| Inscription | 5 champs | 3 champs (nom, e-mail, mot de passe) | 3 champs |
| Premier écran | Service, poste, ancienneté, taille, objectifs | Nom de la société, site web (facultatif) | Secteur et taille, puis site web |
| Clics du site à la discussion | Une vingtaine | 6 | 7 |

Le service, le poste et l'ancienneté se remplissent plus tard, depuis l'écran Équipe. Sans service connu, les outils proposés sont ceux d'un dirigeant (Gmail, Slack, Drive, HubSpot…).

![Inscription](captures/leon-parcours-01-inscription.jpg)

### 2. Donner quelque chose avant de demander quelque chose : le site web (fait)

Fivo lit le site de l'entreprise pendant l'inscription. Nous aussi maintenant, à notre façon : Leon lit la page d'accueil du site et jusqu'à sept pages liées, et les range comme documents de l'équipe, donc cherchables et citables. Aucun modèle d'IA n'est appelé, aucun « fait » n'est extrait : le texte est gardé tel quel, comme tout le reste.

Essai réel sur le site local avec leonmemory.com : huit pages rangées et 119 passages indexés en quelques secondes.

Deux garde-fous, puisque c'est une adresse saisie par un inconnu que notre serveur va lire : aucune adresse interne ne peut être atteinte (ni à la saisie, ni après une redirection), et chaque page est limitée à 10 secondes et 1 Mo.

### 3. Un panneau qui réagit (fait)

Chez Fivo, chaque case cochée change le dessin de droite. Chez nous, le dessin des outils qui rejoignent le point de Leon existait déjà. Il réagit maintenant à la saisie : dès qu'un site est tapé, son trait passe à l'encre et rejoint le point, et une ligne annonce « Leon lira exemple.fr ». Le nom de la société s'inscrit en direct sous le nom de la personne. Pas de compteur inventé.

![Société et site web](captures/leon-parcours-02-societe-et-site.jpg)

L'écran de fin reprend le même trait : « Leon lit exemple.fr. Demandez dans le Chat ce que votre site dit de votre entreprise. »

![Fin du parcours](captures/leon-parcours-03-pret.jpg)

### 4. Dire le besoin dans le titre (fait, à valider)

Fivo : « Unified context for your AIs ». Leon avant : « Leon sait tout ce que vous voulez savoir, et même plus. » Leon maintenant : « La mémoire de votre entreprise, et de votre IA. » L'accroche garde notre mot (la mémoire), évite le leur (le cerveau, que notre charte interdit) et dit la même promesse.

![Avant](captures/leon-accueil-avant.jpg)
![Après](captures/leon-accueil-apres-01-haut.jpg)

### 5. Montrer l'avant et l'après, tout de suite (fait)

Fivo : deux blocs côte à côte, 8 000 tokens contre 200. Leon : juste sous le haut de page, sur fond sombre, l'assistant seul (« je ne vois ni vos réunions ni vos devis ») puis le même assistant branché à Leon, avec la réponse citée et ses trois sources. Pas de chiffre de tokens : nous n'en avons mesuré aucun.

![L'assistant seul, puis avec Leon](captures/leon-accueil-apres-02-assistant.jpg)

### 6. Du rythme (fait)

David : « Papier, en plus fort », « pas trop de choses inutiles », « qu'on comprenne qui on est et ce qu'on fait ». L'accueil passe de neuf sections à sept et alterne blanc, encre et gris au lieu d'enchaîner six sections blanches. Les textes tiennent en une phrase par section.

| | Avant | Maintenant |
|---|---|---|
| Sections | 9 | 7 |
| Hauteur à 1512 px de large | 8 574 px | 7 032 px |
| Mots | 1 280 | 892 |

La phrase de Leon, « La source, ou rien. », occupe maintenant une bande entière, soulignée des trois traits du logo qui se tracent à l'arrivée.

![La phrase](captures/leon-accueil-apres-05-la-phrase.jpg)

## Ce qu'on fait déjà mieux, et qu'on ne disait pas

### Leon agit, Fivo regarde (fait)

Leur accès pour les assistants ne fait que lire, et leur « consultant » signale sans rien faire. Leon écrit le brouillon de réponse aux mails et propose la relance après cinq jours. L'accueil le dit maintenant : « Leon ne fait pas que répondre. Il prépare. », avec le point du matin et un brouillon côte à côte.

![Leon agit](captures/leon-accueil-apres-03-leon-agit.jpg)

### La phrase d'origine contre le « fait » résumé

Fivo sert des faits extraits avec un score de confiance, et dès le premier écran il range un site web parmi les personnes. Leon cite la phrase d'origine ou dit qu'il ne sait pas.

### On ne promet que ce qui existe

Ils affichent « certifié ISO 27001 » sur l'accueil et « aligné sur » dans leur propre politique, des logos sans étude de cas, un compteur d'onboarding qui ajoute 320 à chaque case. Notre page Sécurité liste ce qui n'est pas encore là.

### Les conversations avec les assistants d'IA

Fivo ne capte pas ce qui se dit dans un assistant. Leon si.

## Ce qui reste à faire

1. **Une page « Brancher votre assistant »** avec un logo par assistant, comme leur page à vingt guides. Notre charte interdit de nommer les assistants sur le site : à lever sur cette seule page d'aide, où le nom est une information pratique.
2. **Une porte d'entrée sans attente.** L'accord d'un admin reste, par décision du 2 décembre. Tant qu'il est là, le parcours raccourci ne sert qu'aux personnes approuvées.
3. **Une offre gratuite pour une personne seule** et une durée de pilote écrite.
4. **Une vidéo courte et une preuve vraie** pour le jour du lancement : un premier pilote qui accepte d'être nommé.
5. **L'invitation des collaborateurs** demande encore le service, le poste et l'ancienneté de chacun. C'est le dernier écran lourd du parcours.
6. **Le titre des pages lues sur le site** s'affiche comme un nom de fichier (« exemple.fr/tarifs.txt »). À rendre plus lisible.

## Ce qui nous menace

1. **Ils occupent la phrase.** « La couche de contexte pour l'IA » est maintenant associé à eux. Notre angle doit rester la source citée et l'action.
2. **N'importe qui peut les essayer ce soir.** Chez nous, un nouvel espace attend un accord. Le site disait « Bêta ouverte » : il dit maintenant « Bêta privée », aux trois endroits.
3. **Ils enregistrent les réunions eux-mêmes.** Chez nous, il faut déjà avoir un outil de prise de notes.
4. **Le mail reste personnel chez eux.** Chez nous, un responsable peut lire les mails branchés par son équipe.
5. **Ils achètent de l'audience** : 900 000 vues en un jour depuis un compte de 1 800 abonnés.

## Ce qui a été changé dans les deux PR

- **Inscription** : trois champs ; le compte est créé sans espace, comme avec Google ou Microsoft, et l'espace se crée à l'écran suivant.
- **Premier écran d'onboarding** : nom de la société et site web ; le panneau de droite réagit à la saisie.
- **Lecture du site** : une nouvelle colonne pour l'adresse du site (migration 0109), une tâche de fond qui lit et range les pages.
- **Accueil du site public** : nouveau titre, sept sections, deux bandes sombres, textes raccourcis.
- **Retirés de l'accueil** : la section des développeurs (son contenu est sur la page Produit) et le tableau de sécurité (il est sur la page Sécurité).

Vérifié : le parcours fait en vrai sur une base locale à part, de l'inscription à l'écran de fin ; le rendu de l'accueil sur ordinateur et sur téléphone, en français et en anglais ; les tests, le typage et le lint.

Pas vérifié : le thème sombre ; une réponse du Chat sur le site lu (aucun modèle n'était branché en local) ; le parcours avec Google ou Microsoft ; la production, où s'ajoutent la vérification de l'e-mail et l'accord d'un admin.

## Les décisions qui reviennent à David et Amos

1. Le nouveau titre met « votre IA » en argument, ce que la charte du 31 octobre évitait.
2. Peut-on nommer les assistants sur une page d'aide ?
3. Quand rouvre-t-on l'inscription sans accord préalable ?
4. Les responsables doivent-ils continuer à pouvoir lire les mails de leur équipe ?
5. La taille de l'entreprise et les objectifs ne sont plus demandés à personne : faut-il les redemander ailleurs ?
