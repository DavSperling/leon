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

- **Au début d'une session de code**, le bloc liste ses fils sur le dépôt, puis une ligne par fil qui lui est ouvert, avec le nom de l'auteur (« Fils ouverts par Amos »).
- **`leon thread <id>`, `leon threads`, `leon search`, le rappel et les outils du MCP** lisent ces fils et ces sessions comme les siens, avec le nom de l'auteur.
- **Sur le site**, la recherche et les réponses trouvent ce qui est ouvert. La règle de lecture en base suffit.

Pour Amos, cela donne : fils de code du dépôt `github.com/davsperling/leon`, conversations IA et documents, ouverts à David. **Ses mails restent fermés.** Ses deux boîtes reliées sont des boîtes perso (Hotmail, Gmail), et Amos l'a tranché le 01/12.

## Objectifs

- David lit, au début de ses sessions et à la demande, les fils, sessions, notes d'agent et états de fil d'Amos sur Leon.
- Chacun ouvre ce qu'il veut, famille par famille, dépôt par dépôt pour le code, à une personne ou à un groupe, et peut refermer.
- Ce qui n'est pas ouvert reste fermé **en base**, pas seulement dans le code de l'application.

## Non-objectifs

- Déplacer les 75 sessions de David de son organisation « SPERLING » vers « Leon ». C'est un autre chantier.
- Partager d'office, comme le faisait la #107. Rien n'est ouvert sans un geste de l'auteur.
- Écrire chez l'autre. Celui qui reçoit ne peut ni noter dans un fil ouvert, ni le corriger, ni le supprimer.
- Ouvrir ce qui reste à l'auteur seul : ses discussions avec Leon, ses leçons, sa fiche « About you », son calendrier de la semaine, les versions de sa mémoire personnelle.

## Anti-objectifs (échecs même si « ça marche »)

- Un mail, ou tout autre élément d'une famille non ouverte, lisible par celui qui reçoit, même par une requête mal écrite.
- Celui qui reçoit peut modifier ou supprimer une ligne de l'auteur.
- Un fil refermé reste lisible, même une minute.
- Un manager perd ce qu'il lit aujourd'hui, ou en gagne.
- Un contenu d'une famille fermée qui entre dans une ligne ouverte par un champ dérivé : les mots-clés d'un fil, l'état d'un fil écrit par le modèle.

**Accepté par Amos le 01/12.** Le texte d'un mail que l'auteur a lui-même recopié dans une session ou une conversation ouverte se lit avec elle. Les boîtes mail restent fermées, mais ce qui a été recopié ailleurs suit l'endroit où il a été mis. Aucun tri fiable n'est possible.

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
  - Mesuré en prod le 01/12 : Amos a 40 états écrits par le modèle, sur 11 fils. 3 ont une entrée qui est un mail.
- **Les lectures des fils filtrent `owner_user_id = moi`.** C'est voulu : `equipe_lit` (0057) ouvrirait sinon les fils d'un subordonné à son manager. L'élargissement ne doit rien ouvrir aux managers.
- **Des travaux de fond tournent sous le contexte de chaque membre** : la liaison (`thread-links.ts:388-404`) et le point du matin (`briefing/gather.ts:283-297`). S'ils voyaient ce qui est ouvert, le contenu d'Amos se rangerait dans les fils de David, et le manager de David le lirait.
- **`read_log` est une écriture** (`read-log.ts:60-80`). Elle recopie l'`acl` de la source lue, et `tenant_acl` refuserait une ligne qui ne porte pas le lecteur.

## Approches

1. **Une clé de partage par famille (retenue).** Chaque ligne de l'auteur porte, dans une **colonne à part `cle_partage`**, la clé `(auteur, famille[, dépôt])` de sa famille. Ouvrir, c'est donner cette clé à une personne ou à un groupe. Une règle en lecture seule, `partage_lit`, sur le modèle d'`equipe_lit`, laisse passer `cle_partage = any(app_partages())`.
   - Refermer prend effet tout de suite, et les nouvelles lignes sont incluses d'elles-mêmes.
   - La famille se décide en base, puisque la clé est dans la ligne.
   - Aucune écriture n'est possible, puisque la règle ne vaut que pour `select`.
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

### Données (migration 0108)

- **`cles_partage`** `(id, tenant_id, owner_user_id, famille, projet null)`, unique sur `(tenant_id, owner_user_id, famille, coalesce(projet, ''))`.
  - `famille` : `code`, `conversations`, `documents`, ou une des familles d'outils de `src/lib/providers.ts`.
  - `projet` n'est rempli que pour `code`, avec la clé de projet `github.com/<propriétaire>/<dépôt>`.
  - Une clé est créée au premier geste « Ouvrir », jamais d'office.
