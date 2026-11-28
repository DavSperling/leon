import type { ErrorHandler } from 'hono';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { createOAuthRoutes } from '@/server/connectors/oauth-routes';
import { getConnector } from '@/server/connectors/registry';
import { logError } from '@/server/log';
import { authRoutes } from './auth-routes';
import { backstageRoutes } from './backstage-routes';
import { briefingRoutes } from './briefing-routes';
import { computerRoutes } from './computer-routes';
import { contextRoutes } from './context-routes';
import { faitsRoutes } from './faits-routes';
import { fathomRoutes } from './fathom-routes';
import { googleRoutes } from './google-routes';
import { ingestRoutes } from './ingest-routes';
import { linearRoutes } from './linear-routes';
import { mcpRoutes } from './mcp-routes';
import { microsoftRoutes } from './microsoft-routes';
import { notesRoutes } from './notes-routes';
import { notionRoutes } from './notion-routes';
import { oauthRoutes } from './oauth-routes';
import { readRoutes } from './read-routes';
import { reminderRoutes } from './reminder-routes';
import type { ApiEnv } from './require-api-token';
import { sessionRoutes } from './session-routes';
import { createTrelloRoutes } from './trello-routes';
import { whatsappRoutes } from './whatsapp-routes';

export const app = new Hono<ApiEnv>().basePath('/api');

// Les erreurs inattendues ne sortent jamais telles quelles : ni message, ni pile.
export const handleApiError: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  logError('api.unhandled', error);
  return c.json({ error: 'Internal error' }, 500);
};

app.get('/health', (c) => c.json({ ok: true }));
app.route('/auth', authRoutes);
app.route('/v1', ingestRoutes);
app.route('/v1', briefingRoutes);
app.route('/v1', faitsRoutes);
app.route('/v1', contextRoutes);
app.route('/v1', computerRoutes);
app.route('/v1', readRoutes);
app.route('/v1', reminderRoutes);
app.route('/v1', notesRoutes);
app.route('/v1', backstageRoutes);
// Routes de l'interface, au cookie de session : chacune pose ses propres contrôles (jamais un `use` global,
// qui s'appliquerait aussi aux routes à jeton montées sous /v1).
app.route('/v1', sessionRoutes);
app.route('/mcp', mcpRoutes);
// L'inscription des clients OAuth : publique par nature, ni jeton ni session.
app.route('/oauth', oauthRoutes);
app.route('/v1/connexions/oauth', createOAuthRoutes({ getConnector }));
// Les notifications de Microsoft Graph : publiques, le clientState de chacune en fait foi.
app.route('/microsoft', microsoftRoutes);
// Les alertes de Linear : publiques, la signature du corps en fait foi.
app.route('/linear', linearRoutes);
// Les alertes de Notion : publiques, la signature de chacune (X-Notion-Signature) en fait foi.
app.route('/notion', notionRoutes);
// Les alertes de Fathom : publiques, le jeton de leur adresse en fait foi.
app.route('/fathom', fathomRoutes);
// Les alertes de Trello : publiques, la signature de chacune en fait foi.
app.route('/trello', createTrelloRoutes());
// Les alertes de WhatsApp : publiques, la signature de chacune (X-Hub-Signature-256) en fait foi.
app.route('/whatsapp', whatsappRoutes);
// Les alertes de Gmail, par Google Cloud Pub/Sub : publiques, le secret au bout de l'adresse en fait foi.
app.route('/google', googleRoutes);
app.notFound((c) => c.json({ error: 'Introuvable' }, 404));
app.onError(handleApiError);
