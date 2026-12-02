# Annexe 3 : l'onboarding de Fivo, fait en vrai

Parcouru le 2 décembre 2026 avec un compte d'essai. David a saisi lui-même le nom, l'adresse, le mot de passe et l'autorisation Google ; j'ai fait le reste. Société déclarée : un site d'essai choisi par David, dont les noms sont masqués sur les captures. Un seul outil branché : Google Agenda, en lecture seule. Aucune donnée de l'agenda n'est reproduite ici.

## Le résultat d'abord

**Sept clics et trois champs entre le bouton « Get started » et un graphe de son entreprise déjà rempli.** Le graphe se remplit avant qu'on ait branché quoi que ce soit, parce que Fivo lit le site web public de l'entreprise pendant qu'on finit l'inscription.

Chez Leon, le même trajet demande une vingtaine de clics et cinq champs, puis l'attente de l'accord d'un admin, puis la première synchronisation. C'est le plus gros écart de toute l'étude.

## Écran par écran

### 1. La page de connexion (et non d'inscription)

![Connexion](captures/fivo-onboarding-01-connexion.jpg)

- Le bouton « Get started » du site ouvre la page de **connexion**. Il faut trouver le lien « Inscrivez-vous » en petit, sous le formulaire.
- Bien fait : Google et Microsoft en un clic, la moitié droite montre le produit (les outils qui convergent vers Fivo), choix de la langue.
- Ça frotte : un clic perdu pour tout nouveau venu, le jour d'un lancement à 900 000 vues. Une fenêtre « Améliorez votre offre, 39,99 € » est déjà présente dans la page avant même d'avoir un compte.

### 2. L'inscription

![Inscription](captures/fivo-onboarding-02-inscription.jpg)

- Demandé : nom complet, e-mail, mot de passe (8 caractères au moins). Rien sur l'entreprise à ce stade.
- Ça frotte : les boutons Google et Microsoft ont disparu de cette page, alors qu'ils sont sur la page de connexion. La case « j'accepte les conditions » est cochée d'avance, ce que le RGPD n'admet pas pour un consentement. La case des mails commerciaux, elle, est décochée.
- À confirmer par David : y a-t-il eu un code ou un lien de vérification par mail avant l'étape suivante ?

### 3. Étape 1 sur 4 : « Parlez-nous de votre travail »

![Votre travail](captures/fivo-onboarding-03-votre-travail.jpg)

- Demandé : le secteur (neuf choix : agence, équipe commerciale, capital-risque, coaching, SaaS, e-commerce, services, recrutement, autre) et la taille de l'équipe (cinq tranches). Sous-titre : « Deux choix. Nous adaptons le graphe pour vous. »
- Bien fait : deux questions seulement, déjà cochées par défaut, un clic suffit. « Vous pourrez le changer plus tard » à côté du bouton. Un lien « Passer » en haut. Et la réponse sert tout de suite : à l'étape 3, les outils proposés sont ceux du secteur choisi.
- Chez Leon, l'écran équivalent demande le service, le poste, l'ancienneté, la taille et les objectifs : cinq questions, dont trois listes déroulantes obligatoires.

### 4. Étape 2 sur 4 : « Votre site web »

- Demandé : l'adresse du site de l'entreprise et son nom. « Fivo lit le site de votre entreprise pour que votre graphe sache ce que vous faites dès le premier jour. Nous le lisons en arrière-plan : vous pouvez continuer en attendant. »
- **C'est l'idée la plus forte du parcours.** Aucune autorisation, aucun outil, et pourtant la première chose qu'on verra en arrivant sera sa propre entreprise. Le site est public : personne n'hésite à le donner.
- On peut passer.

### 5. Étape 3 sur 4 : « Connectez votre quotidien »

![Choix des outils](captures/fivo-onboarding-05-choix-outils.jpg)

- Demandé : cocher les outils à brancher. L'agenda d'abord (« vos réunions sont votre source de contexte la plus riche, commencez ici »), puis six outils « recommandés pour les éditeurs SaaS » (Linear, Jira, GitHub, Notion, Slack, Stripe), puis « +30 connecteurs supplémentaires » repliés.
- Bien fait : la moitié droite réagit à chaque case cochée. Un schéma relie l'outil à Fivo, un compteur annonce « 320 nœuds estimés à partir de vos sources », le bouton devient « Continuer avec 2 sources ». On a envie d'en cocher un de plus.
- À ne pas copier : le compteur est faux. Il ajoute 320 à chaque case, quel que soit l'outil (320, puis 640). Il affiche « 1 source connectée » alors que rien n'est encore autorisé. Google Agenda est coché d'office, et l'option « Fivo rejoindra vos appels pour capturer les décisions » est activée d'office : un robot dans toutes vos réunions si l'on clique sans lire. Je l'ai coupée.

### 6. Étape 4 sur 4 : « Connectez vos outils »

![Brancher](captures/fivo-onboarding-06-brancher.jpg)

- La liste des outils cochés, un bouton « Connecter » par outil, une barre « Connexion de vos sources 0/1 ». C'est le même principe que notre file « Branchez-les un par un » : on choisit d'abord, on autorise ensuite, un par un.
- Bien fait : on peut finir sans rien brancher (« 1 source en attente sera ignorée, vous pourrez la connecter plus tard »).
- Ce que Google affiche : identité, plus la **lecture seule** de la liste des agendas et des événements, avec accès permanent. Rien en écriture. C'est le minimum possible, et c'est rassurant à lire.

