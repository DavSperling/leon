import { z } from 'zod';

// Seuls les champs lus. `internalDate` : millisecondes depuis 1970, en texte.

// `historyId` : le point présent de l'historique de la boîte, d'où partira la lecture de ce qu'elle jette.
export const ProfileSchema = z.object({
  emailAddress: z.string().min(1),
  historyId: z.string().min(1).optional(),
});

// L'historique de la boîte (users.history.list), réduit à ce qui la vide : un mail supprimé pour de bon, ou un libellé
// posé ou retiré (la corbeille et les indésirables en sont).
const Labelled = z.object({
  message: z.object({ id: z.string() }),
  labelIds: z.array(z.string()).nullish(),
});
export const HistorySchema = z.object({
  history: z
    .array(
      z.object({
        messagesDeleted: z.array(z.object({ message: z.object({ id: z.string() }) })).nullish(),
        labelsAdded: z.array(Labelled).nullish(),
        labelsRemoved: z.array(Labelled).nullish(),
      }),
    )
    .nullish(),
  nextPageToken: z.string().nullish(),
  historyId: z.string().min(1),
});

export const ListSchema = z.object({
  messages: z.array(z.object({ id: z.string(), threadId: z.string() })).nullish(),
  nextPageToken: z.string().nullish(),
});

export type GmailPart = {
  mimeType?: string | null | undefined;
  filename?: string | null | undefined;
  headers?: Array<{ name: string; value: string }> | null | undefined;
  body?: { data?: string | null | undefined } | null | undefined;
  parts?: GmailPart[] | null | undefined;
};

const PartSchema: z.ZodType<GmailPart> = z.lazy(() =>
  z.object({
    mimeType: z.string().nullish(),
    filename: z.string().nullish(),
    headers: z.array(z.object({ name: z.string(), value: z.string() })).nullish(),
    body: z.object({ data: z.string().nullish() }).nullish(),
    parts: z.array(PartSchema).nullish(),
  }),
);

export const MessageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  labelIds: z.array(z.string()).nullish(),
  internalDate: z.string().regex(/^\d{1,15}$/),
  payload: PartSchema.nullish(),
});
export type GmailMessage = z.infer<typeof MessageSchema>;

// Un fil lu avec format=metadata : ses messages dans l'ordre, avec leurs libellés et leurs en-têtes, sans leur corps.
// Leur date n'est pas exigée : la documentation ne promet pour ce format que « IDs, labels, and email headers ».
export const ThreadSchema = z.object({
  messages: z.array(MessageSchema.omit({ internalDate: true })).nullish(),
});

// Le brouillon créé : seul son identifiant est gardé.
export const DraftSchema = z.object({ id: z.string().min(1).max(200) });

// Le mail envoyé : son fil, où le lien de la discussion mène.
export const SentSchema = z.object({ threadId: z.string().min(1).max(200) });

// La surveillance acceptée (watch) : le point de l'historique d'où partent les alertes.
export const WatchSchema = z.object({ historyId: z.string().min(1) });
