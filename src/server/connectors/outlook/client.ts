import type { z } from 'zod';
import { type ConnectorHttp, ConnectorHttpError, type HttpRequest } from '../http';
import { BinPageSchema, EventsPageSchema, MeSchema, MessagesPageSchema } from './schemas';

// Les requêtes vers Microsoft Graph. Les listes se lisent en ordre croissant de leur date, par pages
// de PAGE_SIZE ; la page suivante est l'adresse `@odata.nextLink`, reprise telle quelle. La seule écriture :
// un mail reçu mis dans les Éléments supprimés (trashMessage) quand elle clique « Supprimer » dans Leon et le confirme.
// Doc lue le 29/11/2026 : https://learn.microsoft.com/en-us/graph/api/message-move (POST …/messages/<id>/move, corps
//   { destinationId: 'deleteditems' }, nom connu valable dans toutes les langues ; rend 201 et le message déplacé ;
//   Mail.ReadWrite, compte professionnel comme personnel)
//   https://learn.microsoft.com/en-us/graph/outlook-immutable-id (par défaut, l'identifiant d'un mail change quand il
//   change de dossier ; avec Prefer: IdType="ImmutableId", plus tant qu'il reste dans la boîte, liens delta compris ;
//   l'en-tête ne vaut que pour sa requête ; un dossier garde toujours le sien)
//   https://learn.microsoft.com/en-us/graph/api/message-delta et https://learn.microsoft.com/en-us/graph/delta-query-messages
//   (par dossier ; $select ; $filter seulement receivedDateTime ge ou gt, 5 000 messages au plus ; un premier tour rend
//   tout le dossier ; Prefer: odata.maxpagesize ; une entrée `@removed`, raison « deleted », pour un message supprimé
//   ou sorti du dossier ; @odata.nextLink puis @odata.deltaLink, repris tels quels)

const GRAPH = 'https://graph.microsoft.com/v1.0';
export const PAGE_SIZE = 25;
const BIN_PAGE_SIZE = 100; // des identifiants seuls
const MESSAGE_FIELDS =
  'id,conversationId,subject,receivedDateTime,from,toRecipients,ccRecipients,body,webLink';
const EVENT_FIELDS =
  'id,subject,lastModifiedDateTime,start,end,location,organizer,isOrganizer,isCancelled,sensitivity,attendees,body,webLink';
const TEXT = 'outlook.body-content-type="text"';
// Sur chaque requête du courrier : un mail jeté garde dans les Éléments supprimés l'identifiant de son tour.
const IMMUTABLE = 'IdType="ImmutableId"';

export type Folder = 'inbox' | 'sentitems';
// Les dossiers où partent les mails jetés, par leur nom connu, valable dans toutes les langues.
export const BINS = ['deleteditems', 'junkemail'] as const;
export type Bin = (typeof BINS)[number];
type Page<T> = { value: T[]; '@odata.nextLink'?: string | null | undefined };

// Graph veut AAAA-MM-JJTHH:MM:SSZ : la seconde, sans les millisecondes.
const apiTime = (date: Date): string => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

async function* pages<T>(
  http: ConnectorHttp,
  first: HttpRequest,
  schema: z.ZodType<Page<T>>,
): AsyncGenerator<T[]> {
  let request = first;
  for (;;) {
    const page = await http.json(request, schema);
    yield page.value;
    const next = page['@odata.nextLink'];
    if (!next) return;
    request = { url: next, headers: first.headers };
  }
}

