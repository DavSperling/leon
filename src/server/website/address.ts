import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { decodeText } from '@/server/documents/documents';

// Le site d'une entreprise, saisi à l'onboarding puis lu par le serveur (worker.ts) : une adresse donnée par un
// utilisateur, donc une frontière de confiance. Rien ne part vers une adresse privée, de boucle, de lien local ou
// réservée, ni à la saisie, ni à chaque redirection, et la connexion se fait à l'adresse vérifiée (épinglée).

const PAGE_TIMEOUT_MS = 10_000;
const PAGE_MAX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;
const USER_AGENT = 'LeonBot/1.0 (company website reader)';

// Les plages IPv4 qui ne sont pas l'Internet public (RFC 6890).
const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // dont l'adresse des métadonnées du cloud
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // réservé, diffusion comprise
];
const blockedV4 = new BlockList();
for (const [network, prefix] of BLOCKED_V4) blockedV4.addSubnet(network, prefix, 'ipv4');

// En IPv6, seul 2000::/3 est routé sur Internet : ::1, fc00::/7, fe80::/10, ff00::/8 et les IPv4 mappées
// (::ffff:0:0/96) en sont dehors. Dedans, on écarte la documentation, 6to4 et Teredo, qui portent une IPv4.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList();
for (const [network, prefix] of [
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const)
  blockedV6.addSubnet(network, prefix, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, 'ipv4');
  if (family === 6) return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
  return false;
}

// Un nom d'hôte public : au moins un point, ni localhost, ni un nom réservé aux réseaux internes.
const hostAllowed = (hostname: string): boolean =>
  hostname.includes('.') &&
  !/(^|\.)(localhost|local|internal|localdomain|home\.arpa)\.?$/i.test(hostname);

// La saisie de l'onboarding : `exemple.fr` ou `https://exemple.fr/chemin` → `https://exemple.fr/chemin`. Null pour
// tout ce qui n'est pas un simple site public en http(s) : identifiants, port, adresse IP, nom interne.
export function normalizeWebsite(input: string): string | null {
  const raw = input.trim();
  if (raw === '' || raw.length > 200 || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/\.$/, '');
  if (isIP(host.replace(/^\[|\]$/g, '')) || !hostAllowed(host)) return null;
  return `https://${host}${url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')}`;
}

export class BlockedAddressError extends Error {
  override name = 'BlockedAddressError';
}

// Avant chaque requête, redirections comprises : http(s), sans identifiants, port par défaut, un nom public dont
// toutes les adresses sont publiques. Rend l'adresse à laquelle se connecter.
export async function publicAddress(url: URL): Promise<{ address: string; family: 4 | 6 }> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new BlockedAddressError('protocol');
  if (url.username || url.password || url.port)
    throw new BlockedAddressError('credentials or port');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new BlockedAddressError('address');
    return { address: host, family: isIP(host) as 4 | 6 };
  }
  if (!hostAllowed(host)) throw new BlockedAddressError('host');
  const addresses = await lookup(host, { all: true, verbatim: true });
  // Une seule adresse privée suffit à refuser : le nom ne doit pas pouvoir mener à l'intérieur.
  if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address)))
    throw new BlockedAddressError('address');
  const [first] = addresses as [{ address: string; family: number }];
  return { address: first.address, family: first.family === 6 ? 6 : 4 };
}

export type RawResponse = { status: number; location: string | null; html: string | null };

// Une requête GET, connectée à `pinned` (lookup remplacé : pas de seconde résolution, donc pas de rebinding DNS), le
// nom gardé pour TLS. Le corps n'est lu que pour du text/html non compressé, jusqu'à 1 Mo ; 10 s en tout.
export function requestOnce(
  url: URL,
  pinned: { address: string; family: 4 | 6 },
): Promise<RawResponse> {
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = send(
      url,
      {
        method: 'GET',
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html',
          'accept-encoding': 'identity',
        },
        lookup: (_hostname, options, callback) => {
          // Node demande parfois toutes les adresses (autoSelectFamily) : la même, sous les deux formes.
          if ((options as { all?: boolean }).all)
            (callback as (e: null, a: { address: string; family: number }[]) => void)(null, [
              pinned,
            ]);
          else callback(null, pinned.address, pinned.family);
        },
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const type = String(res.headers['content-type'] ?? '');
        const encoding = String(res.headers['content-encoding'] ?? 'identity');
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location: res.headers.location ?? null, html: null });
        }
        if (status !== 200 || !/^text\/html\b/i.test(type) || encoding !== 'identity') {
          res.destroy();
          return resolve({ status, location: null, html: null });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          // Au-delà d'1 Mo, on garde le début : la page est lue en partie.
          if (size > PAGE_MAX_BYTES) {
            chunks.push(chunk.subarray(0, chunk.length - (size - PAGE_MAX_BYTES)));
            res.destroy();
            // Sans le dernier caractère UTF-8 s'il est tranché : il ferait lire toute la page en Windows-1252.
            const bytes = Buffer.concat(chunks);
            let lead = bytes.length - 1;
            while (lead > bytes.length - 4 && lead > 0 && ((bytes[lead] ?? 0) & 0xc0) === 0x80)
              lead--;
            const first = bytes[lead] ?? 0;
            const width = first >= 0xf0 ? 4 : first >= 0xe0 ? 3 : first >= 0xc0 ? 2 : 1;
            const end = bytes.length - lead < width ? lead : bytes.length;
            resolve({ status, location: null, html: decodeText(bytes.subarray(0, end)) });
          } else chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({ status, location: null, html: decodeText(Buffer.concat(chunks)) }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Une page HTML, au plus trois redirections, chacune revérifiée. Null pour une page qui n'est pas du HTML lisible.
// `url` : l'adresse finale, à laquelle se rapportent les liens de la page.
export async function fetchPage(
  start: URL,
  send: typeof requestOnce = requestOnce,
): Promise<{ url: URL; html: string } | null> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await send(url, await publicAddress(url));
    if (response.location === null)
      return response.html === null ? null : { url, html: response.html };
    url = new URL(response.location, url);
  }
  return null;
}
