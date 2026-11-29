import { z } from 'zod';
import type { AuthorSide } from '@/capture/turn';
import type { ConnectorItem, ConnectorTurn } from '../types';

// Des alertes de Meta aux éléments du socle. WhatsApp ne se relit pas : chaque message n'arrive qu'une fois, dans
// l'alerte (webhooks.ts). Un élément par interlocuteur du numéro (le fil de la conversation), un tour par message.
//
// Doc lue le 28/11/2026 :
//   https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components (champ `messages` : value.metadata
//     { display_phone_number, phone_number_id }, value.contacts[] { profile.name, wa_id, user_id },
//     value.messages[] { from, from_user_id, id, timestamp (secondes), type, et l'objet du type : text.body,
//     image.caption… } ; value.statuses[] : les accusés, ignorés ici)
//   https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/smb_message_echoes
//     (ce que l'entreprise envoie depuis l'appli WhatsApp Business : value.message_echoes[] { from, to, to_user_id,
//     id, timestamp, type, … })
//   https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/history
//     (l'historique de l'appli, jusqu'à 180 jours : value.history[].threads[] { id, messages[] { from, id,
//     timestamp, type, … } } ; sans threads quand l'entreprise a refusé le partage, erreur 2593109)
//   le BSUID : `wa_id` et `from` peuvent manquer, `user_id` / `from_user_id` les remplacent.
//
// Non vérifié (aucun essai réel) : que `from` d'un message d'historique envoyé par l'entreprise soit son numéro (on
// le reconnaît à ce qu'il n'est pas l'interlocuteur du fil) ; le texte d'un `button` et d'un `interactive`.
// shortcut: un message modifié, supprimé (`edit`, `revoke`), une réaction ou un autocollant sont ignorés, et un média
// ne garde que sa légende et le nom de son fichier ; lire `edit`/`revoke` quand un client s'en plaint.
// shortcut: le titre du fil est le nom de l'interlocuteur de la dernière alerte, ou son numéro ; une alerte sans nom
// remet le numéro.

const Message = z.looseObject({
  from: z.string().nullish(),
  from_user_id: z.string().nullish(),
  to: z.string().nullish(),
  to_user_id: z.string().nullish(),
  id: z.string().min(1).max(180),
  timestamp: z.string().regex(/^\d{1,12}$/),
  type: z.string(),
  text: z.looseObject({ body: z.string() }).nullish(),
  image: z.looseObject({ caption: z.string().nullish() }).nullish(),
  video: z.looseObject({ caption: z.string().nullish() }).nullish(),
  document: z
    .looseObject({ caption: z.string().nullish(), filename: z.string().nullish() })
    .nullish(),
  location: z.looseObject({ name: z.string().nullish(), address: z.string().nullish() }).nullish(),
  button: z.looseObject({ text: z.string().nullish() }).nullish(),
  interactive: z
    .looseObject({
      button_reply: z.looseObject({ title: z.string().nullish() }).nullish(),
      list_reply: z.looseObject({ title: z.string().nullish() }).nullish(),
    })
    .nullish(),
});
type Message = z.infer<typeof Message>;

const Contact = z.looseObject({
  wa_id: z.string().nullish(),
  user_id: z.string().nullish(),
  profile: z.looseObject({ name: z.string().nullish() }).nullish(),
});

const Value = z.looseObject({
  metadata: z.looseObject({
    phone_number_id: z.string().regex(/^\d{1,40}$/),
    display_phone_number: z.string().nullish(),
  }),
  contacts: z.array(Contact).nullish(),
  messages: z.array(Message).nullish(),
  message_echoes: z.array(Message).nullish(),
  history: z
    .array(
      z.looseObject({
        threads: z
          .array(z.looseObject({ id: z.string().min(1), messages: z.array(Message).nullish() }))
          .nullish(),
      }),
    )
    .nullish(),
});
type Value = z.infer<typeof Value>;

const Payload = z.looseObject({
  object: z.literal('whatsapp_business_account'),
  entry: z.array(
    z.looseObject({
      changes: z.array(z.looseObject({ field: z.string(), value: z.unknown() })),
    }),
  ),
});

// Les champs lus : le reste (statuts, compte, modèles) n'apporte aucun message.
const READ_FIELDS = new Set(['messages', 'smb_message_echoes', 'history']);

