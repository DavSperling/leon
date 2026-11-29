# Règle IA de Google : à regarder début février 2027

Note du 29/11/2026. Demande : garder une trace des nouvelles règles de Google pour Gmail, Drive et l'Agenda, puis regarder début février 2027 ce qu'il se passe. Ce n'est pas une étude : rien n'a été mesuré sur nos vraies relèves, et aucun juriste n'a lu le contrat.

Méthode : les pages officielles de Google ont été lues le 29/11/2026, juste après leur mise à jour des 27 et 28/11. Les adresses sont en bas de la note.

## En bref

| Date | Ce qui change | Pour Leon |
|---|---|---|
| 1er février 2027 | Le contrat des outils d'IA (« Workspace AI Tools Addendum », modifié le 24/11/2026) | Leon résume, trie et écrit des brouillons avec un modèle : il est concerné |
| Vers le 26 février 2027 | Fin de l'essai gratuit de Google Cloud du projet de Leon (90 jours après le 28/11/2026 ; la date exacte est dans la console de facturation) | Sans passage en compte payant, Google arrête ce qui se paie, dont Pub/Sub : plus d'alertes Gmail. La relève du quart d'heure reste |
| 1er avril 2027 | Les API Workspace (Gmail, Drive et l'Agenda d'abord) ont un niveau gratuit et un niveau payant | Par l'API classique, le gratuit suffit à notre volume. Par MCP, le gratuit s'arrête à 5 000 requêtes par jour pour tout Leon |

## Les niveaux d'usage (1er avril 2027)

- **Standard** : gratuit, il ne facture jamais rien. Au-delà des plafonds, Google ralentit les requêtes.
  - Gmail par l'API classique : 1 200 000 unités par minute pour le projet, 6 000 par minute et par personne.
  - Par MCP : 5 000 requêtes par jour, par projet et par produit.
- **Scaled** : payant.
  - Par l'API classique, un forfait gratuit reste chaque jour et par compte de facturation : 70 millions de requêtes Light, 10 millions Medium, 1 million Premium.
  - Par MCP, tout se paie dès la première requête.
- **Prix pour 1 000 requêtes** :
  - 0,10 $ en Light (labels.list, getProfile, drafts.get) ;
  - 0,20 $ en Medium (messages.get, messages.modify, messages.trash, drafts.create, drafts.send) ;
  - 0,25 $ en Plus (toutes les requêtes de l'Agenda, files.list et changes.list de Drive) ;
  - 0,50 $ en Premium (opérations en masse, par lots et sur les fils).
- Depuis le 24/11/2026, un projet ne peut plus demander de quota en plus sans passer au niveau Scaled.
- Google estime que moins de 1 % des développeurs devront dépasser Standard.
- **Pub/Sub, qui porte les alertes Gmail, est facturé à part** : 10 Gio gratuits par mois et par compte de facturation, puis 40 $ par Tio. Une requête compte au moins 1 000 octets.

## Le contrat des outils d'IA (1er février 2027)

- Un outil qui est, ou est piloté par, un agent, un harnais ou un modèle d'IA doit passer par un serveur MCP de Google. Masquer cet usage pour y échapper est interdit.
- **La page technique dit autre chose** : un outil d'IA qui appelle directement l'API classique est seulement limité au niveau Standard. Les deux textes ne concordent pas.
- Les données ne servent qu'aux tâches actives que la personne a autorisées.
- Rien n'est gardé après la déconnexion.
- Interdit :
  - entraîner ou affiner un modèle avec ces données ;
  - en faire des jeux d'évaluation ;
  - distiller un modèle ;
  - moissonner (scraping) ;
  - faire un produit semblable à un service Workspace.
- **Une clause ambiguë sur 30 jours.** Les « Google Technical Information » se gardent 30 jours au plus. Le texte y range les vecteurs (embeddings), les index de mémoire, les profils de personnes et les organigrammes, mais dit aussi en exclure les données des utilisateurs. Dans la pire lecture, Leon ne peut pas garder plus de 30 jours les vecteurs d'un mail ou d'un fichier venu de Google.
- Google peut restreindre ou suspendre l'accès.

## Ce que Leon fait aujourd'hui (code relu le 29/11)

- Les mails se lisent par lots : des messages.get en format full, réunis dans une requête batch.
- Avant chaque brouillon de réponse ou relance, Leon lit le fil du mail (threads.get, format metadata).

## Ordre de grandeur (estimation, pas une mesure)

Une personne qui reçoit 100 mails par jour fait environ 150 requêtes Gmail par jour.
- Payées en Medium, ces requêtes coûtent un peu moins de 1 $ par personne et par mois.
- Si les lots et les fils sont classés Premium, c'est jusqu'à 2,5 fois plus.
- Le premier import d'une boîte envoie des milliers de requêtes d'un coup. Il dépasse à lui seul le plafond MCP gratuit.

## À regarder début février 2027

1. Relire le contrat et la page des niveaux : ont-ils changé, et lequel s'applique à Leon ?
2. Google a-t-il prévenu le projet de Leon (mail au propriétaire, bannière dans la console) ?
3. Les relèves Gmail, Drive et Agenda passent-elles encore ? Chercher dans Sentry des refus de quota (429) ou de droits (403).
4. Combien de requêtes Leon envoie-t-il par jour, et à quelle API ? La page « Quotas » de chaque API, dans la console Google Cloud, le dit.
5. Nos lots de messages.get et nos lectures de fil sont-ils classés Medium ou Premium ?
6. Faut-il passer par le MCP de Google ? Si oui, avant quelle date, et combien coûte le niveau Scaled à notre volume ?
7. Leon garde-t-il les vecteurs d'un mail ou d'un fichier Google plus de 30 jours ? Faire lire la clause par un juriste avant de trancher.
8. Avant la fin de l'essai gratuit de Google Cloud (vers le 26/02/2027), passer le compte de facturation en payant.

## Sources (lues le 29/11/2026)

- Contrat des outils d'IA : https://workspace.google.com/terms/ai-tools/
- Niveaux d'usage : https://developers.google.com/workspace/guides/quota-usage-tiers
- Prix par catégorie : https://developers.google.com/workspace/guides/quota-pricing
- Quotas de Gmail : https://developers.google.com/workspace/gmail/api/reference/quota
- Requêtes par lots de Gmail : https://developers.google.com/workspace/gmail/api/guides/batch
- Prix de Pub/Sub : https://cloud.google.com/pubsub/pricing
