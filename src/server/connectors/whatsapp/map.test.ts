import { describe, expect, it } from 'vitest';
import { itemsFromWebhook } from './map';

// Des alertes de la forme que montre la doc de Meta (webhooks/components, smb_message_echoes, history).

const NUMBER = '106540352242922';
const metadata = { display_phone_number: '15550783881', phone_number_id: NUMBER };
const alert = (field: string, value: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: '102290129340398', changes: [{ field, value: { metadata, ...value } }] }],
});

describe('itemsFromWebhook', () => {
  it('fait d’un message reçu un tour du client, dans le fil de son numéro', () => {
    const body = alert('messages', {
      messaging_product: 'whatsapp',
      contacts: [{ profile: { name: 'Sheena Nelson' }, wa_id: '16505551234' }],
      messages: [
        {
          from: '16505551234',
          id: 'wamid.A',
          timestamp: '1749416383',
          type: 'text',
          text: { body: 'Le devis est-il prêt ?' },
        },
      ],
    });

    expect(itemsFromWebhook(body)).toEqual([
      {
        phoneNumberId: NUMBER,
        items: [
          {
            externalId: `chat:${NUMBER}:16505551234`,
            nature: 'fil',
            title: 'Sheena Nelson',
            url: 'https://wa.me/16505551234',
            updatedAt: '2025-06-08T20:59:43.000Z',
            origin: { number: '15550783881' },
            turns: [
              {
                externalId: 'message:wamid.A',
                role: 'participant',
                author: { name: 'Sheena Nelson', email: null },
                side: 'external',
                text: 'Le devis est-il prêt ?',
                ts: '2025-06-08T20:59:43.000Z',
              },
            ],
          },
        ],
      },
    ]);
  });

  it('range un message envoyé depuis l’appli dans le fil du destinataire, du côté de l’équipe', () => {
    const body = alert('smb_message_echoes', {
      message_echoes: [
        {
          from: '15550783881',
          to: '16505551234',
          id: 'wamid.B',
          timestamp: '1749416400',
          type: 'document',
          document: { filename: 'devis.pdf', caption: 'Le voici' },
        },
      ],
    });

    const [item] = itemsFromWebhook(body)[0]?.items ?? [];
    expect(item?.externalId).toBe(`chat:${NUMBER}:16505551234`);
    expect(item?.title).toBe('+16505551234');
    expect(item?.turns).toEqual([
      expect.objectContaining({
        side: 'team',
        author: { name: null, email: null },
        text: '[Document: devis.pdf] Le voici',
      }),
    ]);
  });

  it('lit l’historique : qui parle se reconnaît à l’interlocuteur du fil, et les tours sont dans l’ordre', () => {
    const body = alert('history', {
      history: [
        {
          metadata: { phase: 0, chunk_order: 1, progress: 100 },
          threads: [
            {
              id: '16505551234',
              messages: [
                {
                  from: '15550783881',
                  id: 'wamid.D',
                  timestamp: '1700000100',
                  type: 'text',
                  text: { body: 'Avec plaisir' },
                },
                {
                  from: '16505551234',
                  id: 'wamid.C',
                  timestamp: '1700000000',
                  type: 'text',
                  text: { body: 'Merci !' },
                },
              ],
            },
          ],
        },
      ],
    });

    const turns = itemsFromWebhook(body)[0]?.items[0]?.turns ?? [];
    expect(turns.map((turn) => [turn.externalId, turn.side])).toEqual([
      ['message:wamid.C', 'external'],
      ['message:wamid.D', 'team'],
    ]);
  });

  it('écarte les accusés, les réactions, l’historique refusé et les autres objets', () => {
    const statuses = alert('messages', {
      statuses: [{ id: 'wamid.A', status: 'read', timestamp: '1749416400' }],
    });
    const reaction = alert('messages', {
      messages: [
        {
          from: '16505551234',
          id: 'wamid.E',
          timestamp: '1749416400',
          type: 'reaction',
          reaction: { emoji: '👍', message_id: 'wamid.A' },
        },
      ],
    });
    const declined = alert('history', {
      history: [{ errors: [{ code: 2593109, title: 'History sync is turned off' }] }],
    });

    expect(itemsFromWebhook(statuses)).toEqual([]);
    expect(itemsFromWebhook(reaction)).toEqual([]);
    expect(itemsFromWebhook(declined)).toEqual([]);
    expect(itemsFromWebhook({ object: 'page', entry: [] })).toEqual([]);
    expect(itemsFromWebhook('pas du json')).toEqual([]);
  });

  it('suit un interlocuteur sans numéro par son identifiant (BSUID), sans lien wa.me', () => {
    const body = alert('messages', {
      contacts: [{ profile: { name: 'Ana' }, user_id: 'US.13491208655302741918' }],
      messages: [
        {
          from_user_id: 'US.13491208655302741918',
          id: 'wamid.F',
          timestamp: '1749416400',
          type: 'image',
          image: { caption: 'La façade' },
        },
      ],
    });

    const [item] = itemsFromWebhook(body)[0]?.items ?? [];
    expect(item?.externalId).toBe(`chat:${NUMBER}:US.13491208655302741918`);
    expect(item?.url).toBeNull();
    expect(item?.turns[0]?.text).toBe('[Photo] La façade');
  });
});