function textOf(message: Message): string | null {
  const caption = (label: string, text?: string | null) =>
    text?.trim() ? `${label} ${text.trim()}` : label;
  switch (message.type) {
    case 'text':
      return message.text?.body.trim() || null;
    case 'image':
      return caption('[Photo]', message.image?.caption);
    case 'video':
      return caption('[Video]', message.video?.caption);
    case 'document': {
      const name = message.document?.filename?.trim();
      return caption(name ? `[Document: ${name}]` : '[Document]', message.document?.caption);
    }
    case 'audio':
      return '[Voice message]';
    case 'location': {
      const place = [message.location?.name, message.location?.address].filter(Boolean).join(', ');
      return place ? `[Location: ${place}]` : '[Location]';
    }
    case 'button':
      return message.button?.text?.trim() || null;
    case 'interactive': {
      const reply = message.interactive?.button_reply ?? message.interactive?.list_reply;
      return reply?.title?.trim() || null;
    }
    default:
      return null;
  }
}

type Seen = { side: AuthorSide; contact: string; message: Message };

// Qui parle, et avec qui est la conversation, selon le champ de l'alerte.
function seenOf(value: Value, field: string): Seen[] {
  if (field === 'messages')
    return (value.messages ?? []).flatMap((message) => {
      const contact = message.from ?? message.from_user_id;
      return contact ? [{ side: 'external' as const, contact, message }] : [];
    });
  if (field === 'smb_message_echoes')
    return (value.message_echoes ?? []).flatMap((message) => {
      const contact = message.to ?? message.to_user_id;
      return contact ? [{ side: 'team' as const, contact, message }] : [];
    });
  return (value.history ?? []).flatMap((chunk) =>
    (chunk.threads ?? []).flatMap((thread) =>
      (thread.messages ?? []).map((message) => {
        const fromContact = message.from === thread.id || message.from_user_id === thread.id;
        return { side: fromContact ? 'external' : 'team', contact: thread.id, message } as Seen;
      }),
    ),
  );
}

function namesOf(value: Value): Map<string, string> {
  const names = new Map<string, string>();
  for (const contact of value.contacts ?? []) {
    const name = contact.profile?.name?.trim();
    if (!name) continue;
    for (const id of [contact.wa_id, contact.user_id]) if (id) names.set(id, name);
  }
  return names;
}

const isNumber = (contact: string) => /^\d{6,20}$/.test(contact);

export type NumberItems = { phoneNumberId: string; items: ConnectorItem[] };

// Les éléments d'une alerte, par numéro de l'entreprise. Une alerte d'un autre objet, ou mal formée, ne rend rien ;
// un changement illisible n'empêche pas de lire les autres.
export function itemsFromWebhook(body: unknown): NumberItems[] {
  const payload = Payload.safeParse(body);
  if (!payload.success) return [];
  const threads = new Map<
    string,
    { phoneNumberId: string; origin: string; contact: string; name: string | null }
  >();
  const turns = new Map<string, ConnectorTurn[]>();
  for (const change of payload.data.entry.flatMap((entry) => entry.changes)) {
    if (!READ_FIELDS.has(change.field)) continue;
    const parsed = Value.safeParse(change.value);
    if (!parsed.success) continue;
    const value = parsed.data;
    const { phone_number_id: phoneNumberId, display_phone_number: display } = value.metadata;
    const names = namesOf(value);
    for (const { side, contact, message } of seenOf(value, change.field)) {
      const text = textOf(message);
      if (!text) continue;
      const key = `chat:${phoneNumberId}:${contact}`;
      const name = names.get(contact) ?? threads.get(key)?.name ?? null;
      threads.set(key, { phoneNumberId, origin: display ?? phoneNumberId, contact, name });
      const list = turns.get(key) ?? [];
      list.push({
        externalId: `message:${message.id}`,
        role: 'participant',
        author: { name: side === 'external' ? name : null, email: null },
        side,
        text,
        ts: new Date(Number(message.timestamp) * 1000).toISOString(),
      });
      turns.set(key, list);
    }
  }
  const byNumber = new Map<string, ConnectorItem[]>();
  for (const [key, thread] of threads) {
    const list = (turns.get(key) ?? []).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
    const last = list.at(-1);
    if (!last) continue;
    const number = isNumber(thread.contact) ? thread.contact : null;
    const item: ConnectorItem = {
      externalId: key,
      nature: 'fil',
      title: thread.name ?? (number ? `+${number}` : 'WhatsApp'),
      url: number ? `https://wa.me/${number}` : null,
      updatedAt: last.ts,
      origin: { number: thread.origin },
      turns: list,
    };
    byNumber.set(thread.phoneNumberId, [...(byNumber.get(thread.phoneNumberId) ?? []), item]);
  }
  return [...byNumber].map(([phoneNumberId, items]) => ({ phoneNumberId, items }));
}
