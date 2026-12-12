# Les fiches de l'extension sur le Chrome Web Store et addons.mozilla.org

4 décembre 2026 · Amos (avec Claude) · lot 6 du plan [`docs/plans/2026-11-19-extension-store.md`](../../plans/2026-11-19-extension-store.md) (W18)

**À quoi sert ce fichier.** Il donne, prêts à coller, les textes des deux consoles pour les gestes 15 à 18 du plan : la fiche Chrome (geste 15), l'onglet Privacy de Chrome (geste 16), la distribution et l'envoi chez Google (geste 17), la fiche et l'envoi chez Mozilla (geste 18). Chaque texte est **à valider mot à mot par Amos avant d'être collé**. Le fond juridique n'a été vu par aucun juriste : ces textes ne disent que des faits que le code tient, et ne promettent rien de plus.

**Comment le lire.** Console par console, onglet par onglet, champ par champ dans l'ordre de l'écran (d'après les pages officielles lues le 04/12 ; l'écran réel fait foi) : le libellé anglais du champ, sa limite quand elle existe et le nombre de caractères du texte proposé, le texte anglais, puis le texte français quand la console accepte une version par langue. Ce qu'un magasin demande sans que le code ou une décision le tranche est écrit « à décider par Amos », avec les choix.

**Une seule histoire.** Ces textes, la page https://leonmemory.com/privacy (rubrique « Browser extension »), le manifeste (`extension/lib/manifest.ts`) et l'écran d'accord de l'extension (`extension/entrypoints/options/index.html`, section `#consent`, `CONSENT_VERSION` 7) disent la même chose ; le texte de cet écran est validé mot à mot par Amos (09/12, en français et en anglais). Un écart entre la console, la politique et le comportement réel peut valoir la suspension de l'éditeur (https://developer.chrome.com/docs/webstore/program-policies/listing-requirements). Si l'un change, les autres suivent dans la même PR.

**Le compte de test des relecteurs** (geste 14) s'écrit ici `ADRESSE` et `MOT_DE_PASSE` : les vraies valeurs se tapent seulement dans les consoles, jamais dans le dépôt.

## Chrome Web Store

### Onglet « Store listing »

Le nom (`Leon`) et la description courte viennent du paquet (`extension/public/_locales/*/messages.json`, `extName` et `extDescription`) : ils ne se changent pas ici. Pour mémoire, la description courte (132 caractères au plus) :

- anglais (109 caractères) : « Sends your claude.ai and ChatGPT conversations to Leon (leonmemory.com) so you can find them again by search. »
- français (116 caractères) : « Envoie vos conversations claude.ai et ChatGPT à Leon (leonmemory.com) pour que vous les retrouviez par la recherche. »

On choisit la langue dans le menu en haut de la fiche, puis on remplit chaque langue : l'anglais (la langue par défaut, `default_locale: 'en'`) et le français (`_locales/fr`). La description détaillée, les captures et la vidéo sont propres à chaque langue ; les vignettes ne le sont pas.

**Description** (« Detailed description » ; aucune limite publiée ; le même texte sert à Mozilla, plus bas). Aucun lien vers la politique ici : il va dans l'onglet Privacy.

