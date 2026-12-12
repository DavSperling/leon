import '../../lib/zod-jitless';
import { browser } from '#imports';
import { API_TOKEN_PATTERN, ViewerProfileSchema } from '../../../src/capture/api-contract';
import { deleteJeton, getMe, postOrdinateurs, SERVER_URL } from '../../lib/api';
import { browserStore } from '../../lib/browser-store';
import { t, translatePage } from '../../lib/i18n';
import { hasConsent, loadSettings, loadStatus, SETTINGS_KEY, STATUS_KEY } from '../../lib/settings';
import {
  acceptConsent,
  accountText,
  accountToShow,
  type PasteOutcome,
  pastedTokenField,
  type SignInDeps,
  type SignInOutcome,
  savePastedToken,
  signIn,
  signOut,
} from '../../lib/sign-in';
import { bindSiteSwitches, showSiteSwitches } from '../../lib/site-switches';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément #${id} absent de la page`);
  return element as T;
}

const tokenInput = byId<HTMLInputElement>('token');
const message = byId('token-message');
const signInMessage = byId('sign-in-message');

type Tone = 'ok' | 'error' | 'muted';

function say(text: string, tone: Tone, element = message): void {
  element.textContent = text;
  element.className = tone;
}

const SERVER_HOST = new URL(SERVER_URL).host;

const deps: SignInDeps = {
  store: browserStore,
  serverUrl: SERVER_URL,
  runtimeId: browser.runtime.id,
  getRedirectURL: () => browser.identity.getRedirectURL(),
  launchWebAuthFlow: (details) => browser.identity.launchWebAuthFlow(details),
  contains: (permissions) => browser.permissions.contains(permissions),
  exchange: postOrdinateurs,
  revoke: deleteJeton,
  random: (length) => crypto.getRandomValues(new Uint8Array(length)),
};

const AGAIN = t('Cliquez de nouveau sur « Se connecter ».', 'Click “Sign in” again.');
const NOTHING_SAVED = t('rien n’a été enregistré.', 'nothing was saved.');

