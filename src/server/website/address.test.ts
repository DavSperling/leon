import { lookup } from 'node:dns/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockedAddressError,
  fetchPage,
  isPublicAddress,
  normalizeWebsite,
  publicAddress,
  type RawResponse,
  requestOnce,
} from './address';

// Aucune vraie résolution DNS : chaque test dit ce que le nom donne.
vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));
const resolves = (...addresses: string[]) =>
  vi
    .mocked(lookup)
    .mockResolvedValue(
      addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })) as never,
    );

beforeEach(() => vi.mocked(lookup).mockReset());

describe('normalizeWebsite', () => {
  it.each([
    ['exemple.fr', 'https://exemple.fr'],
    ['https://exemple.fr', 'https://exemple.fr'],
    ['http://exemple.fr/', 'https://exemple.fr'],
    ['  Exemple.FR/a-propos/  ', 'https://exemple.fr/a-propos'],
    ['https://www.exemple.fr/?utm=1#haut', 'https://www.exemple.fr'],
    ['http://exemple.fr:80', 'https://exemple.fr'],
  ])('%j → %j', (input, expected) => {
    expect(normalizeWebsite(input)).toBe(expected);
  });

  it.each([
    '',
    'localhost',
    'http://localhost:3000',
    'intranet',
    'nas.local',
    'api.internal',
    'https://user:pass@exemple.fr',
    'https://exemple.fr:8443',
    'ftp://exemple.fr',
    'javascript:alert(1)',
    '127.0.0.1',
    'http://169.254.169.254/latest',
    'http://[::1]/',
    'exemple .fr',
  ])('refuse %j', (input) => {
    expect(normalizeWebsite(input)).toBeNull();
  });
});

describe('isPublicAddress', () => {
  it.each(['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111'])('accepte %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '::ffff:10.0.0.1',
    '::ffff:127.0.0.1',
    '2001:db8::1',
    'pas-une-adresse',
  ])('refuse %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});

describe('publicAddress', () => {
  it("rend l'adresse résolue d'un nom public", async () => {
    resolves('93.184.216.34');
    expect(await publicAddress(new URL('https://exemple.fr/'))).toEqual({
      address: '93.184.216.34',
      family: 4,
    });
  });

  it('refuse un nom dont une seule des adresses est privée', async () => {
    resolves('93.184.216.34', '10.0.0.5');
    await expect(publicAddress(new URL('https://exemple.fr/'))).rejects.toThrow(
      BlockedAddressError,
    );
  });

  it.each([
    'http://169.254.169.254/latest/meta-data',
    'http://[::ffff:127.0.0.1]/',
    'https://exemple.fr:8443/',
    'https://a:b@exemple.fr/',
    'file:///etc/passwd',
    'http://localhost/',
    'http://printer.local/',
  ])('refuse %s sans résoudre', async (url) => {
    await expect(publicAddress(new URL(url))).rejects.toThrow(BlockedAddressError);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe('fetchPage', () => {
  const html = (body: string): RawResponse => ({ status: 200, location: null, html: body });
  const redirect = (location: string): RawResponse => ({ status: 301, location, html: null });

  it('suit une redirection en revérifiant la nouvelle adresse, et rend la page finale', async () => {
    resolves('93.184.216.34');
    const send = vi
      .fn<typeof requestOnce>()
      .mockResolvedValueOnce(redirect('/fr/'))
      .mockResolvedValueOnce(html('<p>Bonjour</p>'));

    const page = await fetchPage(new URL('https://exemple.fr/'), send);

    expect(page).toEqual({ url: new URL('https://exemple.fr/fr/'), html: '<p>Bonjour</p>' });
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(new URL('https://exemple.fr/fr/'), {
      address: '93.184.216.34',
      family: 4,
    });
  });

  it("refuse une redirection vers l'adresse des métadonnées du cloud", async () => {
    resolves('93.184.216.34');
    const send = vi
      .fn<typeof requestOnce>()
      .mockResolvedValue(redirect('http://169.254.169.254/latest'));

    await expect(fetchPage(new URL('https://exemple.fr/'), send)).rejects.toThrow(
      BlockedAddressError,
    );
    expect(send).toHaveBeenCalledOnce();
  });

  it('abandonne après trois redirections', async () => {
    resolves('93.184.216.34');
    const send = vi.fn<typeof requestOnce>().mockResolvedValue(redirect('/encore'));

    expect(await fetchPage(new URL('https://exemple.fr/'), send)).toBeNull();
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("rend null pour ce qui n'est pas du HTML", async () => {
    resolves('93.184.216.34');
    const send = vi
      .fn<typeof requestOnce>()
      .mockResolvedValue({ status: 200, location: null, html: null });

    expect(await fetchPage(new URL('https://exemple.fr/'), send)).toBeNull();
  });
});

// Un serveur local, joint à l'adresse épinglée : le nom de l'URL n'est jamais résolu.
describe('requestOnce', () => {
  let server: Server;
  let port: number;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/grande') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<p>${'é'.repeat(700_000)}</p>`);
      } else if (req.url === '/image') {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end('png');
      } else if (req.url === '/ailleurs') {
        res.writeHead(302, { location: 'https://autre.fr/' });
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<p>${req.headers['user-agent']}</p>`);
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const get = (path: string) =>
    requestOnce(new URL(`http://exemple.fr:${port}${path}`), {
      address: '127.0.0.1',
      family: 4,
    });

  it("se connecte à l'adresse épinglée, avec un User-Agent sans donnée personnelle", async () => {
    expect(await get('/')).toEqual({
      status: 200,
      location: null,
      html: '<p>LeonBot/1.0 (company website reader)</p>',
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('coupe à 1 Mo, sans trancher un caractère', async () => {
    const { html } = await get('/grande');
    expect(Buffer.byteLength(html ?? '')).toBeLessThanOrEqual(1024 * 1024);
    expect(html?.startsWith('<p>éé')).toBe(true);
    expect(html).not.toContain('�');
  });

  it('ne lit pas ce qui n’est pas du HTML, et rend la redirection sans la suivre', async () => {
    expect(await get('/image')).toEqual({ status: 200, location: null, html: null });
    expect(await get('/ailleurs')).toEqual({
      status: 302,
      location: 'https://autre.fr/',
      html: null,
    });
  });
});
