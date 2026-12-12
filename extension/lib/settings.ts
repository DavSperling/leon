import { z } from 'zod';
import { REJECT_REASONS, type RejectReason, SITES, type Site } from './exchange';

export const SETTINGS_KEY = 'leon.settings';
export const STATUS_KEY = 'leon.status';

// Version du texte de l'écran de consentement (entrypoints/options/index.html, section #consent). Un accord ne vaut
// que pour le texte qu'on a lu : donné sur une version plus ancienne, il ne permet plus de capter, et l'écran se
// réaffiche jusqu'au nouvel accord. 1 : premier jet (analyse par l'API d'Anthropic pour en extraire des faits) ;
// 2 : deuxième jet (le serveur garde et indexe la conversation, et peut envoyer des passages au fournisseur du
// modèle d'IA pour répondre aux questions) ; 3 : la conversation est lue aussi, sur le site, par les managers en
// remontant (0057), et leurs questions peuvent en envoyer des passages ; 4 : la conversation « peut être lue » par
// vous et, sur le site, par vos managers (décision d'Amos du 18/11 : un manager ne lit pas quand un interrupteur est
// coupé) ; 5 : la destination est nommée, Leon (leonmemory.com) au lieu de « votre serveur » (décision O4) ; 6 : la
// conversation est lue aussi par ceux à qui la personne ouvre ses conversations, et leurs questions peuvent en envoyer
// des passages (0109, partage de la mémoire) ; 7 : tout ce qui part est nommé (identifiants, titre ChatGPT, site, heure,
// jeton), la coupe à 20 000 caractères, le modèle de recherche ; plus « tel quel ». Un réglage enregistré avant les
// versions vaut 0.
// consent-version.test.ts lie le texte à cette version : changer le texte impose de la monter.
export const CONSENT_VERSION = 7;

export type KeyValueStore = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
};

// Le compte du jeton, tel que l'extension le montre : l'espace et l'e-mail.
const AccountSchema = z.object({ space: z.string(), email: z.string() });
export type Account = z.infer<typeof AccountSchema>;

const SettingsSchema = z.object({
  token: z.string().nullable().default(null),
  account: AccountSchema.nullable().default(null),
  // Vrai seulement pour un jeton tiré par « Se connecter » : l'extension ne révoque que ceux-là.
  signedIn: z.boolean().default(false),
  consentAt: z.string().nullable().default(null),
  consentVersion: z.number().int().nonnegative().default(0),
  sites: z.object({ claude_ai: z.boolean(), chatgpt: z.boolean() }).default({
    claude_ai: true,
    chatgpt: true,
  }),
  paused: z.boolean().default(false),
});
export type Settings = z.infer<typeof SettingsSchema>;

const CONNECTIONS = [
  'connected',
  'not_configured',
  'unauthorized',
  'unreachable',
  'unknown',
] as const;

const StatusSchema = z.object({
  lastCaptureAt: z.partialRecord(z.enum(SITES), z.string()).default({}),
  // Le dernier échange non capté de chaque site : sa raison et son heure, sans aucun contenu.
  lastRejection: z
    .partialRecord(z.enum(SITES), z.object({ reason: z.enum(REJECT_REASONS), at: z.string() }))
    .default({}),
  connection: z.enum(CONNECTIONS).default('unknown'),
  pending: z.number().int().default(0),
});
export type CaptureStatus = z.infer<typeof StatusSchema>;

// Le dernier rejet d'un site, s'il est plus récent que sa dernière capture (après, la capture a repris).
export function rejectionToShow(status: CaptureStatus, site: Site): RejectReason | null {
  const rejection = status.lastRejection[site];
  const capturedAt = status.lastCaptureAt[site];
  if (!rejection) return null;
  if (capturedAt !== undefined && Date.parse(capturedAt) >= Date.parse(rejection.at)) return null;
  return rejection.reason;
}

// Les données viennent du stockage du navigateur : on les relit par le schéma, jamais à l'aveugle.
export async function loadSettings(store: KeyValueStore): Promise<Settings> {
  return SettingsSchema.parse((await store.get(SETTINGS_KEY)) ?? {});
}

// Les pages et l'arrière-plan relisent puis réécrivent la même clé en entier : sans verrou, l'écriture de l'un
// effacerait celle que l'autre vient de faire. Ils ont la même origine, donc les mêmes verrous.
function exclusive<T>(key: string, update: () => Promise<T>): Promise<T> {
  return navigator.locks.request(key, update);
}

