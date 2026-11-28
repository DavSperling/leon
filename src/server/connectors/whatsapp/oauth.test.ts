import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch } from '@/test/fake-fetch';
import { createConnectorHttp, NothingToReadError } from '../http';
import { authorizeUrl, redirectUri } from '../oauth';
import type { OAuthPending } from '../oauth-cookie';
import type { OAuthTokens } from '../types';
import { whatsappConnector } from './connector';
import { GRAPH, whatsappOAuth } from './oauth';

vi.mock('../connections', () => ({ saveOAuthTokens: vi.fn() }));

const ACCESS = `jeton-${randomBytes(12).toString('hex')}`;
const SECRET = `secret-${randomBytes(8).toString('hex')}`;
const WABA = '102290129340398';
const NUMBER = '106540352242922';
const tokens: OAuthTokens = {
  accessToken: ACCESS,
  refreshToken: null,
  expiresAt: null,
  scope: null,
  raw: {},
};

const pending: OAuthPending = {
  provider: 'whatsapp',
  userId: 'u',
  tenantId: 't',
  state: 'etat-1',
  verifier: null,
  since: '30',
  preFields: {},
  reconnectId: null,
  createdAt: Date.now(),
};

const httpOf = (fetchImpl: typeof fetch) =>
  createConnectorHttp({
    provider: 'whatsapp',
    hosts: whatsappOAuth.setupHosts,
    fetchImpl,
    sleep: async () => {},
  });

beforeEach(() => {
  vi.stubEnv('LEON_OAUTH_META_ID', 'id-appli-meta');
  vi.stubEnv('LEON_OAUTH_META_SECRET', SECRET);
  vi.stubEnv('LEON_WHATSAPP_CONFIG_ID', '1234567890');
});
afterEach(() => vi.unstubAllEnvs());

describe('whatsappOAuth', () => {
  it('ouvre l’inscription intégrée de Meta avec la configuration de Leon, sans scope ni PKCE', () => {
    const url = new URL(authorizeUrl(whatsappOAuth, { id: 'id-appli-meta' }, pending));

    expect(`${url.origin}${url.pathname}`).toBe('https://www.facebook.com/v27.0/dialog/oauth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'id-appli-meta',
      redirect_uri: redirectUri(whatsappOAuth),
      response_type: 'code',
      state: 'etat-1',
      config_id: '1234567890',
      override_default_response_type: 'true',
      extras: '{"setup":{}}',
    });
    expect(redirectUri(whatsappOAuth)).toMatch(/\/api\/v1\/connexions\/oauth\/meta\/retour$/);
  });

  it('lit le compte et le numéro dans le jeton, puis abonne l’appli aux alertes du compte', async () => {
    const fetchImpl = fakeFetch([
      {
        url: `${GRAPH}/debug_token`,
        json: {
          data: {
            granular_scopes: [
              { scope: 'business_management' },
              { scope: 'whatsapp_business_management', target_ids: [WABA] },
            ],
          },
        },
      },
      { url: `${GRAPH}/${WABA}/phone_numbers`, json: { data: [{ id: NUMBER }] } },
      { method: 'POST', url: `${GRAPH}/${WABA}/subscribed_apps`, json: { success: true } },
    ]);

    const config = await whatsappOAuth.toConfig(tokens, {}, httpOf(fetchImpl));

    expect(config).toEqual({ wabaId: WABA, phoneNumberId: NUMBER });
    const [debug, , subscribe] = fetchImpl.calls;
    // Le jeton de l'appli ne passe jamais dans l'adresse.
    expect(debug?.url).not.toContain(SECRET);
    expect(debug?.headers.authorization).toBe(`Bearer id-appli-meta|${SECRET}`);
    expect(new URL(debug?.url ?? '').searchParams.get('input_token')).toBe(ACCESS);
    expect(subscribe?.headers.authorization).toBe(`Bearer ${ACCESS}`);
  });

  it('refuse un jeton qui n’ouvre aucun compte WhatsApp Business', async () => {
    const fetchImpl = fakeFetch([
      { url: `${GRAPH}/debug_token`, json: { data: { granular_scopes: [] } } },
    ]);

    await expect(whatsappOAuth.toConfig(tokens, {}, httpOf(fetchImpl))).rejects.toBeInstanceOf(
      NothingToReadError,
    );
  });

  it('demande les contacts puis l’historique pour un numéro de l’appli WhatsApp Business, rien sinon', async () => {
    const config = { phoneNumberId: NUMBER, accessToken: ACCESS };
    const onApp = fakeFetch([
      { url: `${GRAPH}/${NUMBER}`, json: { is_on_biz_app: true } },
      { method: 'POST', url: `${GRAPH}/${NUMBER}/smb_app_data`, json: { request_id: 'r1' } },
      { method: 'POST', url: `${GRAPH}/${NUMBER}/smb_app_data`, json: { request_id: 'r2' } },
    ]);
    const cloudOnly = fakeFetch([{ url: `${GRAPH}/${NUMBER}`, json: { is_on_biz_app: false } }]);

    expect(await whatsappOAuth.nextStep?.(config, httpOf(onApp))).toBeNull();
    expect(await whatsappOAuth.nextStep?.(config, httpOf(cloudOnly))).toBeNull();

    expect(onApp.calls.slice(1).map((call) => call.body)).toEqual([
      { messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' },
      { messaging_product: 'whatsapp', sync_type: 'history' },
    ]);
    expect(cloudOnly.calls).toHaveLength(1);
  });
});

describe('whatsappConnector.verify', () => {
  it('nomme le numéro par son nom vérifié, et le reconnaît à son identifiant', async () => {
    const fetchImpl = fakeFetch([
      {
        url: `${GRAPH}/${NUMBER}`,
        json: { display_phone_number: '+1 555-078-3881', verified_name: 'Atelier Lebrun' },
      },
    ]);
    const config = {
      authMode: 'oauth' as const,
      accessToken: ACCESS,
      wabaId: WABA,
      phoneNumberId: NUMBER,
    };

    expect(await whatsappConnector.verify(config, httpOf(fetchImpl))).toEqual({
      account: 'Atelier Lebrun (+1 555-078-3881)',
      accountKey: NUMBER,
    });
  });
});
