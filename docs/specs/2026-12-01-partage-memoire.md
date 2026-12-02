# Ouvrir sa mémoire à un coéquipier

Design du 01/12/2026. Demandé par Amos ; à relire par David.

## Pourquoi

Amos passe au go-to-market, et David reprend toute la technique. Amos a codé l'essentiel de Leon avec Claude Code depuis le 12/10. Ce travail est rangé dans son compte Leon : 410 sessions, 100 fils, ses conversations ChatGPT et claude.ai. Mais personne d'autre ne peut le lire.

- Un égal ne voit jamais les conversations IA d'un autre. C'est la règle tranchée par Amos le 28/10.
- Un manager les voit, mais seulement sur le site (0057).
- Les lectures des fils ne rendent que ceux du lecteur : la liste des fils, `leon thread`, le bloc de début de session, le rappel et le MCP.

Amos veut que David, et les agents de David, aient tout ce contexte. Il ne veut pas d'une exception codée pour eux deux, mais d'une vraie fonction : **une personne décide d'ouvrir ce qu'elle veut de sa mémoire à un coéquipier ou à un groupe, et peut le refermer.** Amos et David en seront les premiers utilisateurs. La fonction élargit la règle du 28/10 : un égal peut voir, si l'auteur le décide.

## Ce que l'utilisateur voit

Dans **Réglages**, un nouvel onglet **Partage** :

```
Ce que j'ouvre                                   À qui
─────────────────────────────────────────────────────────────────
Mes fils de code · github.com/davsperling/leon  David            [Refermer]
Mes conversations IA (ChatGPT, claude.ai…)       David            [Refermer]
Mes documents                                    David            [Refermer]
                                                 [+ Ouvrir autre chose]
```

- **Ouvrir**, c'est choisir trois choses :
  - une famille : fils de code, conversations IA, documents, ou une des familles d'outils (Dev, Réunions, Projet, CRM, Support, Mails, chat et agenda) ;
  - pour les fils de code, un dépôt ;
  - une personne ou un groupe de l'organisation.
- **Refermer** retire l'accès à la requête suivante.
- L'écran rappelle en une phrase que celui qui reçoit lit tout ce qui est ouvert, partout dans Leon (le site, ses agents, la CLI), sans pouvoir rien modifier.
- Sous chaque destinataire, **« Ce que David a lu »** : les dernières lectures (date, titre du fil ou de la source). Amos l'a voulu le 01/12 : celui qui ouvre voit ce qu'on lit chez lui.

Côté de celui qui reçoit :

- **Au début d'une session de code**, le bloc liste ses fils sur le dépôt, puis une ligne par fil qui lui est ouvert, avec le nom de l'auteur (« Fils ouverts par Amos »). Sans fil à lui sur le dépôt, il garde ses dernières sessions, puis les fils ouverts.
- **`leon thread <id>`, `leon threads`, `leon search`, le rappel et les outils du MCP** lisent ces fils et ces sessions comme les siens, avec le nom de l'auteur.
- **Sur le site**, la recherche et les réponses trouvent ce qui est ouvert. La règle de lecture en base suffit.

Pour Amos, cela donne : fils de code du dépôt `github.com/davsperling/leon`, conversations IA et documents, ouverts à David. **Ses mails restent fermés.** Ses deux boîtes reliées sont des boîtes perso (Hotmail, Gmail), et Amos l'a tranché le 01/12.

Teams et Teams Chat ne s'ouvrent jamais : une conversation Teams n'existe qu'une fois dans l'organisation et garde les droits de ses membres (0097), son « auteur » n'est que celui qui l'a relevée la première.

## Objectifs

- David lit, au début de ses sessions et à la demande, les fils, sessions, notes d'agent et états de fil d'Amos sur Leon.
- Chacun ouvre ce qu'il veut, famille par famille, dépôt par dépôt pour le code, à une personne ou à un groupe, et peut refermer.
- Ce qui n'est pas ouvert reste fermé **en base**, pas seulement dans le code de l'application.

## Non-objectifs

