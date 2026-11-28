import { createHash, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { enqueueDueSyncs } from '@/server/connectors/sync';
import { db } from '@/server/db/client';
import { logError } from '@/server/log';

// Le point d'entrée des alertes de Gmail (gmail/connector.ts, watchInbox), par l'abonnement push de Google Cloud
// Pub/Sub (https://developers.google.com/workspace/gmail/api/guides/push, lu le 28/11/2026) : public, ni session ni
// jeton. Un seul abonnement pour toute l'appli : seul le secret au bout de son adresse (`?token=`, celui de
// LEON_GMAIL_PUSH_TOKEN) fait compter une alerte. Elle ne porte que l'adresse de la boîte : ses connexions sont
// rendues dues (0105) et leur relève mise en file, rien de plus. Une réponse 2xx vaut accusé de réception ; une autre
// fait renvoyer l'alerte par Pub/Sub, plus tard.
// shortcut: le secret voyage dans l'adresse, que les journaux (Railway, Cloudflare) peuvent garder ; passer au jeton
// signé par Pub/Sub (« Enable authentication ») si une alerte venait à faire plus que réveiller une relève.

// Une alerte : l'adresse et un numéro d'historique, en base64 dans l'enveloppe de Pub/Sub.
const PUSH_MAX_BYTES = 64 * 1024;

const PushSchema = z.object({ message: z.object({ data: z.string().max(4096) }) });
const AlertSchema = z.object({ emailAddress: z.email().max(320) });

const digest = (text: string) => createHash('sha256').update(text).digest();

function decode(data: string): unknown {
  try {
    return JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
  } catch {
    return undefined;
  }
}

export const googleRoutes = new Hono().post(
  '/notifications',
  bodyLimit({
    maxSize: PUSH_MAX_BYTES,
    onError: (c) => c.text('Request too large', 413),
  }),
  async (c) => {
    const secret = process.env.LEON_GMAIL_PUSH_TOKEN;
    if (!secret) return c.json({ error: 'Introuvable' }, 404);
    // Comparés par empreinte : même longueur, en temps constant.
    if (!timingSafeEqual(digest(c.req.query('token') ?? ''), digest(secret)))
      return c.json({ error: 'Unauthorized' }, 401);
    const push = PushSchema.safeParse(await c.req.json().catch(() => undefined));
    const alert = push.success ? AlertSchema.safeParse(decode(push.data.message.data)) : null;
    if (!alert?.success) return c.json({ error: 'Invalid request' }, 400);
    const { rows } = await db.execute<{ connection_id: string }>(
      sql`select connection_id from notifications_gmail(${alert.data.emailAddress})`,
    );
    // La file ratée n'est pas une alerte perdue : la connexion est due, le tic de la minute la prendra.
    if (rows.length > 0)
      await enqueueDueSyncs().catch((error) => logError('google.enqueue_failed', error));
    return c.body(null, 204);
  },
);
