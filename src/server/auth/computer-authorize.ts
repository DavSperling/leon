import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AUTHORIZE_USAGES } from '@/capture/api-contract';
import { env } from '@/server/env';
import { oauthReturnPath } from '@/server/oauth/authorize';
import { AUTHORIZE_PATH } from '@/server/oauth/metadata';

// Les paramètres de la page d'autorisation (K3 du plan « CLI sans clone »), qu'on les lise dans l'adresse de la page,
// dans le formulaire de l'action ou dans le champ de retour de la connexion : une seule règle, partout.
// Le retour se bâtit ici, à partir du port entier validé ou d'un identifiant de EXTENSION_IDS ; aucune adresse reçue
// ne s'y retrouve.

// `usages` (T64, C16 du plan de la mémoire à disposition) : les cases que `leon setup` demande, séparées par des
// virgules. Facultatif, et jamais une raison de refuser le lien : une valeur que la page ne sait pas montrer (une CLI
// plus récente), un doublon ou une forme inattendue (paramètre répété, texte trop long) sont écartés. Absent quand il
// n'en reste aucune : l'adresse rebâtie est alors celle d'avant.
const UsagesSchema = z
  .string()
  .max(200)
  .transform((value) => {
    const asked = value.split(',');
    const shown = AUTHORIZE_USAGES.filter((usage) => asked.includes(usage));
    return shown.length > 0 ? shown : undefined;
  })
  .optional()
  .catch(undefined);

const ProofSchema = z.object({
  etat: z.string().regex(/^[A-Za-z0-9_-]{22,64}$/),
  empreinte: z.string().regex(/^[0-9a-f]{64}$/), // SHA-256 du jeton, comme hashApiToken
});
const ParamsSchema = ProofSchema.extend({
  // 1024 à 65535, en chiffres seuls : « 1234@evil.example », « 0x4d2 » ou « 04242 » n'en sont pas.
  port: z
    .string()
    .regex(/^[1-9]\d{3,4}$/)
    .transform(Number)
    .pipe(z.number().min(1024).max(65535)),
  usages: UsagesSchema,
});
// Un ordinateur (`port`) ou une extension (X1 du plan de l'extension), jamais les deux.
type ComputerParams = z.output<typeof ParamsSchema> & { extension?: undefined };
export type AuthorizeParams =
  | ComputerParams
  | (z.output<typeof ProofSchema> & {
      extension: ExtensionTarget;
      port?: undefined;
      usages?: undefined;
    });

// `raw` : ce qu'on a lu (searchParams, FormData…), qui peut porter d'autres clés ; une valeur nulle compte comme
// absente (un champ que le formulaire n'a pas). Sans `extension`, un ordinateur : null si le port, l'etat ou
// l'empreinte est invalide, les autres clés sont ignorées. Avec `extension`, exactement les trois clés de X1 : un port,
// des usages, une adresse de retour ou toute autre clé refusent le lien, comme un identifiant hors de la liste.
export function parseAuthorizeParams(raw: Record<string, unknown>): AuthorizeParams | null {
  const { extension, etat, empreinte, port, usages, ...rest } = raw;
  if (extension == null) {
    const parsed = ParamsSchema.safeParse({ port, etat, empreinte, usages });
    return parsed.success ? parsed.data : null;
  }
  if ([port, usages, ...Object.values(rest)].some((value) => value != null)) return null;
  const target = acceptedExtensionIds().find(({ id }) => id === extension);
  const parsed = ProofSchema.safeParse({ etat, empreinte });
  return target && parsed.success ? { extension: target, ...parsed.data } : null;
}

// La signature d'un ordinateur d'abord : sous l'union seule, TypeScript perd le type des cases d'un tableau écrit en
// ligne à côté d'un objet étalé (`{ ...params, usages: ['lecture'] }`).
export function authorizeQuery(params: ComputerParams): string;
export function authorizeQuery(params: AuthorizeParams): string;
export function authorizeQuery(params: AuthorizeParams) {
  const { etat, empreinte } = params;
  return new URLSearchParams(
    params.extension
      ? { extension: params.extension.id, etat, empreinte }
      : {
          port: String(params.port),
          etat,
          empreinte,
          ...(params.usages ? { usages: params.usages.join(',') } : {}),
        },
  ).toString();
}

export function authorizePath(params: ComputerParams): string;
export function authorizePath(params: AuthorizeParams): string;
export function authorizePath(params: AuthorizeParams) {
  return `/computer/authorize?${authorizeQuery(params)}`;
}

