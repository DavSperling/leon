import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_PATHS } from '../../src/capture/api-contract';
import { deleteJeton, postOrdinateurs, SERVER_URL } from './api';

const TOKEN = `leon_${'t'.repeat(43)}`; // inventé

function stubFetch() {
  const fetch = vi.fn(async (_url: URL, _init: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('postOrdinateurs (X5)', () => {
  it('envoie le code et le nom « extension » à SERVER_URL, le jeton dans l’en-tête seulement', async () => {
    const fetch = stubFetch();

    await postOrdinateurs(TOKEN, 'code-signe');

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe(new URL(API_PATHS.ordinateurs, SERVER_URL).href);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    });
    expect(JSON.parse(String(init?.body))).toEqual({ code: 'code-signe', nom: 'extension' });
    expect(String(url)).not.toContain(TOKEN.slice(5));
  });
});

describe('deleteJeton', () => {
  it('révoque le jeton qui fait la requête, sur SERVER_URL', async () => {
    const fetch = stubFetch();

    await deleteJeton(TOKEN);

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe(new URL(API_PATHS.jeton, SERVER_URL).href);
    expect(init?.method).toBe('DELETE');
    expect(init?.headers).toEqual({ Authorization: `Bearer ${TOKEN}` });
    expect(init?.body).toBeUndefined();
  });
});