Anglais (1952 caractères ; l'usage des mots reste naturel ; la règle des mots-clés vise la répétition non naturelle de plus de 5 occurrences d'un même mot-clé, https://developer.chrome.com/docs/webstore/program-policies/listing-requirements) :

```text
Leon saves your claude.ai and ChatGPT conversations to your account on leonmemory.com, so you can find them again by search and get answers that use them.

How it works
- After installation, the extension opens its consent screen. Nothing is sent until you click “I agree and continue” and connect the extension to your account.
- Click “Sign in” in the extension options: a window opens on leonmemory.com, where you sign in and click “Authorize”. You can instead paste a personal token, created in Leon’s Settings, into the “Personal token” field of the options.
- On claude.ai and chatgpt.com, the extension reads the messages you send to the site and the replies it sends back to your browser, and sends them to leonmemory.com.

What is sent
- The text of your message and of the reply.
- The identifiers of the conversation and of the two messages (the conversation identifier can also appear in the conversation’s address), the conversation title when ChatGPT provides one, the site and the time of capture.
- Your Leon token, with each call, so that Leon knows which account the conversations belong to.
API keys and tokens the extension recognizes are masked before sending. Attachments, the page address, and the reasoning and tool calls of the AI model are never sent. The extension never runs in private windows and reads nothing on other websites.

Who can read your conversations
A captured conversation can be read by you, by the people you open your conversations to and, on the Leon website, by the managers above you: it isn’t shared with your team. To make them searchable, Leon sends passages of them to a search model, and to answer questions, it may send relevant passages to the provider of the AI model it uses.

You stay in control
Turn capture off for each site, pause it, or disconnect the extension at any time. In Leon’s Settings, under Assistants, “Disconnect” cuts the extension off.

You need an account on leonmemory.com.
```

Français (2129 caractères) :

```text
Leon garde vos conversations claude.ai et ChatGPT dans votre compte sur leonmemory.com, pour que vous les retrouviez par la recherche et obteniez des réponses qui s’en servent.

Comment ça marche
- À l’installation, l’extension ouvre son écran d’accord. Rien n’est envoyé tant que vous n’avez pas cliqué sur « J’accepte et je continue » et connecté l’extension à votre compte.
- Cliquez sur « Se connecter » dans les options de l’extension : une fenêtre s’ouvre sur leonmemory.com, où vous vous connectez et cliquez sur « Autoriser ». Vous pouvez aussi coller un jeton personnel, créé dans les Réglages de Leon, dans le champ « Jeton personnel » des options.
- Sur claude.ai et chatgpt.com, l’extension lit les messages que vous envoyez au site et les réponses qu’il renvoie à votre navigateur, et les envoie à leonmemory.com.

Ce qui est envoyé
- Le texte de votre message et de la réponse.
- Les identifiants de la conversation et des deux messages (celui de la conversation peut aussi figurer dans son adresse), le titre de la conversation quand ChatGPT en donne un, le site et l’heure de la capture.
- Votre jeton Leon, à chaque appel, pour que Leon sache à quel compte vont les conversations.
Les clés d’API et jetons que l’extension reconnaît sont masqués avant l’envoi. Les pièces jointes, l’adresse de la page, la réflexion et les appels d’outils du modèle d’IA ne sont jamais envoyés. L’extension ne tourne jamais en fenêtre privée et ne lit rien sur les autres sites.

Qui peut lire vos conversations
Une conversation captée peut être lue par vous, par ceux à qui vous ouvrez vos conversations et, sur le site de Leon, par vos managers en remontant : elle n’est pas partagée avec votre équipe. Pour les rendre cherchables, Leon envoie leurs passages à un modèle de recherche ; pour répondre aux questions, il peut envoyer les passages utiles au fournisseur du modèle d’IA qu’il utilise.

Vous gardez la main
Coupez la capture par site, mettez-la en pause ou déconnectez l’extension à tout moment. Dans les Réglages de Leon, sous Assistants, « Déconnecter » coupe l’extension.

Il vous faut un compte sur leonmemory.com.
```

**Category** (une seule, obligatoire) : **à décider par Amos**. Liste officielle (https://developer.chrome.com/docs/webstore/best-practices, à confirmer dans le menu de la console) : Accessibility, Art & Design, Communication, Developer Tools, Education, Entertainment, Functionality & UI, Games, Household, Just for Fun, News & Weather, Privacy & Security, Shopping, Social Media & Networking, Tools, Travel, Well-being, Workflow & Planning. Proposition : « Workflow & Planning » (retrouver son travail) ; autre choix raisonnable : « Tools ».

**Language** : anglais pour la fiche par défaut ; français pour la seconde.

**Store icon** (128x128, PNG, obligatoire) : `extension/public/icon/128.png`, la même que dans le paquet.

**Screenshots** (1280x800 ou 640x400, au moins 1, 5 au plus, par langue) : voir « Les captures d'écran à faire », plus bas.

**YouTube video, Small promo tile (440x280), Marquee promo tile (1400x560)** : facultatifs ; rien de prévu. Sans petite vignette, l'extension est classée après celles qui en ont une : à décider par Amos (faire la vignette ou non).

**Official URL** : seulement un site vérifié par la Search Console du compte : **à décider par Amos** (choisir leonmemory.com s'il est vérifié pour ce compte, sinon laisser vide).

**Homepage URL** : `https://leonmemory.com`

**Support URL** : `https://leonmemory.com`

**Mature content** : non.

### Onglet « Privacy »

Un seul texte par champ, en anglais : l'onglet n'a pas de version par langue (non vérifié à l'écran). Aucune limite de caractères n'est publiée pour ces champs.

**Single purpose description** (668 caractères) :

```text
Leon saves the conversations a person has on claude.ai and chatgpt.com to their Leon account (leonmemory.com), so they can find them again by search in Leon and get answers that use them. Everything the extension does serves this purpose: it connects to their Leon account; once the person has accepted its consent screen and connected it, it sends to leonmemory.com the messages they send on these two sites and the replies; and it lets them pause capture, turn it off for a site or disconnect. As the consent screen says, the people the person opens their conversations to and, on the Leon website, the managers above them can also read them and ask Leon about them.
```

**Permissions justification**, un champ par permission du manifeste (`permissions: ['storage', 'alarms', 'identity']`, `host_permissions` : les deux sites et `https://leonmemory.com/*`). La page officielle ne décrit qu'une liste « Permissions justification » : si l'écran sépare les hôtes (« Host permission justification »), les trois textes d'hôtes y vont.

`storage` (543 caractères) :

```text
Keeps, in the extension's local storage (storage.local): the person's consent and its date; their settings (capture on or off for each site, pause); their Leon token, with the email address of their account and the name of their workspace; the identifiers of their Leon account and workspace and a SHA-256 fingerprint of the token, to keep waiting exchanges with the account that captured them; the exchanges waiting to be sent; and what the popup shows (time of the last capture, connection state, number of exchanges that could not be sent).
```

`alarms` (209 caractères) :

```text
One alarm, every minute, wakes the background script to send the exchanges still waiting (for example after leonmemory.com could not be reached) and to check that Leon still accepts the extension's connection.
```

`identity` (462 caractères) :

```text
Used only for identity.launchWebAuthFlow, when the person clicks "Sign in" (or accepts the consent screen with no token saved): it opens the leonmemory.com authorization page in a browser window and receives the one-time code that connects the extension to the person's Leon account, on the redirect address the browser reserves for this extension (identity.getRedirectURL). The extension calls no other identity function and reads no Google account information.
```

`https://claude.ai/*` (731 caractères) :

```text
The extension's two content scripts run only on claude.ai. One, in the page, reads nothing until the other tells it that the person has accepted the consent screen, connected the extension, and has not paused capture or turned the site off; until then, and as soon as one of these is no longer true, the page's calls pass through it unread. While allowed, it reads the site's conversation calls as they happen: the messages the person sends and the replies the site sends back. The other checks these conditions again before handing an exchange to the extension, which sends it to leonmemory.com; otherwise it drops every exchange: the extension stores and sends nothing. They change nothing that the page shows, sends or receives.
```

`https://chatgpt.com/*` (733 caractères) :

```text
The extension's two content scripts run only on chatgpt.com. One, in the page, reads nothing until the other tells it that the person has accepted the consent screen, connected the extension, and has not paused capture or turned the site off; until then, and as soon as one of these is no longer true, the page's calls pass through it unread. While allowed, it reads the site's conversation calls as they happen: the messages the person sends and the replies the site sends back. The other checks these conditions again before handing an exchange to the extension, which sends it to leonmemory.com; otherwise it drops every exchange: the extension stores and sends nothing. They change nothing that the page shows, sends or receives.
```

`https://leonmemory.com/*` (419 caractères) :

```text
leonmemory.com is the Leon server, the only server the extension calls. The extension sends it the captured exchanges (POST /api/v1/ingest), checks that its connection is accepted and reads the account and workspace it is connected to (GET /api/v1/me), registers its token after "Sign in" (POST /api/v1/ordinateurs) and revokes it on "Sign out" (DELETE /api/v1/jeton). No script of the extension runs on leonmemory.com.
```

Pourquoi un script tourne dans le monde MAIN de la page (1586 caractères ; aucune limite publiée, mais un plafond à 1000 caractères est possible : à vérifier à l'écran ; s'il n'y a pas de champ pour cela, l'ajouter à la fin des justifications de `https://claude.ai/*` et `https://chatgpt.com/*` si elles l'acceptent, sinon aux instructions pour les relecteurs, « Test instructions », sans limite publiée) :

```text
To read a reply, the extension must see the page's own network calls as the site makes them, and only a script in the page's world (MAIN) can wrap the page's window.fetch. This script is part of the package and is declared in the manifest (content_scripts, world MAIN, document_start, claude.ai and chatgpt.com only). It wraps window.fetch at once, but reads nothing until the extension's isolated script tells it, with window.postMessage from the same window and origin, that the person has given consent, is connected and has not paused capture or turned the site off; until then, and as soon as one of these is no longer true, the page's calls pass through it unread. Before reading a call it recognizes, and before posting an exchange, it also checks that the isolated script is still there; if the extension was removed or reloaded, it turns itself off: the call passes through unread and nothing is posted. It reads only the conversation calls of the two sites (on ChatGPT, POST /backend-api/conversation and /backend-api/f/conversation; on claude.ai, the PerformAction and StreamTimeline calls under /claudeai-rpc/), reads a copy of the response, never delays or changes what the page sends or receives, and changes nothing in the page's content (DOM). It posts each exchange to the page's own origin with window.postMessage; the extension's isolated script relays it only if the message comes from that same window and origin, matches the expected format and the site of the page, and the person has given consent, is connected and has not paused capture or turned the site off.
```

**Remote code** : cocher « No, I am not using remote code ». Tout le code est dans le paquet ; l'extension n'appelle que `leonmemory.com` (`extension/lib/api.ts`) et n'exécute aucun texte reçu.

**Data usage**, premier groupe de cases (les types de données collectées). Les libellés exacts des cases ne sont écrits dans aucune page officielle. Le tableau suit la liste de la FAQ des données d'utilisateur (https://developer.chrome.com/docs/webstore/program-policies/user-data-faq, question 4, relue le 04/12), qui ne donne pas de définition par catégorie. Trois lignes n'y sont pas : « Web history », « User activity » et « Location » ; elles sont là au cas où l'écran les montre (à confirmer à l'écran). Si l'écran montre d'autres libellés, les rapprocher de cette liste et le noter ici.

| Case | Cocher ? | Ce que l'extension envoie vraiment |
|---|---|---|
| Personal communications | oui | le texte de vos messages et des réponses sur claude.ai et chatgpt.com |
| Website content and resources | oui | ce qu'elle lit dans les appels de conversation des deux sites (les requêtes de la page et les réponses du site) : les identifiants de la conversation et des messages, le titre ChatGPT, le texte des réponses |
| Authentication information | oui | le jeton Leon de la personne (tiré par « Sign in » ou collé), gardé dans le stockage de l'extension et envoyé à leonmemory.com à chaque appel ; c'est aussi `authenticationInfo` chez Firefox (`extension/lib/manifest.ts`) |
| User-generated content | à décider par Amos | le texte que la personne écrit dans ses messages, déjà déclaré sous « Personal communications » ; la FAQ ne définit pas la catégorie (voir la fin du fichier) |
| Personally identifiable information | non | l'extension n'envoie ni nom, ni adresse, ni identifiant de la personne ; elle reçoit de Leon le nom, l'e-mail et l'identifiant du compte, le nom et l'identifiant de l'espace, pour afficher l'espace et l'e-mail et rattacher les échanges en attente au bon compte, sans les envoyer ailleurs. Ce que la personne écrit elle-même dans ses messages relève de « Personal communications » |
| Web browsing activity (ou « Web history ») | non (décidé par Amos le 09/12) | aucune adresse de page, aucune liste de pages visitées ; mais l'identifiant que le site donne à la conversation captée, qui peut aussi figurer dans l'adresse de la conversation (voir la fin du fichier) |
| User activity (si la case existe) | non (décidé par Amos le 09/12) | ni clics, ni frappes, ni défilement ; le script ne suit que les appels de conversation des deux sites (voir la fin du fichier) |
| Form data | non | aucun champ de la page n'est lu : le message de la personne est lu dans la requête que le site envoie, et relève de « Personal communications » |
| Health information, Financial and payment information, Location (si la case existe) | à décider par Amos | l'extension ne cherche rien de tel et n'en lit pas à part ; un message peut en contenir, il relève de « Personal communications » (voir la fin du fichier) |

**Data usage**, second groupe de cases (les certifications Limited Use) : c'est Amos qui atteste ; ne les cocher qu'après les avoir lues à l'écran (leur texte n'est publié nulle part). D'après la règle (https://developer.chrome.com/docs/webstore/program-policies/limited-use), elles disent en substance : les données ne sont ni vendues ni transférées à des tiers hors des cas permis ; elles ne servent à rien d'étranger au but unique ; elles ne servent pas à juger une solvabilité ni à prêter. La page /privacy porte la déclaration exigée (« Chrome Web Store »). Deux transferts servent le but unique déclaré (« find them again by search », « get answers that use them ») : les passages envoyés au modèle de recherche, pour la recherche, et ceux envoyés au fournisseur du modèle d'IA, pour les réponses (/privacy, « AI processing »). Le but unique dit que ceux à qui la personne ouvre ses conversations et ses managers peuvent aussi les lire ; un relecteur peut tout de même le contester au nom de Limited Use (fin du fichier).

**Privacy policy** : `https://leonmemory.com/privacy`

### Onglet « Test instructions »

Facultatif, mais il le faut ici : rien ne marche sans compte Leon. Un seul texte, en anglais (aucune version par langue ; aucune limite publiée) ; 1549 caractères. Avant de coller, remplacer `ADRESSE` et `MOT_DE_PASSE` par les identifiants du compte de test du geste 14, et vérifier que ce compte n'a pas de double authentification.

```text
Leon needs an account on leonmemory.com. Test account (no two-factor authentication):
- Email: ADRESSE
- Password: MOT_DE_PASSE

1. Install the extension. Its options page opens in a tab on the consent screen. Click "I agree and continue".
2. A window opens on leonmemory.com. Sign in with the test account, then click "Authorize". The window closes, and the options page shows "Connected to <workspace> as <email>". If no window opens, click "Sign in" on the options page.
3. In a new tab, open chatgpt.com, signed in to a ChatGPT account of your own (the extension does not provide one), start a new conversation and send a short message. Wait until the reply is complete. claude.ai works the same way, with a claude.ai account of your own.
4. Click the Leon icon in the toolbar: the popup shows "Connected" and the time of the last capture next to ChatGPT.
5. Open https://leonmemory.com, signed in with the test account, and search for a word of your message: the conversation is among the results (it can take a minute to appear).

Other paths:
- Personal token: on leonmemory.com, open Settings, Assistants, "Browser extension", and create a personal token from the link "a personal token". Paste it into the "Personal token" field of the extension options, then click "Save token" and "Test connection".
- Controls: the popup has a switch for each site and "Pause capture". The options page has "Sign out", which disconnects the extension.
- Nothing is captured in private windows: the extension is not allowed there (incognito: not_allowed).
```

### Onglet « Distribution »

- **Visibility : à décider par Amos.** Les choix de l'écran : « Public » (listée pour tous), « Unlisted » (pas de fiche listée, installable par qui a l'adresse), « Private » (testeurs de confiance, groupes Google ou un domaine Workspace). Les trois passent la même relecture. Pour mémoire, A2 (19/11) disait « publique dès le début ».
- **Regions : à décider par Amos.** « All regions », ou des pays choisis, ou toutes moins des exclusions.
- Rien de payant : le paiement du Store est arrêté.
- À l'envoi (« Submit for Review »), décocher la publication automatique, comme le prévoit le geste 17, puis publier à la main dans les 30 jours après l'accord.

## addons.mozilla.org

Le module existe déjà (version non listée 0.9.0, `leon@leonmemory.com`) : la version listée s'envoie comme nouvelle version de ce module, « On this site » (geste 18), avec le zip Firefox et le zip des sources du geste 13. À la question « Do You Need to Submit Source Code? » : oui (le paquet est construit par WXT et Vite). À « Which applications is this version compatible with? » : cocher Firefox seul, pas Firefox for Android (l'extension ne vise pas Firefox pour Android, P1 ; aucune clé `gecko_android` dans le manifeste ; l'écran de données intégré de Firefox n'existe sur Android que depuis la version 142, https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/).

L'écran « Describe Add-on » est dans la langue par défaut du paquet (anglais). Les champs de texte (nom, résumé, description, politique de confidentialité) sont traduisibles : la version française s'ajoute en éditant la fiche après l'envoi, si l'écran le propose (non vérifié).

**Name** : `Leon`

**Add-on URL** (lettres, chiffres, `-`, `_`) : **à décider par Amos**, s'il n'a pas déjà été fixé par l'envoi non listé : `leon` s'il est libre, sinon `leon-memory`.

**Summary** (250 caractères au plus selon la documentation ; mais si l'écran s'appelle « Name and Summary », nom et résumé ont ensemble 70 caractères au plus, donc 66 pour le résumé avec « Leon ») :

- version courte, qui tient dans les deux cas : anglais (60 caractères) « Saves your claude.ai and ChatGPT chats to your Leon account. » ; français (63 caractères) « Garde vos échanges claude.ai et ChatGPT dans votre compte Leon. »
- version longue, seulement si l'écran permet 250 caractères : anglais (209 caractères) « Saves your claude.ai and ChatGPT conversations to your Leon account (leonmemory.com), after your consent, so you can find them again by search. Attachments are never sent, and it never runs in private windows. » ; français (241 caractères) « Garde vos conversations claude.ai et ChatGPT dans votre compte Leon (leonmemory.com), après votre accord, pour que vous les retrouviez par la recherche. Les pièces jointes ne partent jamais, et l’extension ne tourne jamais en fenêtre privée. »

**Description** : le même texte que la fiche Chrome, plus haut (anglais 1952 caractères, français 2129 ; aucune limite maximale publiée ; l'essentiel tient dans les 250 premiers caractères). Mozilla demande que la fiche dise ce que l'extension transmet : c'est la partie « What is sent ». Les lignes qui commencent par « - » s'affichent en liste.

**This add-on is experimental** : non (sinon la fiche est moins visible).

**This add-on requires payment, non-free services or software, or additional hardware** : non, tant que Leon est gratuit pendant le pilote (page /terms, « Price ») ; à revoir dès que Leon devient payant.

**Categories, Firefox** (deux au plus selon la documentation ; le code d'AMO en accepte trois ; « Other » ne se combine avec aucune autre) : **à décider par Amos**. Liste officielle (https://mozilla.github.io/addons-server/topics/api/categories.html) : Alerts & Updates, Appearance, Bookmarks, Download Management, Feeds, News & Blogging, Games & Entertainment, Language Support, Photos, Music & Videos, Privacy & Security, Search Tools, Shopping, Social & Communication, Tabs, Web Development, Other. Aucune ne décrit exactement une extension qui garde des conversations d'IA dans un compte. Proposition : « Social & Communication » seule (l'extension lit des messages de discussion) ; autre choix : « Search Tools » (la recherche se fait dans Leon, pas dans l'extension : la description le dit) ; ou « Other » seule.

**Categories, Firefox for Android** : aucune, si l'écran les demande : l'extension ne vise pas Firefox pour Android (P1 ; aucune clé `gecko_android` dans le manifeste).

**Support email** : `support@leonmemory.com`

**Support website** : `https://leonmemory.com`

**License** : « All Rights Reserved » (le premier choix de la liste).

**This add-on has a privacy policy** : cocher. Le champ attend le texte de la politique (Mozilla demande le texte entier dans la fiche, et recommande aussi un lien) : le texte ci-dessous reprend la rubrique « Browser extension » de /privacy, précédée d'une phrase avec le lien vers la politique entière, sans le paragraphe « Chrome Web Store » (propre à Google), avec le renvoi aux autres rubriques réécrit en texte (les liens de la page ne passent pas) et les points de la liste en tirets (6041 caractères ; aucune limite publiée). Il suit la page : si la page change, ce texte change avec elle.

```text
This is the "Browser extension" section of Leon's Privacy Policy. The full policy, which applies to this extension and to everything else in Leon, is at https://leonmemory.com/privacy

Leon's browser extension saves your conversations on claude.ai and chatgpt.com to your Leon account. It works only on these two sites and reads nothing on other websites. It reads none of your conversations until you have accepted its consent screen ("I agree and continue") and connected it to your Leon account, and none while capture is paused or turned off for that site.

For each message you send on one of these sites, the extension sends Leon, at leonmemory.com:
- the text of your message and of the reply;
- the identifiers the site gives the conversation and the two messages, so that an exchange is stored once and stays with its conversation;
- on ChatGPT, the title of the conversation, when ChatGPT sends one;
- which of the two sites it comes from, and the time it was captured.

Each message is cut at 20,000 characters. The extension never sends the address of the page, attachments, or the reasoning and tool calls of the AI model; the conversation identifier it sends can also appear in the conversation's address. Before an exchange is stored in the extension or sent, the API keys and tokens it recognizes are masked, in the messages and in the title, and Leon masks them again when it receives them; a secret written in ordinary words may not be recognized. Until they are sent, captured exchanges wait in the extension's storage in your browser. The extension never runs in private windows.

How it reads them. A script of the extension runs in the claude.ai and chatgpt.com pages. It reads the messages you send and the replies the site sends back to your browser, as they arrive in the tab, only while you have accepted the consent screen, the extension is connected, and capture is neither paused nor turned off for that site. It stops reading as soon as it learns that one of these is no longer true; the rest of the time, the page's calls pass through it unread. The claude.ai or chatgpt.com page could turn this reading on by itself, even then: the script would only read that page's own calls, in your tab, and nothing would be kept or sent, because the extension checks these conditions again first. It changes nothing that the page shows, sends or receives. All of the extension's code is in the package you install: it loads no code from elsewhere, and it calls no server other than leonmemory.com.

Why, and who can read them. Leon stores and indexes your conversations so you can find them through search in Leon and get answers that use them. A captured conversation can be read by you, by the people you open your conversations to and, on the Leon website, by the managers above you: it isn't shared with your team. To make them searchable, Leon sends passages of them to a search model, and to answer your questions and theirs, it may send relevant passages to the provider of its AI model, as described in the full policy ("AI processing"). Its sections "Who receives data", "How long we keep data" and "Your rights" apply to these conversations as to the rest of your data.

Connecting the extension. With "Sign in", in the extension's options, a window of your browser opens on leonmemory.com, where you sign in if needed and click "Authorize". The extension creates its own token, and the page sees only a fingerprint of it. This token lets the extension do three things only: send your claude.ai and ChatGPT conversations to Leon, read your account's name, email address and identifier and your workspace's name and identifier (it shows you the workspace and the email address), and disconnect itself. It cannot read anything else in Leon.

You can instead paste a personal token, created in Leon's Settings, into the extension's "Personal token" field. That token opens much more: almost all of Leon's programming interface for your account, including reading what your account can see in Leon and writing notes.

Either token is kept in the extension's storage in your browser and sent to leonmemory.com with each call. Leon keeps only a hash of it (SHA-256) and its last four characters, which help you recognize it in Settings. Neither token expires: it works until it is revoked, or until you leave the workspace or delete your account.

Your controls. In the extension, you can turn capture off for each site and pause it at any time: while a site is off or capture is paused, nothing is read or captured there and the exchanges already waiting are not sent. After "Sign in", "Sign out" asks Leon to revoke the extension's token, then deletes the token, the account it shows and the exchanges not yet sent from the extension, even if Leon does not answer; if Leon does not confirm, the extension tells you to disconnect it in Leon's Settings. A pasted token is removed by emptying its field and saving; the extension never revokes it, so revoke it in Leon's Settings if you no longer use it. In Leon's Settings, under Assistants, the extension appears as "Browser extension", and "Disconnect" revokes its token. Once Leon refuses its token, the extension learns it the next time it reaches Leon, normally within a minute. From then on it reads nothing until it is connected again, and the exchanges still waiting in it are sent only if the same account is connected again. Removing the extension from your browser does not revoke its token. None of this deletes what the extension already sent: it stays in Leon until it is deleted.

Firefox. When you install the extension, Firefox lists the data the extension requires in three categories, in Firefox's words: "personal communications", the text of your messages and of the replies; "website content", what the extension reads from the two sites' conversation calls (the page's requests and the site's replies), such as the identifiers and titles of conversations; and "authentication information", your Leon token, sent to leonmemory.com with each call.
```

Version française de ce champ : **à décider par Amos**. La politique qui fait foi est en anglais seulement (décision du 04/12) ; une traduction dans ce champ serait une seconde politique à tenir à jour. Choix : laisser l'anglais seul (proposé), ou ajouter une traduction relue.

**Notes to Reviewer** (« Notes for Reviewers » ; visibles seulement de l'auteur et des relecteurs ; aucune limite publiée) : un seul texte, en anglais ; 5366 caractères. Remplacer `ADRESSE` et `MOT_DE_PASSE` avant de coller. Les instructions de construction reprennent `extension/build-firefox.md` sans les changer : si la notice change, ce texte suit.

```text
What the extension does
Leon saves the person's claude.ai and chatgpt.com conversations to their account on leonmemory.com. Before the person accepts the extension's consent screen and connects the extension to their account, the script in the page reads none of the sites' calls and nothing leaves the page. It sends only to leonmemory.com. The extension runs no remote code: all its code is in the package.

Test account (no two-factor authentication)
- Email: ADRESSE
- Password: MOT_DE_PASSE

How to try it
1. Install the add-on. Its options page opens on the consent screen. Click "I agree and continue".
2. A window opens on leonmemory.com. Sign in with the test account, then click "Authorize". The options page shows "Connected to <workspace> as <email>". If no window opens, click "Sign in" on the options page.
3. In a new tab, open chatgpt.com, signed in to a ChatGPT account of your own (the add-on does not provide one), and send a short message. Wait until the reply is complete. claude.ai works the same way.
4. The Leon popup shows the time of the last capture next to ChatGPT.
5. On https://leonmemory.com, signed in with the test account, search for a word of your message: the conversation is among the results (it can take a minute to appear).
Instead of "Sign in", you can paste a personal token, created on leonmemory.com in Settings, Assistants, "Browser extension", into the "Personal token" field of the options.

Data collection permissions
The manifest declares required: personalCommunications (the text of the messages and replies), websiteContent (what the extension reads from the two sites' conversation calls, the page's requests and the site's replies: conversation and message identifiers, the ChatGPT title) and authenticationInfo (the person's Leon token, sent to leonmemory.com in the Authorization header of each call).

Script in the page's world (MAIN)
To read a reply, a content script declared with world MAIN wraps the page's window.fetch on claude.ai and chatgpt.com only, at document_start. It reads nothing until the isolated content script tells it, with window.postMessage from the same window and origin, that the person has given consent, is connected and has not paused capture or turned the site off; until then, and as soon as one of these is no longer true, the page's calls pass through it unread. A call the page started before then is never read: capture starts with the page's next call; on claude.ai, whose replies arrive on a conversation stream the page keeps open, it starts with the next stream the page opens (another conversation or a reload). A token that Leon has refused counts as not connected: the background script learns it the next time it reaches Leon, normally within a minute, and a server that does not answer does not lift that refusal. Before reading a call it recognizes, and before posting an exchange, it checks that the isolated script is still there (a cancelable event that the isolated script cancels while the extension runs); if the extension was removed or reloaded, it turns itself off. While on, it reads a copy of the responses of the two sites' conversation calls, never delays or changes what the page sends or receives, changes nothing in the page's content (DOM), and posts each exchange to the page's own origin; the isolated content script checks the sender, the format, the site and the consent before relaying it to the background script, which checks the consent and settings again. The page could forge the signal and the presence check: it would only make the script read the page's own calls in its own tab, and nothing would leave without these checks.

Validator warning "The Function constructor is eval."
It comes from the Zod library (zod 4.6.7), which is in the package: Zod can test whether new Function is allowed (allowsEval in zod/v4/core/util.js, new Function("")) and, if it is, compile a faster parser from the extension's own schemas (zod/v4/core/doc.js). The extension turns both off: the first import of each of its five scripts (background, the two content scripts, options, popup) is extension/lib/zod-jitless.ts, which calls z.config({ jitless: true }) before any schema is built. With jitless, Zod skips the test and the compiled parser, so it never calls the Function constructor, in any script. The validator reads the code in the package, so it may still show this warning. No text received from a website or from the server is ever evaluated.

Source code and build
The sources archive holds extension/build-firefox.md, which gives these steps:
- Node.js 24 or later (engines in package.json); pnpm 11.0.8 (packageManager in package.json): npm install --global pnpm@11.0.8
- Our build machine differs from your default environment: macOS 26 on arm64, Node 26.5.0, pnpm 11.0.8.
- No .env file and no other environment variable is needed.
- From the root of the archive:
  pnpm install --frozen-lockfile
  pnpm ext:zip:firefox
- pnpm ext:zip:firefox runs exactly:
  WXT_PUBLIC_LEON_URL=https://leonmemory.com LEON_EXTENSION_STORE=1 wxt zip extension -b firefox
- Output: extension/.output/firefox-mv3/ (the unpacked extension, to compare with the submitted package), extension/.output/leon-<version>-firefox.zip (the submitted package), extension/.output/leon-<version>-sources.zip (the sources archive, written again by the same command).
```

**Version Notes** (après l'envoi, « Edit version ») : anglais « First listed version. Sign in to Leon from the extension, or paste a personal token. » ; français « Première version listée. Connectez-vous à Leon depuis l'extension, ou collez un jeton personnel. »

## Les captures d'écran à faire

Aucune n'est faite ici. Toutes avec des données inventées, jamais un vrai compte : un espace « Acme », une adresse e-mail inventée du domaine `example.com`, des messages inventés. Pas d'écran de claude.ai ni de chatgpt.com (leur interface et leur marque) : seulement les écrans de l'extension et de leonmemory.com. Une série en anglais, une en français (Chrome accepte des captures par langue). Chrome : 1280x800, plein cadre, coins carrés, 5 au plus. Mozilla : 1280x800 selon la documentation, mais 4:3 et 1000x750 au moins si l'écran l'exige (à vérifier à l'envoi ; prévoir alors une série en 1200x900).

1. **L'écran d'accord** (page d'options, section `#consent`) : le titre, ce qui est envoyé, ce qui ne l'est jamais, qui peut lire, « Decline » et « I agree and continue ».
2. **La fenêtre d'autorisation** sur leonmemory.com : « Connect the extension », la question avec l'espace « Acme » et l'adresse inventée, l'avertissement, « Authorize » et « Cancel ».
3. **Les options, connecté** : « Connected to Acme as <adresse inventée> », « Sign out », le champ « Personal token » vide, les deux interrupteurs de « Captured sites ».
4. **La petite fenêtre** : « Connected », l'heure de la dernière capture à côté de claude.ai et de ChatGPT, les interrupteurs, « Pause capture ».
5. **Le résultat dans Leon** : une recherche sur leonmemory.com, avec le compte de test, qui montre une conversation captée au texte inventé.

## Ce qui reste à décider par Amos

- les catégories (Chrome, Mozilla), la visibilité et les pays (Chrome), l'Official URL, la petite vignette, l'adresse courte de la fiche Mozilla, la version française du champ « privacy policy » de Mozilla : plus haut, avec les choix ;
- **la lecture par d'autres que la personne, et Limited Use.** Tranché le 04/12 pour le texte : le « Single purpose » dit maintenant que ceux à qui la personne ouvre ses conversations et, sur le site, ses managers en remontant peuvent aussi les lire et interroger Leon à leur sujet, comme l'écran d'accord et /privacy. Reste un risque, à faire voir à un juriste le jour où Amos en a un : la règle Limited Use dit « Do not allow humans to read user data, unless: », suivi de quatre exceptions dont les exemples visent l'équipe de l'éditeur, pas les managers ni les coéquipiers du client (https://developer.chrome.com/docs/webstore/program-policies/limited-use ; plan, « Risques ») ; un relecteur peut le contester. Les certifications Limited Use, c'est Amos qui les coche, après les avoir lues à l'écran ;
- **les données qu'un message peut contenir** (santé, paiement, position) : l'extension ne cherche rien de tel et n'en lit pas à part, mais elle envoie tout le texte des échanges, sans tri. Choix : (a) ne pas cocher ces cases, puisque ces données relèvent de « Personal communications » ; (b) les cocher par prudence ;
- **« User-generated content »** (dans la liste de la FAQ, sans définition) : (a) ne pas cocher, le texte des messages étant déjà déclaré sous « Personal communications » ; (b) cocher, puisque les messages sont un texte écrit par la personne ;
- une ligne « Leon is not affiliated with Anthropic or OpenAI. » dans les deux descriptions : aucune règle lue ne l'exige ; elle n'y est pas.

## Ce qu'Amos a décidé

- **Quand Leon refuse le jeton de l'extension (« Disconnect » dans ses Réglages, jeton révoqué), le script de la page ne lit plus** (décidé par Amos le 11/12). L'extension l'apprend à son prochain appel qui atteint Leon, en une minute d'ordinaire (l'arrière-plan appelle Leon chaque minute). Ce refus tient pendant une panne du serveur : seuls Leon qui accepte de nouveau le jeton, « Sign in » ou un autre jeton collé le lèvent. Les échanges déjà en attente restent dans l'extension et ne partent que si le même compte est reconnecté. Le script isolé revérifie ce refus avant de relayer un échange. /privacy (« How it reads them », « Your controls »), sa copie pour Mozilla et les notes pour les relecteurs le disent.
- **Le signal qui réveille le script de la page peut être imité par la page elle-même : on le garde ainsi, et on le dit** (décidé par Amos le 11/12, après une remarque de relecture). Ce signal passe par `window.postMessage`, que la page voit et peut poster elle-même : elle ferait alors lire à notre script ses propres appels, dans son onglet, sans accord. Rien n'en sortirait : le script isolé revérifie l'accord, la connexion, la pause et le site avant de relayer un échange, et l'arrière-plan revérifie avant de le garder. /privacy (« How it reads them »), sa copie pour Mozilla et les notes pour les relecteurs le disent. Un canal que la page ne pourrait pas imiter serait un chantier à part, à essayer dans Chrome et dans Zen.
- **« Web browsing activity » (Chrome), `browsingActivity` (Firefox) et « User activity » (si la case existe) : non cochées chez les deux magasins** (décidé par Amos le 09/12, une seule décision pour les deux ; le manifeste ne change pas). L'extension n'envoie aucune adresse de page ni liste de pages visitées, ni clics, ni frappes, ni défilement : pour chaque échange, elle envoie le site, l'heure, le titre ChatGPT et les identifiants que le site donne à la conversation et aux messages, celui de la conversation pouvant aussi figurer dans son adresse (sur chatgpt.com, il y figure ; /privacy et la description le disent) ; le risque reste celui que Mozilla écrit, un rejet pour mauvais classement (« Incorrect classification of data on the data collection consent will result in a review rejection », https://extensionworkshop.com/documentation/develop/best-practices-for-collecting-user-data-consents/).
