# Passation technique de Leon : d'Amos à David

Version publique. La version complète (comptes, accès, défauts de sécurité) est un document privé dans Leon.

Date : 01/12/2026. État de `main` : `de83b979` (#289, le rêve).

À partir d'aujourd'hui, Amos s'occupe du go-to-market (deck, levée). David reprend toute la technique et tranche
seul les choix techniques. Ce document dit où en est chaque chantier codé par Amos (avec Claude Code) depuis
mi-octobre, ce qui reste, ce qui a été décidé et ce qui a raté. Il renvoie aux PR, aux plans et aux fils Leon pour
le détail.

**Sources.** Les fils de travail d'Amos dans Leon (62 lus sur 64), sa mémoire locale de Claude Code, GitHub
(`gh pr list`, état au 01/12) et `git log`. Quand un fait n'a pas pu être vérifié dans git ou sur GitHub, il est
marqué **(à vérifier)**.

**Lire un fil Leon.** Les ids de fils cités ici se lisent avec `~/.leon/bin/leon thread <id>`, mais **seulement
depuis le compte Leon d'Amos**. Un fil ne se lit que par son auteur, même pour un
manager : `thread-read.ts` filtre sur `owner_user_id` justement pour que `equipe_lit` ne l’ouvre pas. Un manager ne
retrouve que les sessions elles-mêmes, sur le site seulement (recherche, aperçu, réponse). L'accès de David aux fils d'Amos fait
l'objet d'un chantier à part (« ouvrir sa mémoire à un coéquipier », `docs/specs/2026-12-01-partage-memoire.md`).
Autre limite : l'« état » écrit de la plupart des fils est presque vide (seulement des clés), parce que presque
toutes les sessions d'Amos sont classées « externes » (voir 3.6). Le fond est dans les sessions, que
`leon search '<mots>'` retrouve.

## Sommaire

1. En une page : ce qui est en ligne, ce qui ne l'est pas
2. Infra, comptes et accès
3. Les chantiers, un par un
4. Les points ouverts, et qui les attend
5. Les décisions produit tranchées par Amos
6. La méthode qui a marché, et les règles du dépôt

## 1. En une page

**En ligne sur leonmemory.com** (Railway, déploiement automatique de `main`, migrations appliquées avant chaque
mise en ligne) :

- Le site public (anglais par défaut, français au choix), l'appli, l'onboarding `/bienvenue`, le profil, la
  suppression de compte, la double authentification, la vérification d'adresse e-mail (Resend).
- Les connecteurs (GitHub en lecture et en écriture confirmée d'un clic ; Gmail, Drive, Outlook, Teams, OneDrive,
  Notion, Linear, Trello, Fathom, WhatsApp Business, etc. ; la fin de novembre est surtout le travail de David).
- La CLI sans clone : `curl -fsSL <adresse de Leon>/install | sh`, connexion par le navigateur, mises à jour seules.
- La mémoire des sessions de code (Claude Code, Codex, Cursor, Antigravity) : capture par crochets, rangement en
  fils, sommaire au démarrage, rappel à chaque message, leçons, notes, coulisses, lecture obligée (en option).
- Le MCP distant (OAuth) pour brancher Claude, ChatGPT ou tout assistant.
- Le rêve (lot 15), depuis le 01/12 : chaque nuit à 3 h (heure de Paris), sans modèle ; première nuit le 02/12.
- Sentry côté serveur.
- La base : AWS RDS (Francfort) depuis le 18/11, après Supabase.

**Pas en ligne, ou pas fini :**

- L'extension n'est publiée sur aucun magasin. Elle marche (ChatGPT et claude.ai captés pour de vrai), mais
  s'installe à la main avec un jeton collé. Le lot 5 (« Se connecter ») est codé sur la branche
  `amos/extension-connexion` (poussée le 01/12, pas encore de PR), et porte un correctif de l'extension (section 3.3).
- La mesure T68 (la lecture obligée sert-elle ?) et la mesure T62 (le rêve sert-il ?) ne sont pas faites.
- Aucun essai réel du MCP distant dans Claude Desktop, claude.ai ou ChatGPT.
- Pas d'installeur pour non-techniciens (DMG prévu par Amos, pas fait à notre connaissance).
- Pas d'utilisateurs réels (constat d'Amos du 17/11), et pas encore de société légale (27/11).

## 2. Infra, comptes et accès

L'inventaire des comptes, des accès et des secrets est dans la version complète de ce document, privée, rangée dans
Leon.

