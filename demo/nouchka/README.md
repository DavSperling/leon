# Démo Nouchka

Nouchka est une entreprise inventée (une marque de vaisselle en céramique à Montreuil ; six de ses membres) qui sert à
filmer les vidéos de démonstration de Leon. Tout ce que la démo montre est en anglais. Les données sont dans deux
fichiers : `src/demo/nouchka.json` (l'espace) et `src/demo/nouchka-accueil.json` (ce qui remplit l'Accueil de Riemann).

## Les deux commandes

- `pnpm demo:nouchka create [--date AAAA-MM-JJ] [--project-dir <dossier>]` efface l'espace Nouchka s'il existe, puis
  le recrée : l'organisation `nouchka`, ses six personnes (`@nouchka.com`, e-mails vérifiés, langue anglaise, onboarding
  fait, managers rattachés), cinq connexions de Riemann (Gmail, Slack, Linear, Drive et l'agenda Outlook, jamais
  relevées) et leurs 41 éléments, écrits comme une vraie relève. Trois éléments ne sont lisibles que de Riemann et Kurt ;
  tout le reste l'est de toute l'équipe. Puis il prépare l'Accueil de Riemann (plus bas).
- `pnpm demo:nouchka delete` efface l'organisation `nouchka` (tout ce qui en dépend part en cascade), puis les comptes
  `@nouchka.com`.

Les deux se relancent sans risque. Avant d'écrire, chacune affiche la base visée (`hôte:port/base`, sans identifiants)
et demande de taper `nouchka`. Elles refusent, sans rien écrire, si un compte `@nouchka.com` est membre d'une autre
organisation, si l'organisation `nouchka` compte quelqu'un d'un autre domaine, ou si un compte `@nouchka.com` n'est
pas l'un des six membres des données (on n'efface jamais un inconnu).

Seul Riemann Poincaré (`riemann.poincare@nouchka.com`, propriétaire) peut se connecter. `create` demande son mot de
passe deux fois, sans l'afficher (8 à 128 caractères), et n'en garde que le hachage, dans la base.

`create` n'indexe pas lui-même : il met l'indexation en file, et c'est le serveur Leon branché sur la même base qui la
fait. La commande attend jusqu'à 5 minutes, puis dit combien de passages existent et combien ont un vecteur (0 si le
serveur n'a pas de fournisseur de vecteurs : la recherche se fait alors par le texte). Si le serveur ne tourne pas, elle
le dit et s'arrête : une fois démarré, le serveur indexe de lui-même ce qui attend. Si une indexation échoue, elle s'arrête
aussitôt et donne l'erreur.

## Le jour de l'enregistrement : `--date`

Le second fichier est écrit pour le 4 décembre 2026 (`reference_day`). `--date` donne le jour de l'enregistrement
(aujourd'hui à Paris par défaut) : toutes les dates des deux fichiers (mails, messages, commentaires, réunions) avancent
du même nombre de jours entiers, l'heure gardée. Les jours écrits dans les textes ne bougent pas (« Dec 5 », « by
Dec 10 », « Dec 12 », « Dec 15 », « tomorrow »…) : seul le 4 décembre 2026 est tout à fait cohérent. La commande affiche
le décalage avant de demander `nouchka`, et avertit dès qu'il n'est pas nul.

Enregistrer donc le 4 décembre 2026, le jour pour lequel l'histoire est écrite, après 15 h 10 heure de Paris : le
dernier mail (Clara Mendes) arrive à cette heure-là ; lancer `create` et enregistrer avant, il serait daté dans le
futur.

## L'Accueil de Riemann

Une fois l'indexation faite, `create` prépare l'Accueil comme pour un vrai compte, puis dit ce qu'il montre (fiche,
mails, réunions de la semaine, lignes du point) ; il attend le serveur jusqu'à 5 minutes.

