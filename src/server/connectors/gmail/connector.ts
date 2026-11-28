import { z } from 'zod';
import { logError } from '@/server/log';
import { type GoogleConfig, GoogleConfigSchema, googleHttp, googleOAuth } from '../google';
import { ConnectorHttpError } from '../http';
import type { Connector, SyncPage } from '../types';
import { BATCH_SIZE, gmailClient } from './client';
import { threadsOf } from './map';

// Gmail par l'appli Google de Leon (google.ts) : tout le courrier (mail.google.com, envoi et suppression
// définitive compris) et les réglages de base (gmail.settings.basic : filtres, signature, absence), jamais les
// transferts ni la délégation (gmail.settings.sharing). Leon lit, et n'écrit que par ses agents (portrait/brouillon-depot.ts). Sans cette appli,
// par Pipedream Connect (pipedream.ts) : l'appli Google de Pipedream, chaque requête par son proxy pour 1 crédit.
// Doc lue le 25/10/2026 :
//   https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list (q, du plus
//     récent au plus ancien, 500 au plus par page, nextPageToken ; spam et corbeille exclus par défaut)
//   https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get (format=full)
//   https://developers.google.com/workspace/gmail/api/guides/batch (100 requêtes au plus par lot)
//   https://support.google.com/mail/answer/7190 (after:, before:, in:, category:)
//
// Le relevé se fait par fenêtres : une fenêtre va de la fin de la précédente (moins une heure de marge,
// l'ingestion ne crée aucun doublon) à l'instant de son ouverture. Gmail rend ses messages du plus récent
// au plus ancien ; le curseur garde la page en cours et le nombre de messages déjà lus dans cette page,
// pour reprendre au même endroit après la limite d'un passage. Quand la liste est vide, un passage coûte
// un seul crédit.
//
// Les alertes (google-routes.ts) : après une relève complète, une fois par jour, Leon redemande à Gmail de prévenir
// son sujet Pub/Sub (LEON_GMAIL_TOPIC) de chaque mail reçu ; l'alerte rend la connexion due tout de suite. Seulement
// par notre appli : Pipedream passe par la sienne. Un refus est journalisé et redemandé le lendemain ; la relève du
// quart d'heure reste le filet. Une connexion retirée n'arrête pas la surveillance : elle s'éteint en sept jours, et
// ses alertes ne trouvent plus de connexion.
//
// Non vérifié : que `after:` et `before:` en secondes depuis 1970 suivent la date de réception exacte
// (la marge d'une heure couvre un écart) ; qu'un nextPageToken reste valable entre deux passages (s'il
// est refusé, la fenêtre repart de zéro) ; le lien vers le fil (premier compte Google du navigateur).

// Les promotions, les réseaux sociaux, les brouillons et les discussions Chat ne disent rien de l'équipe.
const FILTER = '-in:chats -in:drafts -category:promotions -category:social';
const OVERLAP_S = 3600;
const DAY_S = 86_400;

const CursorSchema = z.object({
  done: z.number().int(), // secondes : la fenêtre précédente s'arrêtait là
  window: z
    .object({
      before: z.number().int(),
      pageToken: z.string().nullable(), // la page en cours (null : la première)
      skip: z.number().int().min(0), // messages déjà lus dans cette page
    })
    .nullable(),
  watched: z.number().int().optional(), // secondes : la dernière demande d'alertes à Gmail
});
type Cursor = z.infer<typeof CursorSchema>;

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

// Un curseur illisible repart de `since` : l'ingestion est idempotente, au pire on refait du travail.
function readCursor(text: string | null, since: Date): Cursor {
  const fresh: Cursor = { done: seconds(since), window: null };
  if (text === null) return fresh;
  try {
    const parsed = CursorSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : fresh;
  } catch {
    return fresh;
  }
}

// Rend l'instant de la demande d'alertes à garder : la précédente si elle a moins d'un jour, ou s'il n'y a rien à
// demander (pas de sujet, ou une connexion par Pipedream).
async function watchInbox(
  client: ReturnType<typeof gmailClient>,
  config: GoogleConfig,
  watched: number | undefined,
): Promise<number | undefined> {
  const topic = process.env.LEON_GMAIL_TOPIC;
  const now = seconds(new Date());
  if (!topic || config.authMode !== 'oauth') return watched;
  if (watched !== undefined && now - watched < DAY_S) return watched;
  try {
    await client.watch(topic);
  } catch (error) {
    logError('gmail.watch_failed', error);
  }
  return now;
}

export const gmailConnector: Connector<GoogleConfig> = {
  id: 'gmail',
  configSchema: GoogleConfigSchema,
  secretFields: [],
  hosts: () => ['gmail.googleapis.com'],
  oauth: googleOAuth(
    'https://mail.google.com/',
    'https://www.googleapis.com/auth/gmail.settings.basic',
  ),
  pipedream: { app: 'gmail' },
  privateRaw: true, // une boîte mail est personnelle

  async verify(config, http) {
    const { emailAddress } = await gmailClient(googleHttp(config, http)).profile();
    return { account: emailAddress, accountKey: emailAddress.toLowerCase() };
  },

  async *sync(config, { cursor, since }, http): AsyncGenerator<SyncPage> {
    const client = gmailClient(googleHttp(config, http));
    const { done, window: kept, watched } = readCursor(cursor, since);
    let window = kept ?? { before: seconds(new Date()), pageToken: null, skip: 0 };
    const q = `after:${done - OVERLAP_S} before:${window.before} ${FILTER}`;
    const save = (next: Cursor) => JSON.stringify(next);
    let restarted = false;
    for (;;) {
      let page: Awaited<ReturnType<typeof client.list>>;
      try {
        page = await client.list(q, window.pageToken);
      } catch (error) {
        // Une page gardée que Gmail ne reconnaît plus : la fenêtre repart de sa première page, une
        // fois par passage (un 400 qui revient n'est plus une page périmée).
        const stale = error instanceof ConnectorHttpError && error.status === 400;
        if (!stale || window.pageToken === null || restarted) throw error;
        restarted = true;
        window = { ...window, pageToken: null, skip: 0 };
        continue;
      }
      const ids = (page.messages ?? []).map((message) => message.id);
      for (let start = window.skip; start < ids.length; start += BATCH_SIZE) {
        const slice = ids.slice(start, start + BATCH_SIZE);
        const items = threadsOf(await client.messages(slice));
        window = { ...window, skip: start + slice.length };
        yield { items, cursor: save({ done, window, watched }) };
      }
      if (!page.nextPageToken) break;
      window = { before: window.before, pageToken: page.nextPageToken, skip: 0 };
    }
    // Fenêtre lue jusqu'au bout : la suivante partira de son ouverture.
    const next = await watchInbox(client, config, watched);
    yield { items: [], cursor: save({ done: window.before, window: null, watched: next }) };
  },
};