export function graphClient({ accessToken }: { accessToken: string }, http: ConnectorHttp) {
  const authorization = `Bearer ${accessToken}`;
  // Le corps en texte, pour les courriers comme pour les descriptions d'événements. Les événements gardent leurs
  // identifiants d'avant : avec les nouveaux, chaque réunion déjà relevée reviendrait en double.
  const headers = { authorization, prefer: TEXT };
  const mail = { authorization, prefer: `${TEXT}, ${IMMUTABLE}` };

  return {
    me() {
      const query = { $select: 'id,displayName,mail,userPrincipalName' };
      return http.json({ url: `${GRAPH}/me`, headers: { authorization }, query }, MeSchema);
    },

    // Les messages reçus depuis `from`. Graph exige la même propriété dans le filtre et dans le tri.
    messages(folder: Folder, from: Date) {
      const query = {
        $filter: `receivedDateTime ge ${apiTime(from)}`,
        $orderby: 'receivedDateTime asc',
        $top: PAGE_SIZE,
        $select: MESSAGE_FIELDS,
      };
      const url = `${GRAPH}/me/mailFolders/${folder}/messages`;
      return pages(http, { url, headers: mail, query }, MessagesPageSchema);
    },

    // Les mails entrés dans `folder` depuis `link`, le lien delta du passage précédent, et celui du passage suivant ;
    // sans lien, ceux qui y sont et ont été reçus depuis `from`. Un mail sorti du dossier (repris, ou vidé) n'est pas
    // compté.
    async binned(
      folder: Bin,
      link: string | undefined,
      from: Date,
    ): Promise<{ ids: string[]; link: string }> {
      const ids = { authorization, prefer: `${IMMUTABLE}, odata.maxpagesize=${BIN_PAGE_SIZE}` };
      let request: HttpRequest = link
        ? { url: link, headers: ids }
        : {
            url: `${GRAPH}/me/mailFolders/${folder}/messages/delta`,
            headers: ids,
            query: { $select: 'id', $filter: `receivedDateTime ge ${apiTime(from)}` },
          };
      const entered: string[] = [];
      for (;;) {
        const page = await http.json(request, BinPageSchema);
        entered.push(...page.value.flatMap((row) => (row['@removed'] ? [] : [row.id])));
        const next = page['@odata.nextLink'];
        if (next) {
          request = { url: next, headers: ids };
          continue;
        }
        const delta = page['@odata.deltaLink'];
        if (!delta) throw new ConnectorHttpError(null, 'Unexpected response');
        return { ids: entered, link: delta };
      }
    },

    // Les événements modifiés depuis `from` : séries entières, pas leurs occurrences.
    events(from: Date) {
      const query = {
        $filter: `lastModifiedDateTime ge ${apiTime(from)}`,
        $orderby: 'lastModifiedDateTime asc',
        $top: PAGE_SIZE,
        $select: EVENT_FIELDS,
      };
      return pages(http, { url: `${GRAPH}/me/events`, headers, query }, EventsPageSchema);
    },

    // Met dans les Éléments supprimés de sa boîte un mail qu'elle a reçu, quand elle clique « Supprimer » dans Leon et le
    // confirme (brouillon-depot.ts, trashMail) : elle peut l'y reprendre ; jamais une suppression définitive. Avec
    // l'en-tête des identifiants fixes, que Microsoft conseille sur chaque requête du message. Un mail supprimé pour de
    // bon dans Outlook rend 404 : il n'y a plus rien à déplacer. Jamais rejouée.
    // shortcut: un mail relevé avant les identifiants fixes, puis rangé dans un autre dossier, n'a plus le sien (404
    // aussi) et y reste, alors que Leon dit l'avoir supprimé ; à retrouver par son conversationId si quelqu'un s'en
    // plaint.
    async trashMessage(messageId: string): Promise<void> {
      try {
        await http.text({
          url: `${GRAPH}/me/messages/${encodeURIComponent(messageId)}/move`,
          method: 'POST',
          headers: { authorization, prefer: IMMUTABLE },
          body: { destinationId: 'deleteditems' },
          once: true,
        });
      } catch (error) {
        if (!(error instanceof ConnectorHttpError && error.status === 404)) throw error;
      }
    },
  };
}

export type GraphClient = ReturnType<typeof graphClient>;
