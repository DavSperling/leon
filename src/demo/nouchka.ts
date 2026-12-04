import { and, eq, like, notInArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import type { AuthorSide } from '@/capture/turn';
import { DEPARTMENT_IDS, isJobOf } from '@/lib/onboarding';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { ingestConnectorItems } from '@/server/connectors/ingest-items';
import { type NormalizedItem, normalizeItem } from '@/server/connectors/normalize';
import { eventToItem } from '@/server/connectors/outlook/map';
import type { ConnectorItem, ConnectorTurn } from '@/server/connectors/types';
import { members, organizations, users } from '@/server/db/schema/auth';
import { connections } from '@/server/db/schema/connections';
import { reportingLines } from '@/server/db/schema/organisation';
import raw from './nouchka.json' with { type: 'json' };
import homeRaw from './nouchka-accueil.json' with { type: 'json' };
import { daysBetween, shiftDates } from './shift-dates';

// L'espace de démonstration « Nouchka » (une céramiste inventée), pour filmer Leon : tout ce qu'on y montre est en
// anglais. Créer = effacer l'ancien puis tout refaire ; effacer ne touche qu'au slug et au domaine ci-dessous. Deux
// fichiers : l'espace (nouchka.json), puis ce qui remplit l'Accueil de Riemann (nouchka-accueil.json), écrit pour son
// `reference_day` et décalé au jour de l'enregistrement.

export const NOUCHKA_SLUG = 'nouchka';
export const NOUCHKA_DOMAIN = 'nouchka.com';
const IN_DOMAIN = `%@${NOUCHKA_DOMAIN}`;
// Outlook : son agenda seulement, le seul que lit « Cette semaine » (agenda/agenda.ts).
const PROVIDERS = ['gmail', 'slack', 'linear', 'drive', 'outlook'] as const;
type Provider = (typeof PROVIDERS)[number];

// Le rôle propriétaire, hors RLS.
export type AdminDb = NodePgDatabase;
type AdminTx = Parameters<Parameters<AdminDb['transaction']>[0]>[0];

const Email = z.email();
// Avec son fuseau : sans lui, une date échoue ici au lieu de rester non décalée (shift-dates.ts ne la reconnaît pas).
const Instant = z.iso.datetime({ offset: true });
const Said = z.object({ author: Email, created_at: Instant, body: z.string() });
const Common = {
  id: z.string(),
  title: z.string(),
  author: Email,
  created_at: Instant,
  visible_to: z.union([z.literal('workspace'), z.array(Email).min(1)]),
};
const Contact = z.object({ email: Email, name: z.string() });
const ItemSchema = z.discriminatedUnion('source', [
  z.object({
    ...Common,
    source: z.literal('gmail'),
    messages: z
      .array(
        z.object({
          from: Email,
          to: z.array(Email),
          cc: z.array(Email).optional(),
          date: Instant,
          body: z.string(),
        }),
      )
      .min(1),
  }),
  z.object({
    ...Common,
    source: z.literal('slack'),
    channel: z.string(),
    body: z.string(),
    replies: z.array(Said).optional(),
  }),
  z.object({
    ...Common,
    source: z.literal('linear'),
    status: z.string(),
    assignee: Email,
    body: z.string(),
    comments: z.array(Said).optional(),
  }),
  z.object({ ...Common, source: z.literal('drive'), body: z.string() }),
]);
const NouchkaSchema = z.object({
  workspace: z.object({ name: z.string(), domain: z.string() }),
  members: z.array(
    z
      .object({
        name: z.string(),
        email: Email,
        title: z.string(),
        // Un poste de la liste de l'app (src/lib/onboarding.ts) : la page Équipe afficherait « Other » pour le titre.
        department: z.enum(DEPARTMENT_IDS),
        job: z.string(),
        manager: Email.optional(),
        demo_login: z.boolean().optional(),
      })
      .refine((member) => isJobOf(member.department, member.job), {
        message: 'job is not a job of this department',
      }),
  ),
  // Les correspondants hors de Nouchka, nommés comme leur en-tête From le ferait.
  contacts: z.array(Contact),
  items: z.array(ItemSchema),
});
export type Nouchka = z.infer<typeof NouchkaSchema>;
type Item = Nouchka['items'][number];
export const NOUCHKA: Nouchka = NouchkaSchema.parse(raw);

// Le second fichier : des éléments de plus, un commentaire à ajouter à un ticket du premier, et les réunions de la
// semaine de Riemann, écrites dans son agenda Outlook.
const EventSchema = z.object({
  ...Common,
  source: z.literal('google_calendar'),
  start: Instant,
  end: Instant,
  attendees: z.array(Email).min(1),
  body: z.string(),
});
type Event = z.infer<typeof EventSchema>;
const HomeSchema = z.object({
  reference_day: z.string(),
  contacts: z.array(Contact),
  items: z.array(
    z.union([
      ItemSchema,
      z.object({
        ...Said.shape,
        id: z.string(),
        source: z.literal('linear'),
        kind: z.literal('comment'),
        parent: z.string(),
        // Il rejoint un ticket visible de l'équipe : un commentaire restreint s'y ouvrirait à tous.
        visible_to: z.literal('workspace'),
      }),
      EventSchema,
    ]),
  ),
});
export type NouchkaHome = z.infer<typeof HomeSchema>;
export const NOUCHKA_HOME: NouchkaHome = HomeSchema.parse(homeRaw);

type Everything = Nouchka & { events: Event[] };

// Les deux fichiers en un : le commentaire rejoint son ticket (le même élément, un tour de plus), les réunions vont à
// part.
function withHome(data: Nouchka, home: NouchkaHome): Everything {
  const items = [...data.items];
  const events: Event[] = [];
  for (const item of home.items) {
    if ('parent' in item) {
      const index = items.findIndex((one) => one.id === item.parent);
      const parent = items[index];
      if (parent?.source !== 'linear')
        throw new Error(`Refused: ${item.id} has no Linear issue ${item.parent}.`);
      const { author, created_at, body } = item;
      items[index] = {
        ...parent,
        comments: [...(parent.comments ?? []), { author, created_at, body }],
      };
    } else if (item.source === 'google_calendar') events.push(item);
    else items.push(item);
  }
  return { ...data, contacts: [...data.contacts, ...home.contacts], items, events };
}

const sideOf = (email: string): AuthorSide =>
  email.endsWith(`@${NOUCHKA_DOMAIN}`) ? 'team' : 'external';
const utcDay = (iso: string) => new Date(iso).toISOString().slice(0, 10);

// Un élément comme le relèverait le connecteur de son outil (gmail/map.ts, slack/connector.ts, linear/map.ts,
// drive/connector.ts), sans lien : le panneau de Leon l'ouvre. `team` : l'équipe Linear. `owner` : à qui est la boîte
// Gmail.
function toConnectorItem(
  item: Item,
  person: (email: string) => ConnectorTurn['author'],
  team: string,
  owner: string,
): ConnectorItem {
  const base = { title: item.title, url: null, origin: {} };
  switch (item.source) {
    case 'gmail': {
      const turns = item.messages.map(
        (message, index): ConnectorTurn => ({
          // « message:<id> » sans « : » ni « # » : la forme que lit l'Accueil (portrait/sent-mails.ts, MESSAGE).
          externalId: `message:${item.id}-${index + 1}`,
          role: 'participant',
          author: person(message.from),
          // Comme gmail/map.ts : seul ce qu'envoie le propriétaire de la boîte est de l'équipe ; le reste vient d'une
          // personne, pas d'un envoi automatique.
          ...(message.from === owner ? { side: 'team' as const } : { automated: false }),
          recipients: { to: message.to, cc: message.cc ?? [] },
          text: message.body,
          ts: message.date,
        }),
      );
      const updatedAt = turns.at(-1)?.ts ?? item.created_at;
      return { ...base, externalId: `thread:${item.id}`, nature: 'fil', updatedAt, turns };
    }
    case 'slack': {
      const channel = item.channel.replace(/^#/, '');
      const said = [{ author: item.author, created_at: item.created_at, body: item.body }];
      const turns = [...said, ...(item.replies ?? [])].map(
        (message, index): ConnectorTurn => ({
          externalId: `message:${index + 1}`,
          role: 'participant',
          author: person(message.author),
          text: message.body,
          ts: message.created_at,
        }),
      );
      return {
        ...base,
        externalId: `channel:${channel}:${utcDay(item.created_at)}`,
        nature: 'fil',
        updatedAt: turns.at(-1)?.ts ?? item.created_at,
        origin: { channel },
        turns,
      };
    }
    case 'linear': {
      const comments = item.comments ?? [];
      const updatedAt = comments.at(-1)?.created_at ?? item.created_at;
      const document = (externalId: string, text: string, ts: string): ConnectorTurn => ({
        externalId,
        role: 'document',
        author: person(item.author),
        text,
        ts,
      });
      const assignee = person(item.assignee).name;
      return {
        ...base,
        externalId: `issue:${item.id}`,
        nature: 'ticket',
        updatedAt,
        origin: { team },
        // L'état vaut à la dernière activité ; la description, sans date de modification, à la création.
        turns: [
          document('etat', `Status: ${item.status} · Assignee: ${assignee}`, updatedAt),
          document('body', item.body, item.created_at),
          ...comments.map(
            (comment, index): ConnectorTurn => ({
              externalId: `comment:${index + 1}`,
              role: 'participant',
              author: person(comment.author),
              text: comment.body,
              ts: comment.created_at,
            }),
          ),
        ],
      };
    }
    case 'drive':
      return {
        ...base,
        externalId: `file:${item.id}`,
        nature: 'page',
        updatedAt: item.created_at,
        turns: [
          {
            externalId: 'body',
            role: 'document',
            author: person(item.author),
            side: sideOf(item.author),
            text: item.body,
            ts: item.created_at,
          },
        ],
      };
  }
}

// Une réunion comme Graph la rendrait (outlook/schemas.ts, en UTC), passée par le connecteur Outlook lui-même.
function toMeeting(
  event: Event,
  person: (email: string) => ConnectorTurn['author'],
  owner: string,
): ConnectorItem | null {
  const contact = (email: string) => {
    const { name, email: address } = person(email);
    return { emailAddress: { name, address } };
  };
  const utc = (iso: string) => ({ dateTime: new Date(iso).toISOString(), timeZone: 'UTC' });
  return eventToItem({
    id: event.id,
    subject: event.title,
    lastModifiedDateTime: event.created_at,
    start: utc(event.start),
    end: utc(event.end),
    organizer: contact(event.author),
    isOrganizer: event.author === owner,
    attendees: event.attendees.map(contact),
    body: { contentType: 'text', content: event.body },
  });
}

type Planned = { provider: Provider; item: NormalizedItem; readers: string[] | null };

// Tout se vérifie et se construit avant la moindre écriture.
function plan(data: Everything): { login: Nouchka['members'][number]; items: Planned[] } {
  if (
    data.workspace.domain !== NOUCHKA_DOMAIN ||
    data.members.some((member) => !member.email.endsWith(`@${NOUCHKA_DOMAIN}`))
  )
    throw new Error(`Refused: the demo data must stay in ${NOUCHKA_DOMAIN}.`);
  const login = data.members.find((member) => member.demo_login);
  if (!login) throw new Error('Refused: no member has demo_login.');
  const names = new Map(data.members.map((member) => [member.email, member.name]));
  const contacts = new Map(data.contacts.map((contact) => [contact.email, contact.name]));
  for (const member of data.members)
    if (member.manager && !names.has(member.manager))
      throw new Error(`Refused: unknown manager ${member.manager}.`);
  const person = (email: string) => {
    const name = names.get(email) ?? contacts.get(email);
    if (!name) throw new Error(`Refused: unknown person ${email}.`);
    return { name, email };
  };
  const all = [
    ...data.items.map((item) => ({
      item,
      provider: item.source,
      built: toConnectorItem(item, person, data.workspace.name, login.email),
    })),
    ...data.events.map((item) => ({
      item,
      provider: 'outlook' as const,
      built: toMeeting(item, person, login.email),
    })),
  ];
  const seen = new Set<string>();
  const items = all.map(({ item, provider, built }): Planned => {
    const normalized = built && normalizeItem(built, provider);
    if (!normalized) throw new Error(`Refused: item ${item.id} does not normalize.`);
    // Deux éléments du même identifiant (deux messages Slack d'un canal le même jour) n'en feraient qu'un.
    const key = `${provider}|${normalized.externalId}`;
    if (seen.has(key)) throw new Error(`Refused: ${item.id} is a second ${normalized.externalId}.`);
    seen.add(key);
    const readers = item.visible_to === 'workspace' ? null : item.visible_to;
    // Le créateur des connexions écrit chaque source : il doit en être lecteur (RLS).
    if (readers && (!readers.includes(login.email) || readers.some((email) => !names.has(email))))
      throw new Error(`Refused: ${item.id} must be readable by ${login.email} and members only.`);
    return { provider, item: normalized, readers };
  });
  return { login, items };
}

function idOf(ids: Map<string, string>, key: string): string {
  const id = ids.get(key);
  if (!id) throw new Error(`Missing id for ${key}.`);
  return id;
}

// Un compte du domaine dans une autre organisation, ou quelqu'un d'ailleurs dans l'organisation « nouchka » (un vrai
// client qui aurait pris ce slug), ou un compte du domaine absent des données (`emails`) : on refuse, plutôt que
// d'effacer la mémoire de quelqu'un.
async function refuseMixed(tx: AdminTx, emails: string[]): Promise<void> {
  const { rows } = await tx.execute(sql`
    select 1 from member m
      join "user" u on u.id = m."userId"
      join organization o on o.id = m."organizationId"
     where (u.email like ${IN_DOMAIN}) <> (o.slug = ${NOUCHKA_SLUG})
     limit 1`);
  if (rows.length > 0)
    throw new Error(
      `Refused: an @${NOUCHKA_DOMAIN} account is in another organization, or the "${NOUCHKA_SLUG}" organization has someone from elsewhere.`,
    );
  const [stranger] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(like(users.email, IN_DOMAIN), notInArray(users.email, emails)))
    .limit(1);
  if (stranger)
    throw new Error(
      `Refused: an @${NOUCHKA_DOMAIN} account exists that is not one of the demo members.`,
    );
}

export type Deleted = {
  organizations: number;
  users: number;
  connections: number;
  sources: number;
  turns: number;
};

// L'organisation d'abord : tout ce qui porte son tenant_id part en cascade, puis les comptes du domaine (sessions,
// comptes de connexion, jetons… en cascade aussi).
async function deleteIn(tx: AdminTx, emails: string[]): Promise<Deleted> {
  await refuseMixed(tx, emails);
  const { rows } = await tx.execute<Omit<Deleted, 'organizations' | 'users'>>(sql`
    with o as (select id from organization where slug = ${NOUCHKA_SLUG})
    select (select count(*) from connections where tenant_id in (select id from o))::int as connections,
           (select count(*) from sources where tenant_id in (select id from o))::int as sources,
           (select count(*) from turns where tenant_id in (select id from o))::int as turns`);
  const orgs = await tx
    .delete(organizations)
    .where(eq(organizations.slug, NOUCHKA_SLUG))
    .returning({ id: organizations.id });
  const people = await tx
    .delete(users)
    .where(like(users.email, IN_DOMAIN))
    .returning({ id: users.id });
  return {
    organizations: orgs.length,
    users: people.length,
    connections: rows[0]?.connections ?? 0,
    sources: rows[0]?.sources ?? 0,
    turns: rows[0]?.turns ?? 0,
  };
}

const emailsOf = (data: Nouchka) => data.members.map((member) => member.email);

export function deleteNouchka(admin: AdminDb): Promise<Deleted> {
  return admin.transaction((tx) => deleteIn(tx, emailsOf(NOUCHKA)));
}

const setPartage = (admin: AdminDb, connectionId: string, acl: string[]) =>
  admin.update(connections).set({ partage: acl }).where(eq(connections.id, connectionId));

// Le libellé d'une connexion, dans la forme de son outil : l'adresse de la boîte Gmail ; « pseudo (espace) » pour Slack,
// d'où Leon tire le nom des mentions « @Riemann » du point du matin (toolNames, search/people.ts).
function labelOf(provider: Provider, login: Nouchka['members'][number], workspace: string): string {
  const first = login.name.split(' ')[0];
  if (provider === 'gmail') return login.email;
  if (provider === 'slack') return `${first} (${workspace})`;
  if (provider === 'outlook') return `${first}'s calendar`;
  return `${login.name} (${workspace})`;
}

// `passwordHash` : celui de hashPassword (better-auth/crypto), pour le seul compte qui se connecte. `day` : le jour de
// l'enregistrement (AAAA-MM-JJ), où les dates des deux fichiers sont décalées (`shift`, en jours). L'indexation n'est
// que mise en file : c'est le serveur branché sur cette base qui la fait.
export async function createNouchka(
  admin: AdminDb,
  passwordHash: string,
  day: string,
  data: Nouchka = NOUCHKA,
  home: NouchkaHome = NOUCHKA_HOME,
): Promise<{
  tenantId: string;
  loginId: string;
  login: string;
  people: number;
  connections: number;
  sources: number;
  turns: number;
  shift: number;
}> {
  const shift = daysBetween(home.reference_day, day);
  const { login, items } = plan(shiftDates(withHome(data, home), shift));
  const now = new Date();
  const { tenantId, loginId, userIds, connectionIds } = await admin.transaction(async (tx) => {
    await deleteIn(tx, emailsOf(data));
    const [org] = await tx
      .insert(organizations)
      .values({ name: data.workspace.name, slug: NOUCHKA_SLUG, createdAt: now })
      .returning({ id: organizations.id });
    if (!org) throw new Error('Organization not created.');
    const userIds = new Map<string, string>();
    const memberIds = new Map<string, string>();
    for (const person of data.members) {
      const [user] = await tx
        .insert(users)
        .values({
          name: person.name,
          email: person.email,
          emailVerified: true,
          locale: 'en',
          accessApprovedAt: now,
        })
        .returning({ id: users.id });
      if (!user) throw new Error(`User ${person.email} not created.`);
      const [member] = await tx
        .insert(members)
        .values({
          organizationId: org.id,
          userId: user.id,
          role: person.email === login.email ? 'owner' : 'member',
          createdAt: now,
          department: person.department,
          job: person.job,
          onboardedAt: now,
          // Comme setManager : un rattachement posé à la main, que l'import de l'annuaire ne touche plus.
          rattachementManuel: person.manager !== undefined,
        })
        .returning({ id: members.id });
      if (!member) throw new Error(`Member ${person.email} not created.`);
      userIds.set(person.email, user.id);
      memberIds.set(person.email, member.id);
    }
    const loginId = idOf(userIds, login.email);
    // Compte « credential » de Better Auth : seul Riemann se connecte, par e-mail et mot de passe.
    await tx.execute(sql`insert into account ("accountId", "providerId", "userId", password, "createdAt", "updatedAt")
                         values (${loginId}, 'credential', ${loginId}, ${passwordHash}, now(), now())`);
    const lines = data.members.flatMap((person) =>
      person.manager
        ? [
            {
              tenantId: org.id,
              memberId: idOf(memberIds, person.email),
              managerId: idOf(memberIds, person.manager),
            },
          ]
        : [],
    );
    if (lines.length > 0) await tx.insert(reportingLines).values(lines);
    const connectionIds = new Map<string, string>();
    for (const provider of PROVIDERS) {
      const own = items.filter((planned) => planned.provider === provider);
      const [connection] = await tx
        .insert(connections)
        .values({
          tenantId: org.id,
          createdBy: loginId,
          provider,
          label: labelOf(provider, login, data.workspace.name),
          config: {},
          // Aucune clé derrière : la connexion n'est jamais relevée (next_sync_at nul), son secret jamais lu.
          secret: 'v1:nouchka-demo',
          secretHint: 'demo',
          status: 'active',
          since: new Date(
            Math.min(...own.flatMap(({ item }) => item.turns.map((t) => t.ts.getTime()))),
          ),
          nextSyncAt: null,
          lastSyncAt: now,
          itemsSynced: own.length,
          acl: [org.id],
          partage: [org.id],
        })
        .returning({ id: connections.id });
      if (!connection) throw new Error(`Connection ${provider} not created.`);
      connectionIds.set(provider, connection.id);
    }
    return { tenantId: org.id, loginId, userIds, connectionIds };
  });

  // Par l'ingestion des connecteurs, au nom de Riemann : sources, tours et runs comme une relève, indexation en file.
  const ctx = await resolveTenantContext(loginId, tenantId);
  if (!ctx) throw new Error('Demo login is not a member of the demo organization.');
  let turns = 0;
  for (const provider of PROVIDERS) {
    const connection = { id: idOf(connectionIds, provider), provider, createdBy: loginId };
    const open: NormalizedItem[] = [];
    for (const { provider: itemProvider, item, readers } of items) {
      if (itemProvider !== provider) continue;
      if (readers === null) {
        open.push(item);
        continue;
      }
      // Le restreint entre pendant que la connexion ne partage qu'à ses lecteurs : sa source, ses tours et son run
      // n'ont jamais d'accès plus large.
      await setPartage(
        admin,
        connection.id,
        readers.map((email) => idOf(userIds, email)),
      );
      turns += (await ingestConnectorItems(ctx, connection, [item])).turns;
    }
    await setPartage(admin, connection.id, [tenantId]);
    turns += (await ingestConnectorItems(ctx, connection, open)).turns;
  }
  return {
    tenantId,
    loginId,
    login: login.email,
    people: data.members.length,
    connections: PROVIDERS.length,
    sources: items.length,
    turns,
    shift,
  };
}

// Où en est l'indexation de l'espace : runs en attente ou en cours, runs en échec (avec l'erreur de l'un d'eux, un
// résumé sans texte capté : runs.ts), passages, passages qui ont un vecteur.
export type IndexingState = {
  pending: number;
  failed: number;
  error: string | null;
  passages: number;
  vectors: number;
};
export async function indexingState(admin: AdminDb, tenantId: string): Promise<IndexingState> {
  const { rows } = await admin.execute<IndexingState>(sql`
    select (select count(*) from ingest_runs where tenant_id = ${tenantId} and status not in ('done', 'failed'))::int as pending,
           (select count(*) from ingest_runs where tenant_id = ${tenantId} and status = 'failed')::int as failed,
           (select error from ingest_runs where tenant_id = ${tenantId} and status = 'failed' limit 1) as error,
           (select count(*) from passages where tenant_id = ${tenantId})::int as passages,
           (select count(distinct passage_id) from passage_vectors where tenant_id = ${tenantId})::int as vectors`);
  const [state] = rows;
  if (!state) throw new Error('Indexing state not read.');
  return state;
}