- **`partages`** `(cle_id, destinataire, ouvert_par, cree_le)`.
  - `destinataire` est l'identifiant d'un membre de l'organisation ou d'un groupe (`groupes`).
  - Seul l'auteur de la clé écrit et supprime ses lignes, contrôle fait en base.
  - Lecture : l'auteur, et le destinataire pour savoir ce qu'on lui a ouvert.
- **La colonne `cle_partage uuid null`** (référence à `cles_partage`) sur `sources`, `turns`, `passages`, `passage_vectors` et `versions_memoire`. L'`acl` ne change pas, ni sa contrainte sur `versions_memoire`.
- **`app_partages()`** : les clés ouvertes à l'un des `principals` courants, la personne ou ses groupes. Elle est posée dans `app.partages` **seulement quand le contexte porte le drapeau `partages`**, comme `equipe` pose `app.vus` (`with-tenant.ts`). Sans drapeau, elle est vide. **(choix de Claude)**
  - Le drapeau est posé par les lectures faites pour une personne : le site (recherche, aperçu, réponse), les routes de lecture de la CLI, les outils de lecture du MCP, le bloc de début de session et le rappel.
  - Il n'est jamais posé par un travail de fond (liaison, rangement, état des fils, point du matin, rêve, indexation). Ainsi rien de ce qui est ouvert ne se range dans les fils ni dans la mémoire de celui qui reçoit, et son manager n'en gagne rien.
- **`partage_lit`** : `for select using (tenant_id = app_tenant() and cle_partage = any(app_partages()))`, sur les cinq tables.

### Ce qui porte la clé

Une ligne de l'auteur reçoit la clé de sa famille **si cette clé existe**. C'est le cas qu'elle soit privée (`acl = [auteur]`) ou partagée par lui à un groupe (`acl = [auteur, groupe…]`). Une ligne d'équipe (`acl = [tenant]`) n'en a pas besoin : elle est déjà lisible.

- **À l'ouverture**, la fonction `security definer` `ouvrir_partage(famille, projet, destinataire)` :
  - crée la clé si elle manque ;
  - remplit `cle_partage` en une transaction sur les lignes existantes de l'auteur ;
  - prend un **verrou consultatif dédié au partage**, par auteur, plutôt que celui du rangement, qui fait des comparaisons de vecteurs sans index. **(choix de Claude)**

  Refermer supprime le partage et laisse la clé : sans partage, une clé ne donne rien.