export type ExtensionBrowser = 'chrome' | 'firefox';
export type ExtensionTarget = { browser: ExtensionBrowser; id: string };

// X2 : les extensions que la page sait autoriser. `store` : sous Chrome, l'identifiant de l'article du Store, relevé
// dans sa console le 29/11 ; sous Firefox, le gecko.id des magasins, accepté par Mozilla le 27/11. `dev` :
// sous Chrome, l'identifiant que donne la clé publique de extension/lib/extension-keys.ts ; sous Firefox, un gecko.id
// choisi. src/test/contracts/extension-id.test.ts relie chacun à sa clé, au manifeste et à son retour.
export const EXTENSION_IDS: Record<ExtensionBrowser, { store: string | null; dev: string }> = {
  chrome: { store: 'ocmgidmbcbmpkadaopchmagepadlmoeo', dev: 'paafilgmaeadhbpfibjpiffhgkjpjani' },
  firefox: { store: 'leon@leonmemory.com', dev: 'leon-dev@leonmemory.com' },
};

// Ceux des magasins partout, une fois remplis. Ceux de développement seulement là où NODE_ENV dit « development » ou
// « test » : une extension de développement s'installe sans magasin, n'importe qui peut en charger une avec la même
// clé ou le même gecko.id, et un NODE_ENV absent ou mal écrit en ligne ne doit pas les ouvrir.
export function acceptedExtensionIds({
  production = env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test',
  ids = EXTENSION_IDS,
} = {}): ExtensionTarget[] {
  return (['chrome', 'firefox'] as const).flatMap((browser) =>
    [ids[browser].store, production ? null : ids[browser].dev]
      .filter((id) => id !== null)
      .map((id) => ({ browser, id })),
  );
}

// X3 : l'adresse que le navigateur réserve à l'extension. Firefox : le SHA-1 des octets UTF-8 du gecko.id, en
// hexadécimal, comme getRedirectURL (toolkit/components/extensions/child/ext-identity.js).
const extensionReturn = ({ browser, id }: ExtensionTarget) =>
  browser === 'chrome'
    ? `https://${id}.chromiumapp.org/`
    : `https://${createHash('sha1').update(id, 'utf8').digest('hex')}.extensions.allizom.org/`;

// « Autoriser » : le code signé ; « Annuler » : refus=1. Pour un ordinateur, toujours http://127.0.0.1:<port>/retour
// (la CLI n'écoute que là) ; pour une extension, son retour de X3, bâti depuis un identifiant de EXTENSION_IDS.
// Les cases n'y sont jamais : elles ne partent que dans la charge signée du code.
export function returnUrl(
  params: { port: number; etat: string } | { extension: ExtensionTarget; etat: string },
  outcome: { code: string } | 'refus',
) {
  const { etat } = params;
  const query = new URLSearchParams(
    outcome === 'refus' ? { refus: '1', etat } : { code: outcome.code, etat },
  );
  const base =
    'extension' in params
      ? extensionReturn(params.extension)
      : `http://127.0.0.1:${params.port}/retour`;
  return `${base}?${query}`;
}

// La section Mémoire des réglages (T55) : sa reconnexion (/sign-in?retour=memoire) y ramène, par cette seule valeur.
export const MEMORY_RETURN_PATH = '/settings#memoire';

// Où va la connexion qui suit une page d'autorisation sans session : le champ `retour` du formulaire revient d'un
// navigateur, donc il ne vaut rien tel quel. Pour un ordinateur ou une extension, on n'en garde que ses paramètres,
// revalidés ; pour un assistant (/oauth/authorize), la forme de la demande (oauthReturnPath, qui ne lit pas le client :
// la page le fait à chaque affichage). Dans les deux cas le chemin est rebâti. Ou la section Mémoire, valeur fixe. Tout
// autre contenu : l'accueil.
export function pathAfterSignIn(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (value === MEMORY_RETURN_PATH) return MEMORY_RETURN_PATH;
  const oauth = `${AUTHORIZE_PATH}?`;
  if (value.startsWith(oauth))
    return (
      oauthReturnPath(Object.fromEntries(new URLSearchParams(value.slice(oauth.length)))) ?? '/'
    );
  const prefix = '/computer/authorize?';
  if (!value.startsWith(prefix)) return '/';
  const params = parseAuthorizeParams(
    Object.fromEntries(new URLSearchParams(value.slice(prefix.length))),
  );
  return params ? authorizePath(params) : '/';
}