- « Your emails » : les cinq mails du second fichier qui attendent la réponse de Riemann (Grace Holloway, Ostra Group,
  Clara Mendes, Kurt, Brooklyn Design Market). `create` demande la fiche de Riemann (`requestFicheBuild`), puis répond
  « oui » pour lui à l'agent « Brouillons de réponse », qui demande un passage. La fiche part de ses mails envoyés : deux
  anciens fils où il répond à un client (identifiants `added-…`) lui donnent son adresse et ses délais de réponse, sans
  quoi l'agent ne lui serait pas proposé. Si la fiche n'est pas faite au bout des 5 minutes, `create` le dit et finit en
  échec : accepter l'agent ensuite dans Leon › Agents, ou relancer `create`. Le passage trie chaque mail et écrit son brouillon (ou pose ses questions) par
  le modèle du serveur. Le dépôt dans les brouillons Gmail est sauté : la connexion n'a pas de vraie clé.
- « This week » : les huit réunions du second fichier, écrites dans l'agenda Outlook de Riemann (une connexion « Riemann's
  calendar ») comme le connecteur Outlook les écrirait ; l'Accueil les lit sans modèle. Six tombent dans la semaine de
  l'enregistrement, deux la semaine suivante.
- « Morning briefing » : le point du dossier de la vidéo 2, `~/nouchka-storefront` par défaut (`--project-dir` pour un
  autre), dont la clé se calcule comme le font les crochets de Leon. Ses mentions ne dépendent pas du projet : deux
  messages Slack d'hier et d'aujourd'hui qui disent `@Riemann` (identifiants `added-…`). Une fois la session de la
  vidéo 2 arrivée, le point se refait de lui-même s'il a été lu.

Les brouillons et le point sont écrits par le vrai modèle du serveur, donc seulement en production : en local
(`LEON_LLM=factice`), ils restent vides ou illisibles, et la commande le dit sans échouer. La fiche, les mails qui
attendent et la semaine ne dépendent d'aucun modèle.

## Variables