- **À la capture et à l'ingestion**, chaque chemin qui écrit une ligne de l'auteur lit la clé de sa famille sous ce même verrou, et la pose si elle existe. Une simple relecture ne suffit pas en READ COMMITTED : il faut le verrou. Les chemins connus :
  - `ingest-turns.ts`, `record-backstage.ts` (sessions de code et conversations IA) ;
  - `threads.ts` (création d'un fil) ;
  - `notes.ts` (notes d'agent, kind `mcp_remember`) ;
  - `ingest-items.ts` (connecteurs) ;
  - `documents.ts` ;
  - l'indexation, qui recopie la clé du tour en même temps que l'`acl` (`index-run.ts`, `embed-missing.ts`) ;
  - l'écriture des versions (`memory/versions.ts`).

  Le plan inventorie tous les `insert` de ces cinq tables.
- **Quand une session change de dépôt**, sa clé suit : `recordProject` (`ingest-turns.ts:123-135`) et le passage d'une clé `dossier:` à `github.com/…` (`threads.ts:366-369`) reposent la clé du nouveau dépôt sur la source et ses lignes, ou l'effacent s'il n'y en a pas. Sinon, une session resterait lisible pour un dépôt qu'elle a quitté. **(choix de Claude)**
- **Les champs dérivés ne font pas sortir une famille fermée.** **(choix de Claude)**
  - **Version d'un fil.** Elle ne reçoit la clé du fil que si toutes ses `entrees` sont lisibles de l'équipe ou portent la même clé. Sinon, celui qui reçoit lit l'état simple, calculé sans modèle à partir de ce qu'il voit (`thread-read.ts`). Pour Amos, cela concerne 3 états sur 40.
  - **Mots-clés d'un fil.** Les mots d'une source reliée n'entrent dans `metadata.mots_cles` que si elle est lisible de l'équipe ou de la famille `code`. Les mots des titres de mails n'y entrent donc plus, pour personne. Le rappel de l'auteur y perd un peu, et c'est le prix de la garantie.
- **Correspondance kind → famille** :
  - `code` : `CODE_SESSION_KINDS`, `leon_fil` et les notes d'agent liées à un projet ;
  - `conversations` : `claude_ai`, `chatgpt` ;
  - `documents` : `document` ;
  - le reste : `PROVIDER_FAMILIES`.

### Ce qu'on lit chez l'auteur

Amos l'a voulu le 01/12 : celui qui ouvre voit ce qu'on lit chez lui.

- Une lecture par celui qui reçoit d'une ligne ouverte s'écrit dans `read_log` avec l'`acl` `[lecteur, auteur]`. L'insertion passe `tenant_acl` grâce au lecteur, et l'auteur la lit.
- Les lectures de David servent aussi aux états de ses propres fils (`sources_lues_pendant`). Un état de David qui a lu un fil d'Amos garde donc des entrées que le manager de David ne voit pas, et la règle `LISIBLE` lui masque cet état. C'est voulu.
- L'onglet Partage montre, pour chaque destinataire, ses 20 dernières lectures (date, titre).

### Lectures à élargir

Le filtre `s.owner_user_id = ${ctx.userId}` devient `(s.owner_user_id = ${ctx.userId} or s.cle_partage = any(app_partages()))`, et seulement pour les lectures de fils et de sessions de code faites avec le drapeau `partages`. Ainsi `equipe_lit` n'ouvre toujours rien de plus. L'auteur est rendu avec chaque fil ouvert.

- `threads.ts` : la liste des fils d'un projet, `findFils` et l'ancre. Le **rangement**, lui, reste à l'auteur seul : une session de David ne rejoint jamais un fil d'Amos.
- `thread-read.ts` : dossier, fil, historique. L'état est la dernière version, lisible maintenant grâce à la clé.
- `start-context.ts` : le bloc de début de session. Après « Mes fils », une section « Fils ouverts par <nom> », dans le même budget de caractères. `readMine` reste à moi.
- `reminder.ts` : les fils touchés par le message.
- `memory/versions.ts` et `memory/notes.ts`, à vérifier un par un : lire les versions d'un fil ouvert, oui ; écrire, non.
- `memory/read-log.ts` : l'`acl` `[lecteur, auteur]` pour une ligne ouverte (voir plus haut).
- Les outils du MCP `thread-tools.ts` et `search-tool.ts`, et les routes de lecture de la CLI : ils passent par les mêmes fonctions.
- La recherche (`search.ts`) n'a rien à changer : la règle de base suffit. Le bonus « mine » reste à l'auteur.

### Écrans et textes

- L'onglet **Partage** des réglages (`settings-tabs.tsx`) : la liste, « Ouvrir autre chose » (famille, dépôt pour le code, personne ou groupe), « Refermer ». En français et en anglais (`messages/`).
- La phrase d'accord de `leon setup` et les textes qui disent qui peut lire une conversation (`messages/fr.json`, `sayMe`…) mentionnent « et ceux à qui vous l'ouvrez ».
- La page Équipe ne change pas.

## Laissé au constructeur

- Les noms exacts des tables, des fonctions et des messages.
- Le calcul d'`app_partages()` : une requête dans `withTenant` quand le drapeau est posé, ou une fois dans le contexte.
- Le format exact de la section « Fils ouverts par… » et son budget.
- L'ordre des lots dans le plan. Une seule PR si elle reste relisable, sinon deux : base et lectures, puis écrans.

## Vérifications

- Tests en base :
  - un destinataire lit les lignes ouvertes, et pas celles d'une autre famille (un mail) ni d'un autre dépôt ;
  - il ne peut ni modifier ni supprimer une ligne ouverte ;
  - refermer coupe à la requête suivante ;
  - un groupe donne accès à ses membres, et plus à un membre retiré du groupe ;
  - un manager ne lit ni plus ni moins qu'avant, y compris le manager de celui qui reçoit ;
  - un tamponnage simultané d'une capture et d'une ouverture ne laisse aucune ligne sans clé ;
  - les fonctions qui réécrivent l'`acl` (`partager_document`, `aligner_sources_github`…) laissent `cle_partage` intacte ;
  - un travail de fond sous le contexte du destinataire ne voit rien de ce qui est ouvert ;
  - une session qui change de dépôt perd la clé de l'ancien ;
  - une version qui résume un mail n'est pas lisible, et ses mots n'entrent pas dans `mots_cles` ;
  - une lecture par le destinataire s'écrit sans erreur, et l'auteur la voit.
- Les trois vérifications d'Amos : le validateur, `auditing-runtime-contracts` et `/security-review`.
- L'essai réel, après déploiement :
  - David rejoint « Leon » et reconnecte sa CLI ;
  - Amos ouvre les fils du dépôt, ses conversations IA et ses documents ;
  - une session Claude Code de David montre « Fils ouverts par Amos » ;
  - `leon thread <id>` lit un fil d'Amos ;
  - `leon search` ne trouve aucun mail d'Amos.
