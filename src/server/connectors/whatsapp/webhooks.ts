import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { db } from '@/server/db/client';
import { ingestConnectorItems } from '../ingest-items';
import { normalizeItem } from '../normalize';
import { itemsFromWebhook } from './map';

// Les alertes de WhatsApp : Meta envoie chaque message du numéro (reçu, envoyé depuis l'appli WhatsApp Business, ou
// d'historique) à l'adresse des alertes de l'appli Meta de Leon, une seule pour tous les clients. Leon retrouve les
// connexions du numéro (connexions_whatsapp, 0106) et y écrit les messages tout de suite, au nom de qui a branché.
//
// Doc lue le 28/11/2026 :
//   https://developers.facebook.com/docs/graph-api/webhooks/getting-started (vérification : GET avec hub.mode
//     « subscribe », hub.verify_token et hub.challenge, à rendre tel quel ; signature : en-tête X-Hub-Signature-256,
//     « sha256= » suivi du HMAC-SHA256 hexadécimal du corps avec le secret de l'appli ; répondre 200)
//   https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview (jusqu'à 3 Mo ;
//     Meta renvoie une alerte qui n'a pas eu 200, de moins en moins souvent, pendant 7 jours, d'où des doublons :
//     l'identifiant du message, wamid, les écarte)
// shortcut: une alerte pour un numéro sans connexion (supprimée, en pause) est acquittée et perdue, sans retirer
// l'abonnement de l'appli au compte ; le retirer à la suppression si Meta s'en plaint.

export const ALERT_MAX_BYTES = 4 * 1024 * 1024;

// La signature de Meta, comparée en temps constant.
export function signedByMeta(
  body: Uint8Array,
  signature: string | undefined,
  secret: string,
): boolean {
  const hex = signature?.startsWith('sha256=') ? signature.slice('sha256='.length) : null;
  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(Buffer.from(hex, 'hex'), expected);
}

type Row = { connection_id: string; tenant_id: string; user_id: string };

// Une alerte signée : ses messages, écrits dans chaque connexion de leur numéro. Une erreur remonte : la route répond
// 500 et Meta renvoie l'alerte. Rend le nombre de tours nouveaux.
export async function ingestWhatsappAlert(body: unknown): Promise<number> {
  let written = 0;
  for (const { phoneNumberId, items } of itemsFromWebhook(body)) {
    const normalized = items.flatMap((item) => normalizeItem(item, 'whatsapp') ?? []);
    if (normalized.length === 0) continue;
    const { rows } = await db.execute<Row>(
      sql`select connection_id, tenant_id, user_id from connexions_whatsapp(${phoneNumberId})`,
    );
    for (const row of rows) {
      const ctx = await resolveTenantContext(row.user_id, row.tenant_id);
      if (!ctx) continue;
      const ref = {
        id: row.connection_id,
        provider: 'whatsapp' as const,
        createdBy: row.user_id,
        privateRaw: true,
      };
      written += (await ingestConnectorItems(ctx, ref, normalized)).turns;
    }
  }
  return written;
}