- `DATABASE_URL` : le rôle de l'application (l'écriture des éléments passe par la RLS, comme une relève).
- `DATABASE_URL_ADMIN` : le rôle propriétaire (création et suppression). Les deux adresses doivent viser la même base.
- `BETTER_AUTH_SECRET` et `BETTER_AUTH_URL` : exigées par la validation de l'environnement au démarrage ; la commande ne
  s'en sert pas. N'importe quelle valeur valide suffit (32 caractères au moins pour le secret, une adresse pour l'URL) :
  inutile d'y mettre celles de la production.

Aucune clé de modèle ni de connecteur n'est nécessaire. Les variables exportées dans le terminal l'emportent sur
`.env.local`.

## En local

Une base de développement `leon_nouchka` existe déjà. Dans `.env.local` :

```
DATABASE_URL=postgres://leon_app:leon_app@127.0.0.1:54329/leon_nouchka
DATABASE_URL_ADMIN=postgres://leon_owner:leon_owner@127.0.0.1:54329/leon_nouchka
```

Puis :

```
pnpm db:migrate              # met la base à jour
pnpm dev                     # dans un autre terminal : le serveur indexe en tâche de fond
pnpm demo:nouchka create
```

Ensuite, se connecter sur http://localhost:3000 avec `riemann.poincare@nouchka.com` et le mot de passe choisi.
`pnpm demo:nouchka delete` efface tout.

## En production

Le propriétaire la lance depuis son Mac, dans une copie de `main` propre et à jour, une fois le déploiement de ce
`main` terminé (la commande le vérifie : hors d'une base locale, elle refuse si la copie a des modifications ou si son
commit n'est pas celui de `origin/main` ; l'ingestion démarre pg-boss, qui pourrait recréer des files si le code
local différait du code en ligne). Il exporte d'abord dans son propre terminal les deux adresses de la base de
production (`DATABASE_URL` et `DATABASE_URL_ADMIN`). Ces adresses ne se collent jamais dans une conversation et ne se
commitent jamais. Le service en ligne indexe l'espace de lui-même. Vérifier la base et le commit affichés avant de
taper `nouchka`.

## Aucun mail vers la démo

Aucun mail de Leon ne part vers une adresse `@nouchka.com` (ni un sous-domaine) ni vers un domaine en `.example` (les
contacts extérieurs de la démo). Le garde-fou est `isBlockedRecipient` dans `src/server/email/resend.ts` : les quatre
envois de Leon (vérification d'adresse et mot de passe oublié, demandes d'accès, invitations, mails de suppression de
compte) passent par `postToResend`, qui retire ces destinataires. Il ne couvre que les mails de Leon lui-même. Avec ces
domaines, l'inscription est refusée, et un Google, un Microsoft ou un SSO ne se relie jamais à un compte de la démo
(`src/server/auth/auth.ts`). Une invitation envoyée à une telle adresse est dite non envoyée (adresse invalide). Le
point du matin et les alertes n'envoient pas de mail.

## À ne pas faire dans l'espace

- Changer le partage d'une connexion Nouchka : les trois éléments réservés à Riemann et Kurt deviendraient visibles de
  toute l'équipe, pour de bon.
- Cliquer « Sync now » sur une connexion Nouchka : elle n'a pas de vrai jeton et passe en erreur.

`pnpm demo:nouchka create` remet tout en état.

## Vidéos

Le script des vidéos est dans le dossier cowork d'Amos (`livrables/2026-12-03-demo-nouchka-script-video.md`).

### Avant d'enregistrer

- Un profil Chrome à part, « Nouchka demo », connecté à Leon en tant que Riemann, avec l'extension de Leon branchée sur
  ce compte. Un profil a sa propre extension : ton vrai compte n'y apparaît pas.
- Le dépôt de la vidéo 2 : `demo/nouchka/storefront.sh` crée `~/nouchka-storefront` (TypeScript, sans dépendance, sans
  remote, 4 commits, étiquette `demo-start`). `npm test` y montre les deux tests de NOU-139 en échec. Entre deux prises :

  ```
  git -C ~/nouchka-storefront reset --hard demo-start && git -C ~/nouchka-storefront clean -fd
  ```

### Vidéo 2 : basculer le Mac sur le compte de Riemann, puis revenir

Les applis de bureau (Claude, onglet Code, et Codex) passent par les crochets de Leon, qui écrivent dans le compte
enregistré par `leon login` : pendant l'enregistrement, tout le Mac écrit chez Riemann.

1. Juste avant, dans un terminal : `~/.leon/bin/leon rattraper`. Il envoie à ton compte les sessions Codex ou Cursor en
   retard ; sinon, elles partiraient chez Riemann au démarrage suivant de Codex.
2. Dans le profil « Nouchka demo » : Settings › Personal tokens › Create token. Copier le jeton.
3. Dans un terminal : `~/.leon/bin/leon login --with-token`, puis coller le jeton (rien ne s'affiche).
4. Enregistrer. Pendant ce temps, ne pas archiver ni terminer de vraie session de Claude Code ou de Codex : elle
   partirait chez Riemann.
5. Revenir : `~/.leon/bin/leon login`, et autoriser avec ton compte dans le navigateur qui s'ouvre. L'ancien jeton (celui
   de Riemann) est révoqué au passage.

La recette avec les applis, vérifiée le 03/12 sous le vrai compte :

1. Claude, onglet Code, sur le dossier `~/nouchka-storefront` : la tâche de NOU-139.
2. Archiver la session Claude : c'est l'archivage qui l'envoie à Leon (Claude Code n'envoie sa session qu'à la fin).
3. Codex, sur le même dossier `~/nouchka-storefront` (pas le dossier temporaire que l'appli crée pour une conversation
   sans projet) : `where were we ?`. Le bloc de Leon arrive au premier message.

À vérifier à blanc : que la session Claude apparaisse dans le bloc de Codex, et que la sortie de `leon thread`, si Codex
la lance à l'écran, ne gêne pas (le bloc et cette sortie sont rédigés en français).

### Vidéo 3 : le connecteur dans ChatGPT

Le serveur MCP répond en production (découverte OAuth, 401 avec l'adresse de ses métadonnées), mais personne ne l'a
encore branché dans ChatGPT : voir `docs/guides/mcp-distant-essais.md` avant d'enregistrer.