- Déplacer les 75 sessions de David de son organisation « SPERLING » vers « Leon ». C'est un autre chantier.
- Partager d'office, comme le faisait la #107. Rien n'est ouvert sans un geste de l'auteur.
- Écrire chez l'autre. Celui qui reçoit ne peut ni noter dans un fil ouvert, ni le corriger, ni le supprimer, ni ajouter un tour à une session ouverte, ni créer une source au nom de l'auteur : la base le refuse (règles restrictives d'insertion).
- Ouvrir ce qui reste à l'auteur seul : ses discussions avec Leon, ses leçons, sa fiche « About you », son calendrier de la semaine, les versions de sa mémoire personnelle.

## Anti-objectifs (échecs même si « ça marche »)

- Un mail, ou tout autre élément d'une famille non ouverte, lisible par celui qui reçoit, même par une requête mal écrite.
- Celui qui reçoit peut modifier ou supprimer une ligne de l'auteur.
- Un fil refermé reste lisible, même une minute.
- Un manager perd ce qu'il lit aujourd'hui, ou en gagne.
- Un contenu d'une famille fermée qui entre dans une ligne ouverte par un champ dérivé : les mots-clés d'un fil, l'état d'un fil écrit par le modèle.

**Accepté par Amos le 01/12.**

- Ce qui est recopié suit l'endroit où il est écrit. Aucun tri fiable n'est possible.
  - Le texte d'un mail que l'auteur a lui-même recopié dans une session ou une conversation ouverte se lit avec elle. Les boîtes mail restent fermées.
  - Un mail que l'agent de l'auteur a lu par Leon et cité dans une session se lit avec la session ouverte : ses tours, pas l'état du fil, qui reste fermé dès qu'une de ses entrées l'est.
  - Ce que l'agent du destinataire résume dans sa propre session, après avoir lu chez l'auteur, devient au destinataire : son manager, et ceux à qui il ouvre ses fils, le liront.
- Les pages publiques sont mises à jour : la politique de confidentialité et les textes du site qui disent qui lit. Seule la phrase sur qui lit change, sans nom de société ni mention légale.

## Contraintes

- **Les deux personnes doivent être dans la même organisation.** Tout se lit sous `app.tenant`. David rejoint donc l'organisation « Leon » d'Amos, par l'invitation de la page Équipe.
  - Le jeton de la CLI prend l'organisation active du site au moment du clic sur « Autoriser » (`computer/authorize/actions.ts:28-38`), et un jeton ne vaut que pour une organisation (`api-tokens.ts:292`).
  - Une fois reconnecté à « Leon », David y envoie aussi ses nouvelles captures. Ses 75 sessions passées restent dans « SPERLING ».
  - **Accepté par Amos le 01/12** : « Leon » devient l'organisation de vous deux.
- **La règle de base, `tenant_acl`, vaut pour toutes les commandes** (0003, 0011). Une clé ajoutée aux `principals` donnerait donc aussi l'écriture. L'accès ouvert ne doit pas passer par là.
- **Plusieurs fonctions réécrivent l'`acl` entière** et effaceraient une clé glissée dedans :
  - `partager_document` (0055) et `partager_connexion` (0056) ;
  - `aligner_sources_github` (0048), relancée à chaque relève GitHub ;
  - `recopier_acl_mes_sources` (0059) ;
  - `aligner_lieu` et `relever_source_lieu` (0097).

  Des écrans lisent aussi la forme de l'`acl` : `documents.ts:278-280` y prend `acl[2]` pour un groupe, et `citation-sources.ts:25-27` en tire l'étiquette « moi ».
- **Les tours, les passages et les vecteurs n'ont ni `kind` ni projet.** Une règle qui filtrerait par famille sur ces tables devrait faire des jointures, sur le chemin de la recherche.
- **Des champs dérivés recopient d'autres sources dans un fil.**
  - `metadata.mots_cles` prend les mots du titre de chaque source reliée, mails compris (`thread-links.ts:109`, `:272-277`).
  - L'état écrit par le modèle condense les sources reliées et lues (`thread-state.ts:129-170`, `thread-state-worker.ts:402-408`).
  - Mesuré en prod le 01/12 : Amos a 40 états écrits par le modèle, sur 11 fils. Avec la règle exacte (chaque entrée lisible de l'équipe ou portant la même clé `code`), 10 restent fermés au destinataire.
- **Les lectures des fils filtrent `owner_user_id = moi`.** C'est voulu : `equipe_lit` (0057) ouvrirait sinon les fils d'un subordonné à son manager. L'élargissement ne doit rien ouvrir aux managers.
- **Des travaux de fond tournent sous le contexte de chaque membre** : la liaison (`thread-links.ts:388-404`) et le point du matin (`briefing/gather.ts:283-297`). S'ils voyaient ce qui est ouvert, le contenu d'Amos se rangerait dans les fils de David, et le manager de David le lirait.
- **`read_log` est une écriture** (`read-log.ts:60-80`). Elle recopie l'`acl` de la source lue, et `tenant_acl` refuserait une ligne qui ne porte pas le lecteur.
- **`read_log` nourrit les états du lecteur** : `sources_lues_pendant` (0064, 0066) fait entrer dans l'état d'un fil les sources lues pendant ses sessions. Une lecture chez l'auteur y entrerait.
- **Ouvrir réécrit beaucoup de lignes** : environ 500 sources et 97 000 passages privés pour Amos, toutes familles. Une seule transaction, sous un verrou que les captures attendent, les bloquerait le temps de l'ouverture.

## Approches

1. **Une clé de partage par famille (retenue).** Chaque ligne de l'auteur porte, dans une **colonne à part `cle_partage`**, la clé `(auteur, famille[, dépôt])` de sa famille. Ouvrir, c'est donner cette clé à une personne ou à un groupe. Une règle en lecture seule, `partage_lit`, sur le modèle d'`equipe_lit`, laisse passer `cle_partage = any(app_partages())`.
   - Refermer prend effet tout de suite, et les nouvelles lignes sont incluses d'elles-mêmes.
   - La famille se décide en base, puisque la clé est dans la ligne.
   - Aucune écriture n'est possible : la règle ne vaut que pour `select`, et deux règles restrictives ferment l'ajout d'un tour ou d'une source au nom de l'auteur, que `tenant_acl` laisserait passer.
   - Les règles existantes ne changent pas.
   - La première version mettait la clé dans l'`acl`. La relecture du 01/12 a montré que six fonctions la réécrivent en entier : la colonne à part les laisse intactes. **(choix de Claude)**
2. **Réécrire les droits ligne à ligne, comme la #107.** Ouvrir ajoute le destinataire dans l'`acl` de chaque ligne, sur cinq tables, et refermer le retire.
   - Une réécriture lourde à chaque changement : environ 15 000 lignes pour Amos.
   - Une course possible avec la capture.
   - L'écriture serait ouverte par `tenant_acl`.
   - Écartée.
3. **Une règle « je lis ce que X m'a ouvert », comme les managers.** C'est la plus simple.
   - Mais les tours, les passages et les vecteurs ne savent pas de quelle famille ils viennent.
   - La protection des mails ne tiendrait qu'au code de l'application.
   - Écartée par Amos le 01/12 : « tout sauf les mails » doit tenir.

## Conception

### Données (migration 0109)

- **`cles_partage`** `(id, tenant_id, owner_user_id, famille, projet null)`, une seule par `(tenant_id, owner_user_id, famille, projet)`, un projet nul comptant comme une valeur.
  - `famille` : `code`, `conversations`, `documents`, ou une des familles d'outils de `src/lib/providers.ts`.
  - `projet` n'est rempli que pour `code`, avec la clé de projet `github.com/<propriétaire>/<dépôt>`.
  - Une clé est créée au premier geste « Ouvrir », jamais d'office.
- **`partages`** `(cle_id, destinataire, ouvert_par, cree_le)`.
  - `destinataire` est l'identifiant d'un membre actif de l'organisation, autre que l'auteur, ou d'un groupe (`groupes`).
  - Seul l'auteur de la clé écrit et supprime ses lignes, contrôle fait en base.
  - Lecture : l'auteur, et le destinataire pour savoir ce qu'on lui a ouvert.
  - Un partage tombe avec son groupe supprimé, avec le compte supprimé de son destinataire, et ne vaut plus rien quand son auteur n'est plus membre actif.
- **La colonne `cle_partage uuid null`** (référence à `cles_partage`) sur `sources`, `turns`, `passages`, `passage_vectors` et `versions_memoire`. L'`acl` ne change pas, ni sa contrainte sur `versions_memoire`.
  - Le plan mesure le tamponnage des vecteurs sur le volume d'Amos. S'il dépasse 10 secondes pour une grosse famille, `passage_vectors` n'a pas de colonne : sa règle lit la clé de son passage.
- **`read_log.par_partage boolean`** : vrai pour une lecture faite par un partage (voir « Ce qu'on lit chez l'auteur »).
- **`app_partages()`** : les clés ouvertes à l'un des `principals` courants, la personne ou ses groupes. Elle est posée dans `app.partages` **seulement quand le contexte porte le drapeau `partages`**, comme `equipe` pose `app.vus` (`with-tenant.ts`). Sans drapeau, elle est vide. **(choix de Claude)**
  - Le drapeau est posé par les lectures faites pour une personne : le site (recherche, aperçu, réponse), les routes de lecture de la CLI, les outils de lecture du MCP, le bloc de début de session et le rappel.
  - Il n'est jamais posé par un travail de fond (liaison, rangement, état des fils, point du matin, rêve, indexation). Ainsi rien de ce qui est ouvert ne se range dans les fils ni dans la mémoire de celui qui reçoit, et son manager n'en gagne rien.
  - Un test de contrat liste les endroits du code qui posent le drapeau.
- **`partage_lit`** : `for select using (tenant_id = app_tenant() and cle_partage = any(app_partages()))`, sur les cinq tables.
- **Deux règles restrictives d'insertion** : une source s'écrit au nom de son auteur seulement (`owner_user_id = app_user()`), et un tour seulement dans une source que l'écrivain voit par son accès (`acl && app_principals()`), jamais par un partage. Une troisième sur `read_log` : une lecture se note au nom du lecteur.

### Ce qui porte la clé

Une ligne de l'auteur reçoit la clé de sa famille **si cette clé existe**, qu'elle soit privée, partagée par lui à un groupe ou d'équipe. La clé se pose en base, par des déclencheurs : aucun chemin d'écriture de l'application ne la choisit, et une valeur écrite par l'application est recalculée ou refusée.

- **À l'ouverture**, trois transactions, pour ne jamais bloquer les captures plus de quelques instants :
  1. `creer_cle_partage(famille, projet, destinataire)` vérifie le destinataire, prend le **verrou consultatif dédié au partage**, par auteur, en exclusif et deux secondes au plus, et crée la clé si elle manque. **(choix de Claude : un verrou à part de celui du rangement)**
  2. `tamponner_cle(cle, lot)` pose la clé sur les lignes de l'auteur de cette famille qui ne l'ont pas encore, par lots de sources prises dans l'ordre des id, chacun sa transaction, sans verrou consultatif. Elle est relancée à chaque « Ouvrir », même si la clé existait : un passage interrompu se répare.
  3. `donner_partage(cle, destinataire)` écrit la ligne de `partages`, en dernier : rien n'est lisible avant que tout soit tamponné.

  Un interblocage ou un verrou trop long fait reprendre l'étape, trois fois au plus. Refermer supprime le partage et laisse la clé : sans partage, une clé ne donne rien.
- **À la capture et à l'ingestion**, chaque ligne écrite reçoit la clé, quel que soit le chemin (le plan inventorie tous les `insert` des cinq tables) :
  - une source la calcule sous le verrou consultatif de son auteur, partagé : une clé créée en même temps attend la fin de l'écriture, ou est déjà validée et lue ;
  - un tour la recopie de sa source en verrouillant la source en écriture (`for no key update`) : deux captures d'une même session passent l'une après l'autre au lieu de s'interbloquer ;
  - un passage et un vecteur la recopient de leur source sous son verrou partagé, comme l'`acl` aujourd'hui (`lockSources`) ;
  - une version verrouille son fil et ses entrées avant de calculer la sienne.

  Les écritures de session (`ingestTurns`, `recordFacts`, `recordBackstage`), idempotentes, reprennent sur un interblocage ou un échec de sérialisation ; la liaison et le retrait d'accord reprennent sur un interblocage.
- **Quand une session change de dépôt**, sa clé suit : `recordProject` (`ingest-turns.ts:123-135`), qui fait aussi passer une session d'une clé `dossier:` à `github.com/…`, repose la clé du nouveau dépôt sur la source et ses lignes, ou l'efface s'il n'y en a pas. Sinon, une session resterait lisible pour un dépôt qu'elle a quitté. **(choix de Claude)**
- **Les champs dérivés ne font pas sortir une famille fermée.** **(choix de Claude)**
  - **Version d'un fil.** Elle ne reçoit la clé du fil que si toutes ses `entrees` sont lisibles de l'équipe ou portent la même clé ; elle est recalculée quand la clé ou l'accès d'une de ses entrées change. Sinon, celui qui reçoit lit l'état simple, calculé sans modèle à partir de ce qu'il voit (`thread-read.ts`), jamais une version plus ancienne. Pour Amos, cela concerne 10 états sur 40.
  - **Mots-clés d'un fil.** Les mots d'une source reliée n'entrent dans `metadata.mots_cles` que si elle est lisible de l'équipe ou de la famille `code`. Les mots des titres de mails n'y entrent donc plus, pour personne, et ceux déjà rangés sont retirés par la migration. Le rappel de l'auteur y perd un peu, et c'est le prix de la garantie.
  - **Les autres métadonnées d'un fil ouvert** (`liees`, `tickets`, `prs`, `branches`, `fichiers`, et les mots d'une source passée ensuite de l'équipe au privé) se lisent telles quelles. Ce sont des identifiants et des clés, jamais un texte : l'id d'un mail relié dit qu'il existe, pas ce qu'il contient, et un ticket ou une PR vient d'un outil de l'équipe.
- **Correspondance kind → famille** :
  - `code` : `CODE_SESSION_KINDS`, `leon_fil` et les notes d'agent liées à un projet ;
  - `conversations` : `claude_ai`, `chatgpt` ;
  - `documents` : `document` ;
  - le reste : `PROVIDER_FAMILIES`, sauf `teams` et `teamschats`, qui n'ont pas de famille et ne s'ouvrent jamais.

### Ce qu'on lit chez l'auteur

Amos l'a voulu le 01/12 : celui qui ouvre voit ce qu'on lit chez lui.

- Une lecture par celui qui reçoit d'une ligne ouverte s'écrit dans `read_log` avec l'`acl` `[lecteur, auteur]` et `par_partage = vrai`. L'insertion passe `tenant_acl` grâce au lecteur, et l'auteur la lit. Les fonctions qui recopient l'`acl` (0048, 0055) ne la réécrivent pas.
- Une lecture par partage n'entre jamais dans les états des fils du lecteur : `sources_lues_pendant` l'ignore. L'état de David ne cite donc pas un fil d'Amos, reste lisible par son worker et par son manager. Ce que l'agent de David en résume dans sa session est à David (voir « Accepté par Amos »).
- Les lectures notées : la CLI et le MCP (fil, dossier, versions, recherche, `fetch`), et l'ouverture d'un aperçu sur le site pour une ligne ouverte. **(choix de Claude)** La recherche et la réponse du site ne notent rien, comme aujourd'hui.
- L'onglet Partage montre, pour chaque destinataire, ses 20 dernières lectures (date, titre).

### Lectures à élargir

Le filtre `s.owner_user_id = ${ctx.userId}` devient `(s.owner_user_id = ${ctx.userId} or s.cle_partage = any(app_partages()))` pour les lectures de fils et de sessions de code. Sans le drapeau `partages`, `app_partages()` est vide et rien ne change : `equipe_lit` n'ouvre toujours rien de plus. L'auteur est rendu avec chaque fil ouvert.

- `threads.ts` : `findFils`, avec les fils du lecteur d'abord (un `leon thread` sans id prend le sien avant celui d'un autre sur la même branche). Le **rangement** reste à l'auteur seul, comme l'ancre et la proximité, qui ne servent qu'à lui : rien à y élargir. Une session de David ne rejoint jamais un fil d'Amos.
- `thread-read.ts` : dossier, fil, historique. L'état est la dernière version si le lecteur peut la lire, sinon l'état simple. Le sommaire borne à 8 fils à moi et 4 ouverts, la branche courante d'abord.
- `start-context.ts` : le bloc de début de session. Après « Mes fils », une section « Fils ouverts », dans le même budget de caractères ; sans fil à moi, mes dernières sessions d'abord. La phrase de garde et la consigne de lecture le disent. `readMine` reste à moi.
- `reminder.ts` : les fils touchés par le message.
- `memory/versions.ts` : lire les versions d'un fil ouvert, oui ; écrire, non (`memory/notes.ts` n'écrit que chez l'auteur).
- `memory/read-log.ts` : l'`acl` `[lecteur, auteur]` et `par_partage` pour une ligne ouverte (voir plus haut).
- Les outils du MCP `thread-tools.ts` et `search-tool.ts`, et les routes de lecture de la CLI : ils passent par les mêmes fonctions. Leur sortie structurée porte l'auteur.
- La recherche (`search.ts`) n'a rien à changer : la règle de base suffit. Le bonus « mine » reste à l'auteur.

### Écrans et textes

- L'onglet **Partage** des réglages (`settings-tabs.tsx`) : la liste, « Ouvrir autre chose » (famille, dépôt pour le code, personne ou groupe), « Refermer ». En français et en anglais (`messages/`). Teams et Teams Chat n'y sont pas proposés.
- Les textes qui disent qui peut lire mentionnent « et ceux à qui vous l'ouvrez » :
  - les phrases d'accord de `leon setup` (sessions, résumé, notes, coulisses, lecture) et leurs copies sur le site, la page d'autorisation et l'aide de `leon note` ;
  - les textes des documents (`sayMe`, `sayGroup`), de la page Sécurité et des pages du site (`rule3Lead`, `connExtension`, `aiLead`, « Qui voit quoi ? », les règles de confidentialité) ;
  - la politique de confidentialité, la phrase sur qui lit seulement ;
  - l'écran de consentement de l'extension, ce qui monte sa version d'accord et demande une nouvelle version sur les magasins.
- La page Équipe ne change pas.

## Laissé au constructeur

- Les noms exacts des tables, des fonctions et des messages.
- Le calcul d'`app_partages()` : une requête dans `withTenant` quand le drapeau est posé, ou une fois dans le contexte.
- Le format exact de la section « Fils ouverts » et son budget.
- L'ordre des lots dans le plan. Une seule PR si elle reste relisable, sinon deux : base et lectures, puis écrans.

## Vérifications

- Tests en base :
  - un destinataire lit les lignes ouvertes, et pas celles d'une autre famille (un mail) ni d'un autre dépôt ;
  - il ne peut ni modifier ni supprimer une ligne ouverte, ni ajouter un tour à une session ouverte, ni créer une source au nom de l'auteur ;
  - refermer coupe à la requête suivante ;
  - un groupe donne accès à ses membres, et plus à un membre retiré du groupe ; un groupe supprimé emporte ses partages ;
  - un manager ne lit ni plus ni moins qu'avant, y compris le manager de celui qui reçoit ;
  - une capture et une ouverture en même temps ne laissent aucune ligne sans clé ; une indexation pendant l'ouverture laisse passages et vecteurs avec la clé ;
  - deux captures simultanées d'une même session réussissent ;
  - les fonctions qui réécrivent l'`acl` (`partager_document`, `aligner_sources_github`…) laissent `cle_partage` intacte, et ne réécrivent pas une lecture par partage ;
  - un travail de fond sous le contexte du destinataire ne voit rien de ce qui est ouvert ;
  - une session qui change de dépôt perd la clé de l'ancien ;
  - une version qui résume un mail n'est pas lisible, et ses mots n'entrent pas dans `mots_cles` ;
  - une lecture par le destinataire s'écrit sans erreur, l'auteur la voit, et elle n'entre pas dans l'état d'un fil du destinataire ;
  - un auteur parti de l'organisation, ou un destinataire qui supprime son compte, ne laisse aucun partage valable.
- Une mesure du tamponnage sur le volume d'Amos, avant de figer la migration.
- Les trois vérifications d'Amos : le validateur, `auditing-runtime-contracts` et `/security-review`.
- L'essai réel, après déploiement :
  - David rejoint « Leon » et reconnecte sa CLI ;
  - Amos ouvre les fils du dépôt, ses conversations IA et ses documents ;
  - une session Claude Code de David montre « Fils ouverts » avec « ouvert par Amos » ;
  - `leon thread <id>` lit un fil d'Amos ;
  - `search` du MCP, sans dépôt, ne trouve aucun mail d'Amos (`leon search` est borné au dépôt : il n'en trouverait de toute façon pas).
