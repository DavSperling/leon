import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { oauthClient } from '@/server/connectors/oauth-env';
import {
  ALERT_MAX_BYTES,
  ingestWhatsappAlert,
  signedByMeta,
} from '@/server/connectors/whatsapp/webhooks';
import { logError } from '@/server/log';

// Les alertes de WhatsApp (whatsapp/webhooks.ts) : publiques, ni session ni jeton. Le GET répond à la vérification de
// l'adresse dans la console Meta (jeton LEON_WHATSAPP_VERIFY_TOKEN) ; le POST ne compte que signé avec le secret de
// l'appli Meta (LEON_OAUTH_META_SECRET).

const sameText = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

export const whatsappRoutes = new Hono()
  .get('/webhooks', (c) => {
    const expected = process.env.LEON_WHATSAPP_VERIFY_TOKEN;
    const token = c.req.query('hub.verify_token') ?? '';
    const challenge = c.req.query('hub.challenge') ?? '';
    const ok = c.req.query('hub.mode') === 'subscribe' && !!expected && sameText(token, expected);
    if (!ok || !/^[\w-]{1,200}$/.test(challenge)) return c.body(null, 403);
    return c.text(challenge, 200);
  })
  .post(
    '/webhooks',
    bodyLimit({ maxSize: ALERT_MAX_BYTES, onError: (c) => c.text('Request too large', 413) }),
    async (c) => {
      const app = oauthClient('META');
      const body = new Uint8Array(await c.req.arrayBuffer());
      if (!app || !signedByMeta(body, c.req.header('x-hub-signature-256'), app.secret))
        return c.body(null, 401);
      let payload: unknown;
      try {
        payload = JSON.parse(Buffer.from(body).toString('utf8'));
      } catch {
        return c.body(null, 400);
      }
      try {
        await ingestWhatsappAlert(payload);
      } catch (error) {
        // Meta renverra l'alerte : les messages déjà écrits ne font pas de doublon.
        logError('whatsapp.alert_failed', error);
        return c.body(null, 500);
      }
      return c.body(null, 200);
    },
  );