function signInText(outcome: SignInOutcome): { text: string; tone: Tone } {
  switch (outcome.kind) {
    case 'connected':
      // Le bloc du compte dit « Connecté à … », mais il n'est pas annoncé : le message l'est, puis parle de l'ancien
      // jeton.
      if (outcome.previous === 'pasted') {
        return {
          text: t(
            'Extension connectée. Le jeton collé ne sert plus à l’extension. S’il ne sert plus ailleurs, révoquez-le dans les Réglages de Leon.',
            'Extension connected. The pasted token is no longer used by the extension. If nothing else uses it, revoke it in Leon’s Settings.',
          ),
          tone: 'muted',
        };
      }
      if (outcome.previous === 'revoke_failed') {
        return {
          text: t(
            'Extension connectée. L’ancienne connexion de l’extension n’a pas pu être coupée (le serveur ne l’a pas confirmé) : dans les Réglages de Leon, déconnectez l’ancienne carte « Extension navigateur », pas celle connectée à l’instant.',
            'Extension connected. The extension’s previous connection could not be cut (the server did not confirm it): in Leon’s Settings, disconnect the older “Browser extension” card, not the one connected just now.',
          ),
          tone: 'error',
        };
      }
      return { text: t('Extension connectée.', 'Extension connected.'), tone: 'ok' };
    case 'closed':
      return {
        text: t(
          `La fenêtre de connexion s’est fermée sans réponse de Leon : ${NOTHING_SAVED} ${AGAIN}`,
          `The sign-in window closed without an answer from Leon: ${NOTHING_SAVED} ${AGAIN}`,
        ),
        tone: 'error',
      };
    case 'mismatch':
      return {
        text: t(
          `La fenêtre de connexion a rendu une réponse inattendue : ${NOTHING_SAVED} ${AGAIN}`,
          `The sign-in window returned an unexpected answer: ${NOTHING_SAVED} ${AGAIN}`,
        ),
        tone: 'error',
      };
    case 'refused':
      return {
        text: t(
          `Connexion annulée sur la page de Leon : ${NOTHING_SAVED} Pour connecter l’extension, cliquez de nouveau sur « Se connecter ».`,
          `Sign-in cancelled on the Leon page: ${NOTHING_SAVED} To connect the extension, click “Sign in” again.`,
        ),
        tone: 'muted',
      };
    case 'access_removed':
      return {
        text: t(
          `Leon n’a pas accès à ${SERVER_HOST} : rien n’a été envoyé. Rendez cet accès dans les réglages de l’extension de votre navigateur (Firefox : about:addons, Leon, Permissions), puis cliquez de nouveau sur « Se connecter ».`,
          `Leon has no access to ${SERVER_HOST}: nothing was sent. Turn it back on in your browser’s extension settings (Firefox: about:addons, Leon, Permissions), then click “Sign in” again.`,
        ),
        tone: 'error',
      };
    case 'rejected':
      return {
        text: t(
          `Leon a refusé l’autorisation (elle ne vaut qu’une fois, pendant 2 minutes) : ${NOTHING_SAVED} ${AGAIN}`,
          `Leon refused the authorization (it is valid once, for 2 minutes): ${NOTHING_SAVED} ${AGAIN}`,
        ),
        tone: 'error',
      };
    case 'unreachable':
      return {
        text: t(
          `Serveur injoignable (${SERVER_HOST}) : ${NOTHING_SAVED} Vérifiez votre connexion, puis cliquez de nouveau sur « Se connecter ».`,
          `Server unreachable (${SERVER_HOST}): ${NOTHING_SAVED} Check your connection, then click “Sign in” again.`,
        ),
        tone: 'error',
      };
    case 'unexpected':
      return {
        text: t(
          `Leon n’a pas pu connecter l’extension (HTTP ${outcome.status}) : ${NOTHING_SAVED} ${AGAIN}`,
          `Leon could not connect the extension (HTTP ${outcome.status}): ${NOTHING_SAVED} ${AGAIN}`,
        ),
        tone: 'error',
      };
    case 'not_extension':
      return {
        text: outcome.revoked
          ? t(
              `Leon a répondu d’une façon inattendue : rien n’a été gardé, et l’autorisation a été révoquée. ${AGAIN}`,
              `Leon answered in an unexpected way: nothing was kept, and the authorization was revoked. ${AGAIN}`,
            )
          : t(
              'Leon a répondu d’une façon inattendue : rien n’a été gardé, mais l’autorisation n’a pas pu être révoquée. Révoquez-la dans les Réglages de Leon.',
              'Leon answered in an unexpected way: nothing was kept, but the authorization could not be revoked. Revoke it in Leon’s Settings.',
            ),
        tone: 'error',
      };
  }
}

const PASTE_TEXTS: Record<PasteOutcome, { text: string; tone: Tone }> = {
  saved: { text: t('Jeton enregistré.', 'Token saved.'), tone: 'ok' },
  removed: { text: t('Jeton retiré.', 'Token removed.'), tone: 'ok' },
  kept_signed_in: {
    text: t(
      'Le champ est vide : l’extension garde la connexion de « Se connecter ». Pour la retirer, cliquez sur « Se déconnecter ».',
      'The field is empty: the extension keeps its “Sign in” connection. To remove it, click “Sign out”.',
    ),
    tone: 'muted',
  },
  saved_revoke_failed: {
    text: t(
      'Jeton enregistré. La connexion de « Se connecter » n’a pas pu être coupée (le serveur ne l’a pas confirmé) : déconnectez-la dans les Réglages de Leon, « Extension navigateur ».',
      'Token saved. The “Sign in” connection could not be cut (the server did not confirm it): disconnect it in Leon’s Settings, “Browser extension”.',
    ),
    tone: 'error',
  },
};

// Champ vide avec un jeton tiré que Leon refuse : #connection-refused, au-dessus, dit déjà pourquoi et que faire.
const KEPT_REFUSED = {
  text: t('Le champ est vide : rien n’a changé.', 'The field is empty: nothing changed.'),
  tone: 'muted',
} as const;

// Le jeton enregistré pour lequel le champ a été rempli : un nouveau dessin ne touche pas ce que la personne tape tant
// que ce jeton ne change pas.
let filledFor: string | null | undefined;

