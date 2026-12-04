# Annexe 1 : le produit Fivo

Toutes les pages ont été lues le 2 décembre 2026 dans le navigateur, sans compte. Ce qui suit est ce que Fivo **dit** de lui-même : rien n'a été vérifié de l'intérieur à ce stade (voir l'[annexe onboarding](onboarding.md) pour ce qui a été essayé en vrai).

## Ce qu'ils vendent, en une phrase

Fivo lit les réunions, les mails, les messageries et les outils d'une entreprise, en tire une carte des personnes, des décisions et des promesses, et la met à disposition de l'IA que l'on paie déjà (Claude, ChatGPT, Cursor). Leur formule : « the context layer for AI », la couche de contexte pour l'IA ([accueil](https://fivo.ai/)).

Exemple qu'ils donnent : on demande à ChatGPT « écris la relance pour Globex ». Sans Fivo, ChatGPT ne sait rien. Avec Fivo, il reçoit l'objection du directeur financier, la question de prix restée sans réponse et l'étude de cas promise, et il écrit le mail ([page ventes](https://fivo.ai/solutions/sales)).

C'est le même besoin que Leon. La différence est dans la façon de le dire : Fivo ne vend pas « un outil de plus où chercher », il vend « votre IA arrête de tout redemander ».

## D'où ils viennent : un preneur de notes de réunion

Fivo n'est pas né le 1er décembre. C'était un assistant de réunion, repositionné en « couche de contexte » :

- L'App Store liste « Fivo.ai - AI Meeting Assistant », vendu par « Fivo AI, SLU », avec une description en espagnol ([App Store](https://apps.apple.com/us/app/id6745431383), lu le 02/12/2026 par un agent de recherche).
- Leur extension Chrome s'appelle « Fivo - Screen & Meeting Recorder » : 217 utilisateurs, 3 avis ([Chrome Web Store](https://chromewebstore.google.com/detail/fpkkiilakgkeikdodnopbcdbeemmjdmn), même date, même réserve).
- Leurs conditions d'utilisation décrivent encore l'ancien produit : une plateforme qui « ÉCOUTE, APPREND et RETIENT », « transcrivant chaque réunion » ([conditions](https://fivo.ai/terms-of-service)).
- La moitié de leur documentation parle de comptes rendus de réunion envoyés vers Asana, Jira ou Notion ([docs](https://fivo.ai/university/docs)).

Ce que ça change pour nous : leur point fort technique est la réunion (ils enregistrent eux-mêmes Meet, Zoom et Teams). Le « graphe » est la couche ajoutée par-dessus.

## Les quatre briques

| Brique | Ce qu'elle fait | Équivalent chez Leon |
|---|---|---|
| **Capture** | Un assistant rejoint les réunions Meet, Zoom, Teams ; enregistrement d'écran ; import de Fathom et Fireflies | Leon n'enregistre pas : il lit Granola, Fathom, Fireflies, tl;dv et quatre autres |
| **Intégrations** | Une cinquantaine d'outils documentés (voir plus bas) | 46 connecteurs |
| **Graphe (« Brain »)** | Chaque source est lue une fois ; Fivo en extrait des « faits » datés (qui a promis quoi, pour quand) et reconnaît que « Juan », « @jgarcia » et « le CTO d'Acme » sont la même personne | Leon garde le texte mot pour mot et cite la phrase d'origine ; pas de faits extraits |
| **Consultant** | Un audit quotidien qui remonte tout seul les promesses en retard, les signaux de départ d'un client, les décisions sans suite | Le point du matin |
| **MCP** | L'IA de l'utilisateur interroge le graphe ; **lecture seule** ([doc MCP](https://fivo.ai/university/docs/connect-fivo-to-your-ai-with-mcp)) | Serveur MCP à huit outils, dont un qui écrit une note |

## Savoir et agir : où ils se placent

**Savoir (la mémoire)** : c'est tout leur produit. Ils sont plus avancés que Leon sur trois points : la capture des réunions par eux-mêmes, le rapprochement des identités d'un outil à l'autre, et la notion de fait qui « tient encore » ou « a changé ». Ils sont en retrait sur un point que Leon a mis au centre : ils rendent des faits résumés avec un score de confiance (« confidence: 0.91 » sur leur accueil), pas la phrase d'origine. Un fait mal extrait devient une erreur que l'IA répète avec aplomb.

**Agir (les agents)** : presque rien. Leur serveur MCP ne fait que lire. Le « consultant » signale, il ne fait pas. Les seules actions sont celles de l'ancien produit : pousser un compte rendu ou une tâche de réunion vers Asana, Jira, Linear, Notion. Ils ne préparent pas de réponse aux mails, ne rangent rien, ne relancent personne. Leur pari est que l'action sera faite par l'IA du client (Claude, ChatGPT), nourrie par leur contexte.

Leon fait l'inverse sur ce volet : le brouillon de réponse aux mails et le point du matin sont des actions de Leon lui-même. C'est notre avance la plus nette, et notre site n'en parle presque pas.

## À qui ils vendent

À tout le monde, et c'est assumé : « des équipes de toute taille » ([comparatif Glean](https://fivo.ai/compare/glean)). Six pages par métier : agences et cabinets de conseil, équipes commerciales, SaaS et produit, coachs et formateurs, fonds d'investissement, recrutement. L'offre Pro vise explicitement une personne seule : « pour l'individu dont l'IA connaît vraiment l'entreprise » ([prix](https://fivo.ai/pricing)).

Leon vise les entreprises de 20 à 200 personnes. Fivo part de l'individu qui s'inscrit seul un soir, puis invite son équipe. C'est une autre porte d'entrée, et c'est celle qui permet un lancement viral : n'importe qui peut essayer tout de suite.

## Les prix

Lus sur [fivo.ai/pricing](https://fivo.ai/pricing) le 02/12/2026, affichage mensuel (25 % de remise à l'année).

| Offre | Prix | Crédits par mois | L'essentiel |
|---|---|---|---|
| Free | 0 €, sans limite de durée | 500 | 1 personne, sources illimitées, MCP pour un seul client, 5 h d'enregistrement |
| Pro | 29,99 € par licence | 3 000 | MCP illimité, enregistrement illimité, consultant quotidien |
| Business | 39,99 € par licence | 10 000, mis en commun | Espaces, rôles, journal d'audit, SSO/SAML, API |
| Enterprise | Sur devis | Négociés | Graphe dédié en Europe, SCIM, DPA, SLA |

L'idée de prix à retenir : **ranger ne coûte rien, seule la question coûte.** « Enregistrer, synchroniser et stocker ne coûte jamais un crédit. Les crédits sont dépensés quand vous posez une question. » Le client ne se demande donc jamais s'il a le droit de brancher un outil de plus.

L'essai : 14 jours, accès complet, sans carte, invitations illimitées. À la fin, le graphe est « gelé » : on peut encore le lire, mais plus rien n'y entre tant qu'on ne paie pas ([offres et facturation](https://fivo.ai/university/docs/plans-trial-and-billing)). C'est un levier fort : on ne perd rien, mais la mémoire s'arrête de grandir.

Comparaison : Leon propose 25 € par utilisateur actif, pas encore facturé, avec un pilote gratuit sans date de fin. Nous sommes moins chers que leur offre équipe (39,99 €), mais nous n'avons ni offre gratuite pour une personne seule ni inscription ouverte.

## Les connecteurs

Le nombre annoncé change selon la page : « +100 » sur l'accueil, « 30+ » sur les pages de comparaison, « +25 intégrations » sur la page de connexion. Leur documentation en décrit une cinquantaine, c'est le chiffre le plus sûr ([docs](https://fivo.ai/university/docs)) :

- Réunions : Google Meet, Zoom, Teams (enregistrés par Fivo), Fathom, Fireflies.
- Mail et agenda : Gmail, Outlook, Google Agenda, agenda Outlook.
- Messagerie : Slack, Teams, Discord, Telegram.
- Documents : Notion, Confluence, OneNote, Google Docs, Google Drive, Airtable.
- Projets et code : GitHub, Jira, Linear, ClickUp, Asana, monday.com, Trello, Microsoft To Do.
- Clients : HubSpot, Salesforce, Pipedrive, Close, Attio, Zoho CRM, HighLevel, Intercom, Zendesk, Stripe.

Ils ont ce que nous n'avons pas : Google Agenda, Salesforce, Stripe, Discord, Telegram, Zoho. Nous avons ce qu'ils n'ont pas : GitLab, Sentry, Front, Freshdesk, Help Scout, Crisp, Granola, tl;dv, WhatsApp, et surtout la capture des conversations avec les assistants d'IA.

## Les droits

Leur règle est la même que la nôtre : « vous voyez dans le graphe ce que vous pouviez déjà voir à la source » ([droits](https://fivo.ai/university/docs/permissions-what-your-brain-can-see)). Deux détails bien pensés, à reprendre dans notre façon de l'expliquer :

- Le mail est toujours personnel, même le propriétaire de l'espace ne le voit pas. Leur phrase : « si l'on pouvait amener le graphe à montrer votre boîte à quelqu'un, personne ne brancherait son mail ».
- Chez Leon, les responsables hiérarchiques peuvent lire les mails de leur équipe. Face à Fivo, c'est un argument contre nous : il faudra le défendre ou le revoir.

## Ce qui ne tient pas quand on gratte

- **Les certifications.** L'accueil affiche « ISO 27001 Certified » et « SOC 2 Type II, Independently audited ». Leur propre politique de sécurité dit seulement que leur système « s'aligne » sur ISO 27001 et range SOC 2 parmi les règles à respecter, sans auditeur, sans certificat, sans date ([politique de sécurité](https://fivo.ai/security-policy)).
- **La société.** Les conditions nomment « Fivo Ai LLC », une société du Wyoming domiciliée au 33 North Gould Street à Sheridan, une adresse de domiciliation. L'App Store nomme une société espagnole. Aucun fondateur, aucun investisseur, aucune adresse sur le site.
- **Les logos clients.** Gameloft, Embat, Visma, team.blue, Airtable, PhantomBuster défilent sous l'accroche, sans étude de cas ni citation.
- **Les chiffres.** « 2,4 M de requêtes par mois », « 1,8 Md de tokens », « 51 % de tokens en moins », « 5 000 entreprises en bêta » : aucune source. À rapprocher des 217 utilisateurs de leur extension Chrome.
- **Le site lui-même.** Le lien « FAQ » du pied de page ne mène à rien, « Risk Disclosure » ouvre la politique de confidentialité, le blog et les « playbooks » sont vides, le bouton « Get started » ouvre la page de connexion et non d'inscription.

Aucun de ces points ne les a empêchés de faire 900 000 vues. La leçon est désagréable : le lancement se joue sur la promesse et la vidéo, pas sur la solidité du dossier. Mais c'est aussi notre angle d'attaque auprès d'un acheteur sérieux.

## Contre qui ils se placent

Six pages de comparaison, toutes sur le même modèle et datées de septembre 2026 : Glean, Sentra, Atlan, Jedify, Interloom, Edra. Le ton est habile : « réponse honnête : ça dépend du travail », avec une colonne « choisissez Fivo si » et une colonne « choisissez l'autre si ». Ils disent de Sentra que c'est « le produit le plus proche » ([comparatif Sentra](https://fivo.ai/compare/sentra)). Les trois arguments qu'ils répètent partout : on démarre seul sans commercial, on capte les réunions soi-même, l'IA lit des faits et non des documents entiers.
