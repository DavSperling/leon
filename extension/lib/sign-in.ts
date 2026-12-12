import { ComputerResponseSchema, EXTENSION_TOKEN_NAME } from '../../src/capture/api-contract';
import { checkAccess } from './access';
import { t } from './i18n';
import { sha256Hex } from './outbox';
import {
  type Account,
  type CaptureStatus,
  CONSENT_VERSION,
  type KeyValueStore,
  loadSettings,
  type Settings,
  saveSettings,
  saveStatus,
} from './settings';

// « Se connecter » et « Se déconnecter » (W14). Ce qui dépend du navigateur arrive en paramètre, pour les tests. Le
// jeton tiré ne va qu'au magasin et à l'en-tête Authorization de `exchange` et `revoke` : jamais dans l'adresse de la
// page, ni dans ce que rendent ces fonctions (X7).
export type SignInDeps = {
  store: KeyValueStore;
  serverUrl: string;
  runtimeId: string; // sous Firefox, le gecko.id
  getRedirectURL: () => string;
  launchWebAuthFlow: (details: {
    url: string;
    interactive: boolean;
  }) => Promise<string | undefined>;
  contains: (permissions: { origins: string[] }) => Promise<boolean>;
  exchange: (token: string, code: string) => Promise<Response>;
  revoke: (token: string) => Promise<Response>;
  random: (length: number) => Uint8Array;
};

export type SignInOutcome =
  | {
      kind: 'connected';
      account: Account;
      previous: 'none' | 'pasted' | 'revoked' | 'revoke_failed';
    }
  | { kind: 'closed' | 'mismatch' | 'refused' | 'access_removed' | 'rejected' | 'unreachable' }
  | { kind: 'unexpected'; status: number }
  | { kind: 'not_extension'; revoked: boolean };

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

// Révoqué, ou déjà inconnu du serveur (401), comme la CLI ; faux si le serveur n'a pas répondu ainsi.
async function revokeToken(revoke: SignInDeps['revoke'], token: string): Promise<boolean> {
  try {
    const response = await revoke(token);
    return response.status === 204 || response.status === 401;
  } catch {
    return false;
  }
}

export async function signIn(deps: SignInDeps): Promise<SignInOutcome> {
  const token = `leon_${base64url(deps.random(32))}`;
  const etat = base64url(deps.random(16));
  // Exactement ces trois clés : le serveur refuse le lien d'une extension dès qu'une autre s'y trouve (X1).
  const page = new URL('/computer/authorize', deps.serverUrl);
  page.search = new URLSearchParams({
    extension: deps.runtimeId,
    etat,
    empreinte: await sha256Hex(token),
  }).toString();

  let returned: string | undefined;
  try {
    returned = await deps.launchWebAuthFlow({ url: page.href, interactive: true });
  } catch {
    // Fenêtre fermée, ou page qui ne s'est pas chargée : le navigateur rejette sans distinguer.
    return { kind: 'closed' };
  }
  if (returned === undefined) return { kind: 'closed' };
  // new URL, pas URL.parse : celui-ci n'existe que depuis Chrome 126.
  let answer: URL;
  try {
    answer = new URL(returned);
  } catch {
    return { kind: 'mismatch' };
  }
  // L'origine que le navigateur réserve à cette extension (X3) et l'etat qu'on vient de tirer : sinon, ce n'est pas la
  // réponse à cette demande.
  if (
    answer.origin !== new URL(deps.getRedirectURL()).origin ||
    answer.searchParams.get('etat') !== etat
  ) {
    return { kind: 'mismatch' };
  }
  if (answer.searchParams.get('refus') === '1') return { kind: 'refused' };
  const code = answer.searchParams.get('code');
  if (!code) return { kind: 'mismatch' };
  // Sans l'accès à l'origine du serveur (retirable sous Firefox 127 et plus), l'échange échouerait comme un serveur
  // injoignable : on le dit sans rien envoyer.
  if (!(await checkAccess(deps.serverUrl, deps.contains)).server) return { kind: 'access_removed' };

  let response: Response;
  try {
    response = await deps.exchange(token, code);
  } catch {
    // La réponse a pu se perdre après l'enregistrement sur le serveur (délai dépassé, connexion coupée) : ce jeton, que
    // plus rien ne garde, y laisserait une carte « Extension navigateur ». Révoqué au mieux, sans faire attendre.
    void revokeToken(deps.revoke, token);
    return { kind: 'unreachable' };
  }
  if (response.status === 401) return { kind: 'rejected' };
  if (response.status !== 201) {
    // Une passerelle (502, 504) peut répondre après l'enregistrement, et 409 dit que ce jeton y est déjà : révoqué au
    // mieux, comme ci-dessus. Un 401 tombe toujours avant l'enregistrement.
    void revokeToken(deps.revoke, token);
    return { kind: 'unexpected', status: response.status };
  }
  const body = ComputerResponseSchema.safeParse(await response.json().catch(() => null));
  // Le serveur a enregistré ce jeton, mais pas comme un jeton d'extension (X5), ou on ne sait pas comme quoi : on ne le
  // garde pas, et on ne le laisse pas vivre sur le serveur.
  if (!body.success || body.data.ordinateur !== EXTENSION_TOKEN_NAME) {
    return { kind: 'not_extension', revoked: await revokeToken(deps.revoke, token) };
  }

  const previous = await loadSettings(deps.store);
  const account = { space: body.data.espace, email: body.data.compte };
  // Le refus noté par l'arrière-plan valait pour l'ancien jeton : effacé une fois le nouveau écrit. Un envoi en cours
  // avec l'ancien jeton n'écrit plus son état dès que le jeton a changé (saveStatus le vérifie sous son verrou).
  await saveSettings(deps.store, { token, account, signedIn: true });
  await saveStatus(deps.store, { connection: 'unknown' });
  if (previous.token === null) return { kind: 'connected', account, previous: 'none' };
  // Un jeton collé peut servir ailleurs : l'extension ne révoque que ceux qu'elle a tirés (X7).
  if (!previous.signedIn) return { kind: 'connected', account, previous: 'pasted' };
  const revoked = await revokeToken(deps.revoke, previous.token);
  return { kind: 'connected', account, previous: revoked ? 'revoked' : 'revoke_failed' };
}