- Le prochain numéro de migration libre est `0108` (le dernier est `0107-propositions-memoire.sql`).
- Une fusion sur `main` déploie et **applique la migration en ligne** (`railway.json`, `preDeployCommand`).

## 3. Les chantiers

### 3.1 La mémoire des sessions (lots 1 à 16, sauf 15)

**L'idée.** Les sessions des outils de code partent dans Leon par des crochets posés par `leon setup`. Le serveur
les range en « fils » (une branche ou une PR), écrit un résumé par session et un état par fil, et rend au
démarrage d'une session le sommaire des fils du dépôt. Un rappel arrive à chaque message qui touche un fil connu.
L'agent peut lire (`leon threads`, `leon thread`, `leon search`, `leon versions`, `leon lessons`) et noter
(`leon note`, et `remember` au MCP).

**État : tout est sur main sauf deux mesures.**

| Lot | Contenu | PR |
|---|---|---|
| 1, 2, 3, 7 | fiche Claude Code, dépôts d'équipe choisis par l'admin, état du dépôt, recherche bornée au dépôt | #110, #123, #129, #134 |
| 4, 5, 8, 9 | Codex, Cursor, Antigravity captent et reçoivent (David) | #142, #145, #162 |
| 6 | résumé de chaque session par le modèle | #136 |
| 12 | les fils, les versions de la mémoire, les lectures, le sommaire, les usages | #143, #144, #163 à #166 |
| 13 | rappel à chaque message, leçons, notes | #167 à #169 |
| 14 | coulisses (raisonnement, sous-agents, appels d'outils réduits) | #170 à #172, #199, #201 |
| visibilité | textes « peuvent lire », appels d'outils cherchés seulement sur demande | #173, #205 à #207 |
| 11 | la mesure de l'ancrage : **0 lecture de la mémoire sur 10 tâches**, même avec une consigne réécrite | #212 à #214 |
| 16 | la lecture obligée : dans Claude Code, un crochet arrête une fois la première modification d'une session et demande à l'agent de lire Leon ; usage `passage`, éteint par défaut | #216, #237, #239 ; dépannage #247 |

**Reste.**

- **T68**, la mesure du « cas D » : 60 passages par `claude -p`, environ 70 $. Le script et les tâches sont dans
  `docs/etudes/memoire-sessions-2026-11/essais/`, la méthode dans l'annexe 12. Si la mesure échoue, la lecture
  obligée sort de l'installation (décision D40). Amos devait la lancer cette semaine ; elle se lance hors du bac à
  sable, avec l'usage `passage` accepté.
- **T37** : un vrai passage d'un outil à l'autre, prévu avec Amos.
- Les essais réels des coulisses dans Codex et Antigravity, prévus avec Amos.
- Une question laissée sans réponse le 19/11 : dire aussi dans les textes d'accord de la CLI qu'un administrateur
  peut se nommer manager (c'est déjà dit sur le site). Amos recommandait oui.
- Défauts relevés, non traités : une requête de près de 300 caractères perd sa fin quand un menu y ajoute un filtre ;
  `leon search` ne rendait jamais une note (relevé le 24/11) **(à vérifier)**.

**Décisions en vigueur.** Ce que Leon garde n'a pas de limite ; ce qu'il pousse au démarrage tient en 8 000 octets
(plafonds de Claude Code et Codex). La mémoire est versionnée (v1, v2, v3) ; une version se restaure sur le site
seulement, aucune n'est effacée hors suppression du compte. Les gestes sur les leçons et les versions demandent une
connexion de moins d'une heure. Coulisses et notes se lisent comme la session : l'auteur, et ses managers sur le
site. Les noms de commandes et d'outils MCP sont en anglais ; les chemins HTTP, tables et usages restent en
français. Tant qu'il n'y a pas d'utilisateurs, un texte d'accord se corrige sans redemander l'accord.

**Pièges.** Les tests de `src/server/search` échouent parfois sur une base de test déjà remplie : lancer la suite
complète sur une base neuve. Tests de vitesse instables : `src/server/search/worker.db.test.ts`, `index-run`.

**Où lire.** Plans `docs/plans/2026-11-02-memoire-sessions.md` (tableau des lots) et
`docs/plans/2026-11-03-memoire-a-disposition.md` (décisions D, contrats C, tâches T) ; étude et annexes 01 à 12
dans `docs/etudes/memoire-sessions-2026-11/`. Fils : lot 14 et suites `28f6ae31-9b04-475d-8410-e0c214879d1e` ;
lot 13 `4928be10-6828-49c4-9820-fdd49bea3135` ; lots 12 et 6 `0378dc01-263a-486c-82cc-72d3e9d6b11b`,
`ddfefb97-3b45-4f34-b5e2-24fe181c30e6`, `3dc6742a-c988-473f-ad63-597b15ddd89a` ; lot 2 `70e6789c-76e3-49cc-ac90-0dcae6b623e1` ;
lot 3 `677a85df-cade-4c7b-b79c-48b7ff29827b` ; plan #122 `5c8a469a-6e48-4468-96f5-bba2328fcbc7`.

### 3.2 Le rêve (lot 15)

**État.** Fusionné et en ligne le 01/12 (#285 la capture, #289 la table, la nuit et la page ; migration 0107).
Chaque nuit à 3 h, heure de Paris, sans modèle, Leon relit la mémoire de chaque personne et propose des leçons ou
des clôtures de fils. La personne accepte ou rejette dans Réglages › Mémoire. Allumé par défaut pour tous, dix
propositions ouvertes au plus. Les règles sont dans `src/server/memory/dream-rules.ts` (commande en échec répété,
outil en échec, fil dormant depuis 14 jours, leçon sans preuve depuis 90 jours, échec disparu, reprise répétée).

**Reste.**

- Vérifier la première nuit (02/12, vers 02:00 UTC) dans les journaux Railway, en cherchant `reve.`. Une tâche
  programmée sur le Mac d'Amos devait le faire **(à vérifier)**.
- **Personne n'accepte de proposition avant la fin de T68** (une leçon acceptée changerait le bloc mesuré).
  Rejeter est permis.
- T62, la mesure « avec rêve », au plus tôt 14 jours après la mise en ligne, donc à partir du 15/12. Contre l'avis
  de l'agent, Amos a choisi de ne pas refaire la mesure « sans rêve » : on garde celle du 19/11, et T62 doit dire
  cette limite.
- Reposer le moment d'une version du rêve avec modèle.
- Un point à trancher à part : une session où un WebFetch est refusé reste « externe » (jugé sur l'appel, pas sur
  le résultat).

**Décisions d'Amos (27/11 et 29/11).** Le rêve compte aussi les sessions externes, avec la preuve marquée
« session externe ». Contre le bruit, une liste d'exclusions (lire, chercher, modifier un fichier, `git` seul,
commandes masquées) et trois fils différents. Un fil clos quitte le sommaire, la liste et le rappel, reste lisible
et se rouvre seul. Une leçon du rêve vaut pour un dépôt. Les commandes des sous-agents et des agents de workflow
entrent dans les faits sous l'accord de base. Après la relecture de #289, **tous** les constats ont été corrigés
avant la fusion, à sa demande.

**Où lire.** Plan `docs/plans/2026-11-03-memoire-a-disposition.md` (D39, C15, T58 à T62, « Décisions d'Amos du
27/11 » et « du 29/11 »). Fil `15c70a74-9787-4586-ad4c-aab4082aee49`.

### 3.3 L'extension et les magasins

**État des lots** (plan `docs/plans/2026-11-19-extension-store.md`, 7 lots) :

| Lot | État |
|---|---|
| ChatGPT réparé | fusionné, essai réel réussi (#210) |
| 1. claude.ai (nouveau protocole binaire) | fusionné, essai réel réussi (#229) |
| 2. Paquet Firefox pour Zen | fusionné (#238) ; version non listée signée par Mozilla et installée dans le Zen d'Amos le 27/11 |
| 3. Paquets des deux magasins en 1.0.0 | fusionné (#284) |
| 4. Le serveur autorise l'extension | fusionné et en ligne (#286, migration 0104, jeton de sorte `extension`) |
| 5. « Se connecter » dans l'extension | **codé, pas de PR** : branche `amos/extension-connexion`, poussée le 01/12 (9 commits, dont un premier tour de corrections de la relecture) |
| 6. Page de confidentialité et fiches | pas commencé ; David a déjà fait les pages Privacy et Terms (#249), à rapprocher **(à vérifier)** |
| 7. Le site renvoie vers les magasins | pas commencé |

Le lot 5 porte un correctif de l'extension, relevé par la revue de sécurité du 29/11 ; le détail est dans la version
privée.

**Reste.** (1) La branche est poussée depuis le 01/12. (2) Finir
la relecture, le contrôle complet (dont `pnpm ext:zip`), puis l'essai réel « W16 a » dans Chrome et Zen, la PR, et
la validation des textes. (3) Lots 6 et 7, puis l'envoi en version listée chez Google et Mozilla. (4) Le
contrôle de Mozilla signale le constructeur `Function` de Zod, même inutilisé : le retirer du paquet ou
l'expliquer aux relecteurs. (5) Arc s'arrête le 22/12/2026 ; Safari est « plus tard » (99 $ par an chez Apple).

**Décisions.** Deux magasins (Chrome Web Store, qui couvre Chrome, Brave, Edge, Opera, Vivaldi, Arc ; Mozilla,
qui couvre Firefox et Zen). Connexion par la fenêtre spéciale du navigateur (`launchWebAuthFlow`). Le jeton collé
reste tant que les versions des magasins ne sont pas publiées. Fiche publique dès le début. L'article Chrome est en
brouillon. Ne jamais promettre dans une fiche un site que l'extension ne capte pas.

**Pièges.** Après une mise à jour, l'extension doit être rechargée (bouton ↻ dans `chrome://extensions`) : le
premier essai de claude.ai a échoué en silence pour cette raison. Un long workflow s'est arrêté parce que le Mac
s'était mis en veille capot fermé. Une capture ne se tient pour acquise qu'après un essai réel dans un navigateur.

**Où lire.** Fil `28f6ae31-9b04-475d-8410-e0c214879d1e` (ChatGPT, claude.ai, lots 2 à 4) et
`82932925-de71-498b-b4ab-06989df651a8` (lot 5).

### 3.4 La CLI sans clone

**État.** Sur main et en ligne : étude et plan (#115), décisions (#120), le code en une PR (#124), la page
`/documentation` et le bouton « Je demande à Claude » (#125 à #128), le test EPIPE réparé (#240).

**Reste.** Essayer la connexion depuis Safari et Firefox ; vérifier la signature GPG de `SHASUMS256.txt` de Node ;
le DMG pour non-techniciens (à décider s'il se fait).

**Décisions.** Une commande sans secret ; Node officiel posé dans `~/.leon` ; connexion par renvoi vers
`127.0.0.1` ; Linux glibc accepté (pas musl) ; pas de signature hors de Railway en v1. Amos, le 04/11 : un
utilisateur non technique ne doit jamais ouvrir de terminal ; la commande `curl | sh` reste en attendant, et
l'équipe installe chez les clients.

**Où lire.** `docs/etudes/cli-sans-clone-2026-11/`, `docs/plans/2026-11-03-cli-sans-clone.md`. Fils
`5dcb01d3-0254-4406-9401-8dbf432fa59c`, `ca315baa-6021-46e3-b3c6-9f149cbeb456`, `27ba28b4-1904-4dc5-b093-1841e2f3c632`,
`ec4fec31-ce5a-4732-8110-af99f6ce88f4`.

### 3.5 Le MCP distant

**État.** Étude et plan (#121), code fusionné (#130). Serveur d'autorisation OAuth écrit dans Leon, jetons
`leon_` rangés par sorte (manuel, ordinateur, assistant, et depuis #286 extension), accès d'une heure renouvelé,
détection du rejeu des jetons de renouvellement. `BETTER_AUTH_URL` vérifié en prod.

**Reste.** Les essais réels : Claude Desktop, puis claude.ai et ChatGPT (M07). Guide :
`docs/guides/mcp-distant-essais.md`.

**Décisions.** Les jetons « assistant » sont refusés sur `/ingest` exprès. `leon chat` abandonné ; #56 fermée.

**Où lire.** `docs/plans/2026-11-03-mcp-distant.md`, `docs/etudes/mcp-distant-2026-11/`. Fils
`0c4c0df4-88a1-45b6-840d-6a37235ebd3e`, `2ffe0ca0-7e51-4baa-9f9f-73d92f2f4099`.

### 3.6 Le signal « externe » et les agents de workflow

**De quoi il s'agit.** Une session qui a touché du contenu extérieur (web, `gh`, message d'une autre session) est
« externe » : Leon s'en méfie quand il écrit l'état des fils, contre l'injection de consignes (règle dans
`src/capture/session-facts.ts`). Mesure du 20/11 : 68 sessions menées sur 71 étaient externes, d'où des états
de fils pauvres.

**État.** Fusionnées le 27/11 : #227 (les outils de l'app de bureau comptent comme locaux), #230 (deux accusés
de Claude Code locaux), #228 (agents de workflow : les sessions `sdk-py` sans tour humain écartées par la CLI ;
`Workflow` jugé par les agents de son run). Codex a relu #228 à son ouverture sans remarque ; les deux commits
suivants (fusion de main, plan) n'ont pas été relus par Codex.

**Décisions.** `SendMessage` reste externe (la réponse d'une autre session entre sans contrôle). `gh` en lecture
reste externe.

**Où lire.** Annexe 12 et plan mémoire. Fils `8804d5a1-6fa0-4d16-9cf0-e41b2f8bb275`, `1d674cc2-c165-4735-bc12-7e5edbe8bc4b`.

### 3.7 Les connecteurs (GitHub, Gmail, Outlook et les autres)

**Part d'Amos, sur main.** Connecteurs v1 (#18 à #20, fusionnés par David dans #27) : le socle, une quarantaine
d'outils, le bouton OAuth partout où l'éditeur ne vérifie pas, la clé collée en secours. GitHub « accès complet » :
lecture du code, des commits, des PR et de la CI ; 14 actions confirmées d'un clic (#58, #74, #76, #77, #79, #88 à
#92, #94). GitLab et Sentry dans le filtre Dev (#95). Le 28/10, Amos a préparé l'appli Outlook de prod, variables
posées par David **(à vérifier)**.

**Gmail et Outlook depuis fin novembre : travail de David** (appli Google de Leon #253, une seule appli Microsoft
#265, alertes immédiates #273 et #287, mails supprimés oubliés #290, #292, #294). Rien n'y reste côté Amos.

**Décisions d'Amos sur GitHub (27/10).** Même niveau de droits que le connecteur GitHub de Claude, fusion et
approbation comprises, toujours après un clic de confirmation dans Leon. L'admin choisit les dépôts partagés.
Une écriture se fait avec le compte GitHub de qui la demande, jamais de qui a branché le dépôt.

**À vérifier.** Le fournisseur de vecteurs a été laissé « à définir par Amos et David » le 19/10 ; la prod tourne
sur voyage (mesuré le 17/11). Deux défauts anciens, peut-être réglés depuis : l'index plein texte inutilisé sous la
sécurité par ligne (relevé le 20/10) ; un run qui reste `queued` si la mise en file échoue après l'ingest
(remarque de Codex sur #7).

**Où lire.** `docs/plans/2026-10-15-connecteurs*.md`, `docs/specs/2026-10-26-github-acces-complet.md`,
`docs/guides/applis-oauth.md`. Fils `e789d4d2-6c0e-4932-9c7f-14ec6a8c9e3f`, `0b3c1cbf-7c9c-4a85-a4fe-db23194ce9fc`,
`cc29789e-0cf2-4589-953d-36aee495a021`.

### 3.8 L'onboarding

**État.** Lots 1 à 5 sur main (#109, #111, #112, #113), plus #114 (`pg_temp` en dernier dans le `search_path`
des fonctions `security definer`, migration 0046) et #131 de David.

**Reste.** Essayer en prod le retour de l'installation GitHub (le `state` rendu à la Setup URL). Le manager fixé
dans l'invitation : sans doute couvert par #185 de David **(à vérifier)**. Les droits par niveau (protéger un
document sensible) : jamais faits **(à vérifier)**.

**Décisions.** `/bienvenue` en 3 étapes (Vous, Vos outils, Collaborateurs), 2 pour un invité ; poste et niveau
fixés par l'admin dans le lien d'invitation ; « Service / Department » plutôt qu'« équipe ».

**Où lire.** `docs/specs/2026-10-28-onboarding.md` et sa maquette, `docs/plans/2026-1*-onboarding-*.md`. Fil
`c2afec96-9dc6-4ca6-bcce-2151ee1a89ab`.

### 3.9 Profil, sécurité du compte, suppression

**État.** Sur main : mot de passe oublié et double authentification (#57), onglet Profil (#80), « À propos de
vous », lu par le point du matin seulement (#83), changer de mot de passe (#93), photos et avatars (#175, #189).
La suppression de compte d'Amos (#102) a été reprise telle quelle par David dans #103, puis complétée (#257).

**Reste.** Changer d'adresse e-mail (lot 3, jamais fait ; les anciennes adresses restent « les siennes ») ; voir et
fermer ses sessions ouvertes.

**Décision d'Amos.** La donnée d'un employé appartient à la société : un membre qui part disparaît, ses données
restent avec la même visibilité, sous son nom suivi de « ancien membre ». Seul le propriétaire supprime
l'organisation entière. Ne jamais effacer la ligne `user` d'un membre qui part (cascade sur ses sources).

**Où lire.** `docs/specs/2026-10-28-supprimer-son-compte.md`. Fil `112514ef-dbfb-4f14-8922-136937c0709e`.

### 3.10 Vérification d'adresse et Resend

**État.** #119 fusionnée et vérifiée de bout en bout en prod le 04/11 : adresse à vérifier avant toute connexion,
pas de connexion automatique au clic du lien, « Mot de passe oublié » actif. Domaine `leonmemory.com` vérifié chez
Resend. Les variables de prod ne se lisent pas par le MCP Railway : se fier aux journaux. Fil
`0121017d-1f36-4ca2-8da1-d9b3b72c289c`.

### 3.11 Sentry

**État.** #141 (serveur seulement, aucun SDK navigateur ni Session Replay, à cause des conversations privées ;
messages d'erreur masqués, jetons retirés des adresses), puis #196 (mise à jour de next, hono et Sentry). Version
déployée le 06/11. Au 09/11, seules deux alertes de performance (requêtes N+1 dans `process connector-sync`).

**Reste.** Attendre une vraie erreur de prod, sans en provoquer. Regarder les deux N+1 **(à vérifier : traités ?)**.

**Pièges.** Les réglages par défaut du SDK 11 collectent tout (corps, paramètres SQL, arguments de jobs) : chaque
catégorie est coupée explicitement. Un déploiement lancé par GitHub n'applique pas les variables Railway « en
attente » : il faut cliquer « Deploy » dans Railway. Fils `41426280-2cb6-4b5b-a447-9c4ed1fe0c2e`,
`c520c274-2a82-4e7c-864d-0c256ff5298f`.

### 3.12 La base : pg-boss, puis de Supabase à RDS

**État.** Supabase (offre gratuite) a dépassé son quota de trafic sortant en novembre. La cause : pg-boss
interrogeait la base en continu (environ 18 fois par seconde). #198 (17-18/11) passe au réveil par Postgres
(LISTEN/NOTIFY) : mesuré à 1,1 interrogation par seconde après la mise en ligne. Amos a ensuite choisi AWS
(l'agent conseillait Supabase en Pro) ; David a préparé la bascule vers RDS (#200, le 18/11).

**Reste.** Supprimer l'ancien projet Supabase. Faire une fois l'exercice de restauration RDS.

**Où lire.** `docs/etudes/supabase-vers-rds-2026-11/` (analyse, marche à suivre). Fils
`1c048524-e82f-4b5e-bb66-a9d44adcf9de`, `f94cf9b5-1540-46c5-a235-bd830ed4e404`, `80589950-988e-45eb-98c4-ab9aad47641c`.

### 3.13 L'anglais, le site et l'interface

**État.** Anglais langue de base (#78), interface traduite (#55), textes du site réécrits (#97). Petites retouches
d'Amos (#72, #73, #75 jeu d'arcade sur le schéma des connexions, #96, #176, #186, #187, #191). Le design en vigueur
est la refonte « Papier » de David (#174). La maquette « Verre + signal » (#32, #34) est dépassée.

**Décisions.** Tout nouveau texte d'interface va dans `messages/en.json` et `messages/fr.json`, jamais en dur. Le
modèle répond dans la langue de la personne. Restent en français exprès : les balises `<source>`, `<tour>`,
`<point-du-matin>`, les prompts internes, les noms de paramètres MCP. Fils `43d1d535-6a04-40fb-a9a6-3f2309e9889d`,
`253b9372-9fe6-421c-9e51-be86fd41e569`.

### 3.14 Documents

**État.** Ajouter des fichiers (#54), logo du format (#73), un dossier entier, code compris (#101).

**Reste, laissé à décider.** Lire le `.gitignore` du dossier ajouté ; une confirmation avant « Supprimer le
dossier » ; la phrase « visible de l'équipe », ajoutée sans l'accord d'Amos. Le vrai glisser-déposer depuis le
Finder n'a jamais été essayé. Fil `e78573a8-15c6-4a52-b26d-785783c06100`.

### 3.15 Études et chantiers anciens

- **Tâches façon Linear + Notion** : étude fusionnée (#12, base de code Kaneo, licence MIT ; règle : jamais le source
  d'un projet AGPL dans une session d'agent). Le jet v1 (#21, brouillon, 35 commits du 16/10) n'a jamais été repris
  sur main. Fil `f3d46a5b-d377-4680-94de-2e239ed02fe0`.
- **Leon sur le cloud du client** : étude ouverte (#24), jamais relue. Fil `95a01c15-9133-4922-a53f-e2c49743d859`.
- **Deuxième jet « façon Glean »** : lots A et B (#27), lot C (#28) sur main. La suite du plan
  `docs/plans/2026-10-19-deuxieme-jet.md` (lot D et après) **(à vérifier : absorbée par les chantiers suivants ?)**.
  Fil `3ee0de5b-e117-40e7-9998-656f055bef74`.
- **Synchro des assistants (28-29/10)** : 29 commits sur une branche locale jamais poussée
  (`claude/cloud-code-conversation-sync-cf0b27`), remplacée par la mémoire des sessions et la CLI sans clone
  **(à vérifier)**. Fil `d692af20-d3ed-4f06-9f9a-c3d69fc6a823`.
- **Connexion sociale (Google, Microsoft, GitHub)** : codée par Amos sur une branche locale le 28/10, puis faite par
  David (#148, #149) **(à vérifier que rien ne manque)**. Fil `458e6add-7f8d-4ddf-a8f3-1639ecfbfb6c`.

## 4. Les points ouverts, et qui les attend

| Point | Qui | Où |
|---|---|---|
| Finir le lot 5 : relecture, tests, essai réel, PR | David | plan de l'extension |
| Accès de David aux fils d'Amos : (A) l'inviter dans l'organisation d'Amos et le nommer son manager (lecture sur le site) ; (B) ce document ; (C) une fonction « partager ses fils » | Amos propose, David décide pour C | section « Lire un fil » |
| T68 (environ 70 $), puis seulement ensuite accepter des propositions du rêve | David (ou Amos, à décider) | 3.1, 3.2 |
| T62 à partir du 15/12 ; version du rêve avec modèle | David | 3.2 |
| T37 et les essais réels des coulisses dans Codex et Antigravity | David | 3.1 |
| Essais réels du MCP distant (Desktop, claude.ai, ChatGPT) | David | 3.5 |
| Publication des deux magasins (lots 6 et 7) : nom d'éditeur, page de confidentialité, compte de test pour Google | David, avec Amos | 3.3 |
| Créer la société : la déclaration « commerçant », les textes juridiques et l'éditeur affiché en dépendent | Amos (son conseil) | section 5 |
| Relecture juridique du texte « qui peut lire vos conversations » avant de vendre | Amos | section 5 |
| Supprimer l'ancien projet Supabase | David | 3.12 |
| Textes d'accord de la CLI : « un administrateur peut se nommer manager » | David | 3.1 |
| Documents : `.gitignore`, confirmation, phrase | David | 3.14 |
| Profil : changer d'e-mail, voir et fermer ses sessions | David | 3.9 |
| DMG pour non-techniciens | Amos ou abandon | 3.4 |

**Vieilles PR ouvertes.**

- D'Amos, toutes à fermer ou reprendre par David :
  - #21 Tâches v1 (brouillon, très en retard sur main) : à fermer, sauf reprise du sujet.
  - #24 étude cloud client : à relire ou fermer.
  - #33 base partagée Supabase : dépassée depuis RDS, à fermer.
- De David, à trier par lui : #15, #22, #23, #47, #50, #51, #65 à #68, #70, #71, #106, #107, #108, #132, #217, #218,
  #241. Remarques d'Amos : #106 (passation entre agents) et #108 (spec contexte dev) portent des questions restées pour
  David (QD2, QD3, QD13 du plan mémoire) et touchent le même sujet que le lot 15 ; #66 semble remplacée par #256, et
  #67, #68, #50, #51 (Pipedream) par le passage à l'appli Google (#253) **(à vérifier)**.

**Branches locales d'Amos jamais poussées, avec des commits uniques** (sur son Mac) :
`amos/sessions-app-locales` (1 commit du 03/11, sans doute
remplacé par #227), `amos/github-context-actions`, `amos/auth-password-2fa-settings`, `amos/mise-en-ligne` (plan
Vercel et Fly abandonné pour Railway), `claude/cloud-code-conversation-sync-cf0b27`. Les quarante worktrees locaux
sont pour la plupart terminés.

## 5. Les décisions produit tranchées par Amos

- **Qui lit une conversation IA (28/10, étendu le 17/11).** L'auteur, ses managers en remontant (N+1, N+2…) et,
  s'il est manager de la personne, un administrateur. Les égaux non ; un subordonné ne lit pas son manager. Cela
  vaut pour les sessions de code et pour ChatGPT et claude.ai. Le 17/11, Amos a confirmé que les managers lisent aussi
  les mails, le Drive et le Slack non partagés, et ce qui est partagé avec un groupe. Dans le code, cette lecture se
  fait sur le site seulement, jamais par la CLI ni le MCP. Restent à l'auteur seul : ses discussions avec Leon, ses
  leçons, les versions de sa mémoire, son calendrier. Ce choix renverse la description produit de #22 et devra être
  relu par un juriste avant de vendre.
- **Anglais langue de base (27/10).** Produit entièrement en anglais quand l'anglais est choisi, « aucun reste en
  dur » ; un anglais clair et technique.
- **Pas encore d'utilisateurs (17/11).** Corriger un texte d'accord, monter sa version, sans en faire une question.
  Dès qu'un client ou un pilote arrive, redemander avant de toucher un texte déjà accepté.
- **Pas encore de société (27/11).** Ne jamais écrire un nom légal, une adresse de siège ou un numéro d'entreprise ;
  ne rien remplir « au nom de la société ».
- **La donnée d'un employé appartient à la société** (suppression de compte, 3.9).
- **GitHub : parité avec Claude**, fusion comprise, après confirmation (3.7).
- **Mémoire.** Une mémoire unifiée doit être lue, d'où la lecture obligée (« si elle n'est pas lue, quel
  intérêt ? », 20/11) ; versions gardées ; le rêve d'abord par règles, sans modèle.
- **Hébergement.** Chez nous seulement pour l'instant ; le cloud du client est une étude à part (#24).
- **Extension.** Deux magasins, fiche publique, jeton collé gardé jusqu'à la publication, Safari plus tard.

## 6. La méthode qui a marché, et les règles du dépôt

**La méthode d'Amos avec Claude Code.**

- Une session principale **orchestre** et confie le travail à des sous-agents, souvent par workflow : Opus pour le
  plan, la conception, la sécurité et le délicat ; Sonnet pour le simple et le mécanique ; jamais Haiku. Fixer le
  modèle de chaque agent, sinon il hérite du plus cher.
- Plan d'abord, relu par des agents, puis code tâche par tâche. Après chaque tâche : un validateur, l'audit
  `/auditing-runtime-contracts` et `/security-review`, puis les corrections. Une relecture finale sous plusieurs
  angles, chaque constat soumis à un réfutateur.
- **Corriger tous les constats**, ou poser la question. Ne pas ranger seul un constat en « limite connue ».
- Les choix de produit se posent en **questionnaire à choix**, avec un exemple concret par question.
- **Une PR par morceau du plan**, sans sous-découpage (4a, 4b…) et **sans empiler les PR** : deux PR empilées sont
  parties dans la mauvaise branche (#77, puis #91 ; il a fallu #79 et #92).
- Une base de test à part par branche (`leon_test_<sujet>`), et la suite complète sur une base neuve avant d'ouvrir.
- Un **essai réel de bout en bout** avant de fusionner (vrai crochet, vrai navigateur, vrai serveur local), puis le
  suivi du déploiement et de la migration en ligne.
- Code simple, monolithe, pas de sur-ingénierie. Un bilan complet à la fin de chaque workflow.

**Pièges d'outils constatés.**

- Envoyer un message à un agent de workflow **en cours** le dédouble : deux copies écrivent dans le même worktree.
  Attendre sa fin, ou arrêter le workflow et le reprendre (`resumeFromRunId`).
- Le Mac en veille capot fermé coupe un long workflow, même avec une demande de rester éveillé.
- Le scratchpad d'une session peut être vidé (redémarrage) : rien d'utile ne doit y rester.
- `pnpm build` dans un worktree sans `.env.local` demande les variables de la CI (voir `tests.yml`).
- Codex ne relit qu'à l'ouverture d'une PR ou sur `@codex review`, et son quota s'épuise vite.

**Les règles de `CLAUDE.md` (inchangées, à relire dans le fichier).** `main` seule source de vérité, tout passe par
une PR ; le clone principal est un miroir (`git pull --ff-only`) ; une tâche, une branche `<prenom>/<sujet>`, un
worktree ; `git rebase origin/main` avant de pousser, `--force-with-lease` sur sa branche seulement ; fusion en
squash ; noms de fichiers en ASCII, pas de `git stash` nu, pas de secret, pas de `git add -A` à l'aveugle. Dans les
faits, les documents vont aussi dans `docs/specs/`, `docs/plans/` et `docs/guides/`.

**Une règle à revoir.** `CLAUDE.md` dit que « c'est l'autre qui relit et approuve ». Amos a souvent fusionné seul sur
ses chantiers (mémoire, CLI, MCP, rêve), par décision écrite dans les PR. Avec David seul à la technique, il lui
revient de dire comment une PR est relue désormais (relecture par agents, Codex, ou autre).
