import { z } from 'zod';
import type { ConnectorHttp } from '../http';
import type { Connector, SyncPage } from '../types';
import { GRAPH, whatsappOAuth } from './oauth';

// WhatsApp Business, en lecture seule : les conversations du numéro de l'entreprise avec ses clients. Meta n'a aucune
// lecture des messages passés : ils n'arrivent que par les alertes (webhooks.ts), qui les écrivent tout de suite. La
// relève ne lit donc rien ; `verify` dit seulement que le jeton ouvre toujours le numéro.
// Privé à qui branche, comme une boîte mail : il peut le partager depuis Connexions.

const Id = z.string().regex(/^\d{1,40}$/);
const ConfigSchema = z.object({
  authMode: z.literal('oauth'),
  accessToken: z.string().min(1),
  refreshToken: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  wabaId: Id,
  phoneNumberId: Id,
});
type Config = z.infer<typeof ConfigSchema>;

const PhoneNumber = z.looseObject({
  display_phone_number: z.string().nullish(),
  verified_name: z.string().nullish(),
});

// shortcut: aucune relève ; un message perdu par une alerte que Leon n'a pas pu écrire pendant les 7 jours où Meta la
// renvoie est perdu pour de bon.
async function* nothingToRead(): AsyncGenerator<SyncPage> {}

export const whatsappConnector: Connector<Config> = {
  id: 'whatsapp',
  configSchema: ConfigSchema,
  secretFields: [],
  hosts: () => ['graph.facebook.com'],
  privateRaw: true,
  oauth: whatsappOAuth,

  async verify(config: Config, http: ConnectorHttp) {
    const number = await http.json(
      {
        url: `${GRAPH}/${config.phoneNumberId}`,
        query: { fields: 'display_phone_number,verified_name' },
        headers: { authorization: `Bearer ${config.accessToken}` },
      },
      PhoneNumber,
    );
    const name = number.verified_name?.trim();
    const phone = number.display_phone_number?.trim() || config.phoneNumberId;
    return { account: name ? `${name} (${phone})` : phone, accountKey: config.phoneNumberId };
  },

  sync: () => nothingToRead(),
};