export function saveSettings(store: KeyValueStore, patch: Partial<Settings>): Promise<Settings> {
  return exclusive(SETTINGS_KEY, async () => {
    const settings = { ...(await loadSettings(store)), ...patch };
    await store.set(SETTINGS_KEY, settings);
    return settings;
  });
}

// L'accord donné sur le texte actuel de l'écran de consentement (ou sur un plus récent).
export function hasConsent(settings: Settings): boolean {
  return settings.consentAt !== null && settings.consentVersion >= CONSENT_VERSION;
}

// Sans jeton, un échange n'a pas de compte : il partirait avec le premier jeton venu, peut-être d'un autre compte.
export function canCapture(settings: Settings, site: Site): boolean {
  return (
    settings.token !== null && hasConsent(settings) && !settings.paused && settings.sites[site]
  );
}

// /me ne vaut que pour le jeton avec lequel on l'a appelé, qui a pu changer pendant l'appel. Rien n'est écrit quand
// rien ne change : chaque écriture des réglages relance l'arrière-plan, qui rappelle /me.
export function refreshAccount(
  store: KeyValueStore,
  token: string,
  account: Account,
): Promise<void> {
  return exclusive(SETTINGS_KEY, async () => {
    const settings = await loadSettings(store);
    if (settings.token !== token) return;
    if (settings.account?.space === account.space && settings.account.email === account.email) {
      return;
    }
    await store.set(SETTINGS_KEY, { ...settings, account });
  });
}

export async function loadStatus(store: KeyValueStore): Promise<CaptureStatus> {
  return StatusSchema.parse((await store.get(STATUS_KEY)) ?? {});
}

// Ce que les deux scripts de contenu vérifient avant de lire une page et avant de relayer un échange : les réglages
// (canCapture) et un jeton que Leon n'a pas refusé (« Disconnect » dans ses Réglages). Le refus coupe tout tant qu'il
// est noté : flush.ts le garde pendant une panne ; Leon qui accepte le jeton, ou un autre jeton, le lève.
export async function captureAllowed(store: KeyValueStore, site: Site): Promise<boolean> {
  return (
    canCapture(await loadSettings(store), site) &&
    (await loadStatus(store)).connection !== 'unauthorized'
  );
}

// L'état à réécrire. Hors schéma, on repart des défauts : sinon plus rien ne pourrait l'écrire, et la lecture des
// pages, qu'un état illisible coupe (bridge.ts), ne reprendrait jamais.
async function statusToRewrite(store: KeyValueStore): Promise<CaptureStatus> {
  const stored = StatusSchema.safeParse((await store.get(STATUS_KEY)) ?? {});
  return stored.success ? stored.data : StatusSchema.parse({});
}

// `forToken` : l'état ne vaut que pour ce jeton, vérifié sous le verrou de l'état : un envoi fait avec l'ancien jeton
// n'écrit plus rien une fois le nouveau enregistré (saveToken). `patch` peut se calculer sur l'état relu sous ce
// verrou : lu avant, il a pu être remplacé entre-temps.
export function saveStatus(
  store: KeyValueStore,
  patch: Partial<CaptureStatus> | ((previous: CaptureStatus) => Partial<CaptureStatus>),
  forToken?: string | null,
): Promise<void> {
  return exclusive(STATUS_KEY, async () => {
    if (forToken !== undefined && (await loadSettings(store)).token !== forToken) return;
    const previous = await statusToRewrite(store);
    await store.set(STATUS_KEY, {
      ...previous,
      ...(typeof patch === 'function' ? patch(previous) : patch),
    });
  });
}

// Un autre jeton (« Se connecter », jeton collé ou retiré) : écrit, puis l'état de la connexion remis à « inconnu »,
// les deux sous le verrou de l'état. Le refus noté valait pour l'ancien jeton, et une panne ne le lève pas. Un envoi
// fait avec le nouveau jeton attend ce verrou : il ne reprend pas le refus de l'ancien, et le sien n'est pas effacé.
// Le verrou des réglages est pris sous celui de l'état, jamais l'inverse.
export function saveToken(
  store: KeyValueStore,
  patch: Pick<Settings, 'token' | 'account' | 'signedIn'>,
): Promise<void> {
  return exclusive(STATUS_KEY, async () => {
    await saveSettings(store, patch);
    await store.set(STATUS_KEY, { ...(await statusToRewrite(store)), connection: 'unknown' });
  });
}