async function render(): Promise<void> {
  const settings = await loadSettings(browserStore);
  const consented = hasConsent(settings);
  byId('consent').hidden = consented;
  // Un accord donné sur un texte plus ancien : on dit pourquoi l'écran revient.
  byId('consent-changed').hidden = consented || settings.consentAt === null;
  byId('settings').hidden = !consented;
  const status = await loadStatus(browserStore);
  // Le compte vient du serveur : textContent seulement.
  const account = accountToShow(settings, status);
  byId('account').hidden = account === null;
  byId('account').textContent = account ? accountText(account) : '';
  // Un jeton tiré que Leon refuse (« Déconnecter » dans les Réglages du site) : on dit pourquoi les deux boutons sont là.
  const refused = settings.signedIn && status.connection === 'unauthorized';
  // « Extension connectée. » parlait d'une connexion que Leon vient de refuser : le paragraphe passe de caché à montré.
  if (refused && byId('connection-refused').hidden) {
    signInMessage.textContent = '';
    // Le message du champ vide (« l'extension garde la connexion… ») parle de cette connexion ; tout autre message
    // reste (résultat d'un test, « Collez d'abord un jeton. », KEPT_REFUSED).
    if (message.textContent === PASTE_TEXTS.kept_signed_in.text) message.textContent = '';
  }
  byId('connection-refused').hidden = !refused;
  // « Se déconnecter » ne vaut que pour un jeton tiré, gardé même refusé, à côté de « Se connecter » revenu. Un jeton
  // collé se retire par son champ : « Se connecter » reste, pour passer à la connexion par le bouton.
  byId('signed-in').hidden = !settings.signedIn;
  byId('switch-account').hidden = account === null;
  byId('signed-out').hidden = settings.signedIn && account !== null;
  byId('no-account').hidden = account !== null || settings.signedIn;
  byId('server-url').textContent = SERVER_URL;
  if (settings.token !== filledFor) {
    filledFor = settings.token;
    tokenInput.value = pastedTokenField(settings);
    // « Jeton enregistré. » et « Extension déconnectée. » parlaient du jeton d'avant : ils ne servent plus. Les
    // gestionnaires redessinent avant de dire.
    message.textContent = '';
    signInMessage.textContent = '';
  }
  showSiteSwitches(document, settings);
}

// Une action à la fois, même entre deux onglets d'options : un second clic pendant la fenêtre n'en ouvre pas une autre,
// deux connexions ne se croisent pas (la première laisserait un jeton vivant sur le serveur), et la fin de « Se
// déconnecter » n'efface pas un jeton collé entre-temps. Un clic refusé ou une erreur inattendue se dit dans `element`
// au lieu d'un silence.
function oneAtATime(action: () => Promise<void>, element = signInMessage): Promise<void> {
  return navigator.locks.request('leon.sign-in', { ifAvailable: true }, async (lock) => {
    if (lock === null) {
      say(
        t(
          'Une autre opération est déjà en cours, ici ou dans un autre onglet : attendez sa fin (ou fermez la fenêtre de connexion de Leon), puis réessayez.',
          'Another operation is already in progress, here or in another tab: wait for it to finish (or close the Leon sign-in window), then try again.',
        ),
        'muted',
        element,
      );
      return;
    }
    try {
      await action();
    } catch {
      say(
        t(
          'Une erreur inattendue a interrompu l’opération. Rechargez cette page, puis réessayez.',
          'An unexpected error interrupted the operation. Reload this page, then try again.',
        ),
        'error',
        element,
      );
    }
  });
}

function showSignIn(outcome: SignInOutcome): void {
  const { text, tone } = signInText(outcome);
  say(text, tone, signInMessage);
}

// Le bouton cliqué peut disparaître avec son bloc : le focus va à celui qui reste à l'écran.
function focusAccountButton(): void {
  byId(byId('signed-out').hidden ? 'sign-out' : 'sign-in').focus();
}

async function describeConnection(token: string): Promise<{ text: string; ok: boolean }> {
  try {
    const response = await getMe(token);
    if (response.status === 401) {
      return {
        text: t('Jeton refusé par le serveur.', 'Token rejected by the server.'),
        ok: false,
      };
    }
    if (!response.ok)
      return {
        text: t(
          `Réponse inattendue du serveur (${response.status}).`,
          `Unexpected server response (${response.status}).`,
        ),
        ok: false,
      };
    const profile = ViewerProfileSchema.parse(await response.json());
    return {
      text: t(
        `Connecté en tant que ${profile.userName} (${profile.organizationName})`,
        `Connected as ${profile.userName} (${profile.organizationName})`,
      ),
      ok: true,
    };
  } catch {
    return {
      text: t(
        'Serveur injoignable ou réponse illisible.',
        'Server unreachable or unreadable response.',
      ),
      ok: false,
    };
  }
}