// « J'accepte et je continue » : l'accord, la page redessinée par `shown`, puis la connexion seulement si aucun jeton
// n'est enregistré, collé ou non. L'écran revient aussi quand CONSENT_VERSION monte : une extension déjà branchée ne
// change pas de jeton.
export async function acceptConsent(
  deps: SignInDeps,
  shown: () => Promise<void>,
): Promise<SignInOutcome | null> {
  const { token } = await saveSettings(deps.store, {
    consentAt: new Date().toISOString(),
    consentVersion: CONSENT_VERSION,
  });
  await shown();
  return token === null ? signIn(deps) : null;
}

// « Se déconnecter » : un jeton tiré est révoqué, puis tout est effacé, même si le serveur n'a pas répondu. Un jeton
// collé n'est jamais révoqué. Faux quand la révocation n'est pas confirmée : à faire dans Réglages.
export async function signOut(deps: Pick<SignInDeps, 'store' | 'revoke'>): Promise<boolean> {
  const { token, signedIn } = await loadSettings(deps.store);
  const revoked = signedIn && token !== null ? await revokeToken(deps.revoke, token) : true;
  await saveSettings(deps.store, { token: null, account: null, signedIn: false });
  return revoked;
}

export type PasteOutcome = 'saved' | 'removed' | 'kept_signed_in' | 'saved_revoke_failed';

// « Enregistrer le jeton », `token` null pour un champ vide. Le champ ne montre jamais un jeton tiré : vide, il ne le
// retire donc pas (c'est « Se déconnecter » qui le révoque). Un jeton collé par-dessus un jeton tiré révoque ce dernier,
// qui ne sert plus à rien.
export async function savePastedToken(
  deps: Pick<SignInDeps, 'store' | 'revoke'>,
  token: string | null,
): Promise<PasteOutcome> {
  const previous = await loadSettings(deps.store);
  if (token === null && previous.signedIn) return 'kept_signed_in';
  if (token !== previous.token) {
    // Le compte affiché était celui de l'ancien jeton ; l'arrière-plan relit celui du nouveau par /me.
    await saveSettings(deps.store, { token, account: null, signedIn: false });
    // Comme à « Se connecter » : un refus noté valait pour l'ancien jeton, et une panne du serveur ne le lève pas.
    await saveStatus(deps.store, { connection: 'unknown' });
    if (
      previous.signedIn &&
      previous.token !== null &&
      !(await revokeToken(deps.revoke, previous.token))
    ) {
      return 'saved_revoke_failed';
    }
  }
  return token === null ? 'removed' : 'saved';
}

// Le contenu du champ « Jeton personnel » : un jeton tiré n'y est jamais recopié, donc « Voir » ne le montre jamais.
export function pastedTokenField(settings: Settings): string {
  return settings.signedIn ? '' : (settings.token ?? '');
}

// Le compte que la page d'options et la petite fenêtre montrent, tiré ou collé, même en pause ou sans réponse du
// serveur. Un jeton que le serveur refuse (« Déconnecter » dans Réglages) ne branche plus rien : pas de compte.
export function accountToShow(settings: Settings, status: CaptureStatus): Account | null {
  return settings.token !== null && status.connection !== 'unauthorized' ? settings.account : null;
}

export function accountText(account: Account): string {
  return t(
    `Connecté à ${account.space} en tant que ${account.email}`,
    `Connected to ${account.space} as ${account.email}`,
  );
}
