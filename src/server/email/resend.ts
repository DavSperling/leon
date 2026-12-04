import { env } from '@/server/env';

// Jamais d'e-mail vers la démo : nouchka.com est une société fictive dont le vrai domaine peut appartenir à
// quelqu'un, et .example est réservé aux faux contacts externes. L'adresse peut s'écrire « Nom <a@b> » : on lit le
// dernier <…>, le nom affiché pouvant en contenir un autre. Le point final d'un domaine (« nouchka.com. ») vaut sans.
export function isBlockedRecipient(address: string): boolean {
  const email = /<([^<>]*)>[^<>]*$/.exec(address)?.[1] ?? address;
  const domain = email
    .slice(email.lastIndexOf('@') + 1)
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  return ['nouchka.com', 'example'].some((d) => domain === d || domain.endsWith(`.${d}`));
}

type Message = { to: string[]; cc?: string[]; bcc?: string[]; [field: string]: unknown };

const allowed = (list?: string[]) => {
  const kept = list?.filter((address) => !isBlockedRecipient(address));
  return kept?.length ? kept : undefined;
};
const recipientCount = (messages: Message[]) =>
  messages.reduce((n, m) => n + m.to.length + (m.cc?.length ?? 0) + (m.bcc?.length ?? 0), 0);

// Le seul envoi vers Resend, un message (`/emails`) ou un lot (`/emails/batch`, 100 au plus) : les adresses bloquées
// en sont retirées, et un message resté sans destinataire en « to » ne part pas. Un envoi sauté se lit comme réussi,
// l'appelant n'a rien à gérer. L'appelant vérifie lui-même que Resend est configuré.
export async function postToResend(
  path: '/emails' | '/emails/batch',
  body: Message | Message[],
): Promise<void> {
  const messages = [body].flat();
  const kept = messages
    .map((m) => ({ ...m, to: allowed(m.to) ?? [], cc: allowed(m.cc), bcc: allowed(m.bcc) }))
    .filter((m) => m.to.length > 0);
  const blocked = recipientCount(messages) - recipientCount(kept);
  if (blocked > 0) console.warn('[leon]', 'email.recipients_blocked', JSON.stringify({ blocked }));
  if (kept.length === 0) return;
  const response = await fetch(`https://api.resend.com${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(Array.isArray(body) ? kept : kept[0]),
    // Un Resend qui ne répond pas ne doit pas retenir l'appelant.
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Resend email failed (${response.status})`);
}