byId('accept').addEventListener('click', () =>
  oneAtATime(async () => {
    const outcome = await acceptConsent(deps, render);
    if (outcome !== null) {
      await render();
      showSignIn(outcome);
    }
    focusAccountButton();
  }),
);

byId('sign-in').addEventListener('click', () =>
  oneAtATime(async () => {
    say('', 'muted', signInMessage);
    const outcome = await signIn(deps);
    await render();
    showSignIn(outcome);
    focusAccountButton();
  }),
);

byId('sign-out').addEventListener('click', () =>
  oneAtATime(async () => {
    say('', 'muted', signInMessage);
    const revoked = await signOut(deps);
    await render();
    say(
      revoked
        ? t('Extension déconnectée.', 'Extension disconnected.')
        : t(
            'Extension déconnectée ici, mais le serveur ne l’a pas confirmé : déconnectez-la aussi dans les Réglages de Leon, « Extension navigateur ».',
            'Extension disconnected here, but the server did not confirm it: also disconnect it in Leon’s Settings, “Browser extension”.',
          ),
      revoked ? 'ok' : 'error',
      signInMessage,
    );
    focusAccountButton();
  }),
);

byId('refuse').addEventListener('click', () => {
  byId('refused').hidden = false;
});

byId('show-token').addEventListener('click', (event) => {
  const hidden = tokenInput.type === 'password';
  tokenInput.type = hidden ? 'text' : 'password';
  (event.currentTarget as HTMLButtonElement).textContent = hidden
    ? t('Masquer', 'Hide')
    : t('Voir', 'Show');
});

// Le jeton du champ, contrôlé par le motif ; null (avec un message) s'il est invalide.
function tokenFromField(): string | null {
  const token = tokenInput.value.trim();
  if (token !== '' && !API_TOKEN_PATTERN.test(token)) {
    say(
      t(
        "Ce jeton n'a pas le bon format (leon_ suivi de 43 caractères).",
        "This token isn't in the right format (leon_ followed by 43 characters).",
      ),
      'error',
    );
    return null;
  }
  return token;
}

byId('token-form').addEventListener('submit', (event) => {
  event.preventDefault();
  return oneAtATime(async () => {
    const token = tokenFromField();
    if (token === null) return;
    const outcome = await savePastedToken(deps, token === '' ? null : token);
    await render();
    const refused = (await loadStatus(browserStore)).connection === 'unauthorized';
    const { text, tone } =
      outcome === 'kept_signed_in' && refused ? KEPT_REFUSED : PASTE_TEXTS[outcome];
    say(text, tone);
  }, message);
});

byId('test-connection').addEventListener('click', async () => {
  const token = tokenFromField();
  if (token === null) return;
  if (token === '') {
    say(t("Collez d'abord un jeton.", 'Paste a token first.'), 'error');
    return;
  }
  say(t('Test en cours…', 'Testing…'), 'muted');
  const result = await describeConnection(token);
  say(result.text, result.ok ? 'ok' : 'error');
});

translatePage();
// O5 : la demande se perd en chemin pour un compte neuf (inscription, vérification, /welcome) : on le dit d'avance.
byId('no-account').textContent = t(
  `Pas de compte ? Créez-le sur ${SERVER_HOST}, puis cliquez de nouveau sur « Se connecter ».`,
  `No account yet? Create one on ${SERVER_HOST}, then click “Sign in” again.`,
);
byId('switch-account').textContent = t(
  `Pour changer de compte : cliquez sur « Se déconnecter », changez de compte sur ${SERVER_HOST}, puis cliquez sur « Se connecter ».`,
  `To switch accounts: click “Sign out”, switch accounts on ${SERVER_HOST}, then click “Sign in”.`,
);
bindSiteSwitches(document, () => {});
// L'arrière-plan note le compte et l'état (un refus après « Déconnecter » dans les Réglages du site), la petite fenêtre
// ou un autre onglet changent les réglages : la page ouverte suit.
browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (SETTINGS_KEY in changes || STATUS_KEY in changes)) void render();
});
void render();