### 7. L'arrivée : le graphe, tout de suite

![Le graphe à l'arrivée](captures/fivo-onboarding-07-graphe-des-l-arrivee.jpg)

- Pas d'écran « c'est prêt », pas de visite guidée : on tombe directement sur le graphe, intitulé « Fivo Brain, en direct ». Il contenait déjà six nœuds et sept liens tirés du site web (l'entreprise, son prestataire de paiement, une ville, une école), avec la mention « 4 éléments en route vers le graphe ».
- En une minute, l'agenda est arrivé : 22 nœuds, 13 liens, sous nos yeux. À droite, un panneau range les nœuds par couches (personnes, entreprises, projets, tâches, documents, sujets, décisions, défis) et par source.
- En bas, une zone « Posez n'importe quelle question à Fivo ».
- En haut, dès la première seconde : « Votre Fivo Brain s'arrêtera dans 14 jours » et un bouton « Passer au supérieur ».

Ce qui est bien fait : la première valeur est **visible et à soi** en moins de deux minutes. Ce n'est pas une réponse utile, c'est une image de son entreprise qui grandit. C'est ce qui se partage en capture d'écran.

Ce qui frotte :

- **Des erreurs de classement visibles tout de suite.** L'adresse du site web est rangée dans les « personnes ». Les liens portent des noms techniques en anglais (« USES_PAYMENT_PROVIDER »). Sur un produit qui vend des « faits », c'est un mauvais signe pour la suite.
- **La réponse à une question s'ouvre dans une nouvelle fenêtre**, que le navigateur intégré a bloquée. Je n'ai donc pas pu lire de réponse : c'est le seul point du parcours que je n'ai pas vérifié.
- Des restes de l'ancien produit : l'onglet de la page MCP s'appelle « Assistant de réunion IA pour des équipes productives », et son sous-titre est resté en espagnol.

### 8. La page MCP

![Page MCP](captures/fivo-onboarding-08-page-mcp.jpg)

- Une adresse à copier, un bouton « Copier », et vingt guides, un par assistant : ChatGPT, Claude, Gemini CLI, Copilot, Codex, Antigravity, Le Chat, Cursor, VS Code, v0, Lovable, Manus, Zapier, n8n… Chacun dit comment il se connecte (« Connexion OAuth » ou « Jeton personnel »).
- Bien fait : l'utilisateur cherche le logo de son assistant, pas une documentation. C'est exactement l'écran qu'il nous manque : chez Leon, le MCP se présente comme une fonction pour développeurs.

### 9. La page Connecteurs

![Connecteurs](captures/fivo-onboarding-09-connecteurs.jpg)

- Un carrousel en tête, puis une grille de cartes. Chaque carte dit en une phrase ce que l'outil apporte, toujours avec la même fin : « pour que votre IA en tienne compte ». Une étiquette « Alimente votre graphe » distingue les outils qui nourrissent la mémoire de ceux qui ne servent qu'à exporter un compte rendu.

## Le compte des clics

| Étape | Fivo | Leon aujourd'hui |
|---|---|---|
| Du site à l'inscription | 2 clics (« Get started », puis « Inscrivez-vous ») | 1 clic (« Créer un espace ») |
| Formulaire | 3 champs | 5 champs (société, nom, e-mail, mot de passe deux fois) |
| Questions sur soi | 2, déjà cochées, 1 clic | 5 (service, poste, ancienneté, taille, objectifs), une dizaine de clics |
| Première valeur sans rien brancher | Oui : le site web, 2 champs | Non |
| Choix des outils | 1 clic (l'agenda est déjà coché) | 1 clic (les outils du métier sont déjà cochés) |
| Brancher | 1 clic par outil, plus l'écran du fournisseur | 1 clic par outil, plus l'écran du fournisseur |
| Inviter l'équipe | Pas dans le parcours | Un écran de plus, qu'on peut passer |
| Écran de fin | Aucun : on arrive sur le graphe | « C'est prêt », puis « Ouvrir les discussions » |
| Attente | Aucune | L'accord d'un admin de Leon pour tout nouvel espace, puis la première synchronisation |
| **Total avant de voir quelque chose à soi** | **7 clics, 3 à 5 champs, environ 2 minutes** | **20 clics et plus, 5 champs, délai inconnu** |

Le compte de Leon vient de la lecture du code, pas d'un parcours fait à la main.

## Ce qu'il faut en retenir

1. **Donner quelque chose avant de demander quelque chose.** Le site web lu en arrière-plan est une trouvaille : zéro autorisation, et l'écran d'arrivée n'est jamais vide.
2. **Deux questions, pas cinq.** Et que la réponse serve dans l'écran suivant.
3. **Un panneau qui réagit.** Chaque case cochée change quelque chose à droite. Chez nous, le dessin des outils qui convergent vers Leon existe déjà : il suffit de le faire réagir.
4. **Arriver dans le produit, pas sur un écran de félicitations.**
5. **Ne pas copier les faux compteurs ni les cases cochées d'office.** C'est là que notre règle « ne dire que ce que le code tient » devient un argument.
