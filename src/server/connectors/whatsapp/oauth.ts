import { z } from 'zod';
import { logError } from '@/server/log';
import { type ConnectorHttp, NothingToReadError } from '../http';
import { oauthClient } from '../oauth-env';
import type { OAuthSpec } from '../types';

// Le bouton « Se connecter avec WhatsApp » : l'inscription intégrée (Embedded Signup) de l'appli Meta de Leon,
// fournisseur technique (Tech Provider). L'entreprise y choisit son compte WhatsApp Business et son numéro ; Leon
// reçoit un jeton d'entreprise, s'abonne aux alertes du compte, et demande l'historique de l'appli WhatsApp Business
// quand le numéro y est (coexistence). Leon ne lit qu'à travers les alertes (webhooks.ts) et n'envoie jamais rien.
//
// Doc lue le 28/11/2026 :
//   https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation
//     (config_id de la configuration Facebook Login for Business, response_type=code,
//     override_default_response_type=true, extras { setup: {} } ; code valable 5 minutes)
//   https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-customers-as-a-tech-provider
//     (échange du code sur graph.facebook.com/<version>/oauth/access_token : client_id, client_secret, code ; réponse
//     { access_token, token_type } sans expires_in ; puis POST /<WABA_ID>/subscribed_apps, obligatoire pour recevoir
//     les alertes du compte)
//   https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
//     (coexistence : ne pas réenregistrer le numéro ; POST /<PHONE_NUMBER_ID>/smb_app_data, sync_type
//     « smb_app_state_sync » puis « history », une fois chacun, dans les 24 heures ; 180 jours d'historique, sans les
//     groupes ; GET /<PHONE_NUMBER_ID>?fields=is_on_biz_app)
//   https://developers.facebook.com/documentation/business-messaging/whatsapp/access-tokens (le jeton d'entreprise
//     sert sans nouvelle autorisation)
//
// Tranché ici, faute d'une doc nette :
//   - le parcours par redirection (dialog/oauth avec config_id), celui de Facebook Login for Business, au lieu du SDK
//     JavaScript que la page d'Embedded Signup décrit : il passe par le socle OAuth de Leon comme les autres outils ;
//   - le compte et le numéro se lisent dans le jeton (GET /debug_token, granular_scopes de
//     whatsapp_business_management), puis GET /<WABA_ID>/phone_numbers, au lieu du message de session du SDK.
// Non vérifié (aucun essai réel) : tout le parcours ; que Meta accepte le POST et le redirect_uri à l'échange du code
// (la doc montre un GET sans redirect_uri) ; que la coexistence se propose par la redirection.
// shortcut: le premier compte et le premier numéro seulement ; une entreprise à plusieurs numéros branche les
// suivants plus tard, à faire quand un client en a deux.

export const GRAPH = 'https://graph.facebook.com/v27.0';

const DebugToken = z.looseObject({
  data: z.looseObject({
    granular_scopes: z
      .array(z.looseObject({ scope: z.string(), target_ids: z.array(z.string()).nullish() }))
      .nullish(),
  }),
});

const PhoneNumbers = z.looseObject({
  data: z.array(z.looseObject({ id: z.string().regex(/^\d{1,40}$/) })),
});

const Success = z.looseObject({ success: z.boolean().nullish() });
const OnBizApp = z.looseObject({ is_on_biz_app: z.boolean().nullish() });

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

// Le compte WhatsApp Business ouvert par l'inscription, et son premier numéro.
async function sharedNumber(
  accessToken: string,
  http: ConnectorHttp,
): Promise<{ wabaId: string; phoneNumberId: string }> {
  const app = oauthClient('META');
  if (!app) throw new NothingToReadError();
  const debug = await http.json(
    {
      url: `${GRAPH}/debug_token`,
      query: { input_token: accessToken },
      headers: bearer(`${app.id}|${app.secret}`),
    },
    DebugToken,
  );
  const wabaId = debug.data.granular_scopes
    ?.find((grant) => grant.scope === 'whatsapp_business_management')
    ?.target_ids?.find((id) => /^\d{1,40}$/.test(id));
  if (!wabaId) throw new NothingToReadError();
  const numbers = await http.json(
    {
      url: `${GRAPH}/${wabaId}/phone_numbers`,
      query: { fields: 'id' },
      headers: bearer(accessToken),
    },
    PhoneNumbers,
  );
  const phoneNumberId = numbers.data[0]?.id;
  if (!phoneNumberId) throw new NothingToReadError();
  return { wabaId, phoneNumberId };
}

// L'historique de l'appli WhatsApp Business (contacts d'abord), qui arrive ensuite par les alertes. Une seule fois
// par inscription : un second essai (« Reconnecter ») est refusé par Meta, et seulement journalisé.
async function requestHistory(config: Record<string, unknown>, http: ConnectorHttp): Promise<null> {
  const { phoneNumberId, accessToken } = config;
  if (typeof phoneNumberId !== 'string' || typeof accessToken !== 'string') return null;
  try {
    const number = await http.json(
      {
        url: `${GRAPH}/${phoneNumberId}`,
        query: { fields: 'is_on_biz_app' },
        headers: bearer(accessToken),
      },
      OnBizApp,
    );
    if (number.is_on_biz_app !== true) return null;
    for (const syncType of ['smb_app_state_sync', 'history']) {
      await http.json(
        {
          url: `${GRAPH}/${phoneNumberId}/smb_app_data`,
          method: 'POST',
          headers: bearer(accessToken),
          body: { messaging_product: 'whatsapp', sync_type: syncType },
          once: true,
        },
        z.looseObject({}),
      );
    }
  } catch (error) {
    logError('whatsapp.history_failed', error, { provider: 'whatsapp' });
  }
  return null;
}

export const whatsappOAuth: OAuthSpec = {
  appKey: 'META',
  authorizeUrl: 'https://www.facebook.com/v27.0/dialog/oauth',
  tokenUrl: `${GRAPH}/oauth/access_token`,
  scopes: [], // les droits sont ceux de la configuration (config_id)
  pkce: false,
  clientAuth: 'body',
  tokenBody: 'query',
  // Lu à chaque clic : la configuration d'Embedded Signup se crée dans la console Meta, après l'appli.
  get extraAuthorizeParams() {
    return {
      config_id: process.env.LEON_WHATSAPP_CONFIG_ID ?? '',
      override_default_response_type: 'true',
      extras: JSON.stringify({ setup: {} }),
    };
  },
  preFields: [],
  setupHosts: ['graph.facebook.com'],
  // Le compte et le numéro, puis l'abonnement de l'appli aux alertes du compte : sans lui, rien n'arrive, et le
  // branchement échoue plutôt que de rester muet.
  async toConfig(tokens, _preFields, http) {
    const shared = await sharedNumber(tokens.accessToken, http);
    await http.json(
      {
        url: `${GRAPH}/${shared.wabaId}/subscribed_apps`,
        method: 'POST',
        headers: bearer(tokens.accessToken),
      },
      Success,
    );
    return shared;
  },
  nextStep: (config, http) => requestHistory(config, http),
};
