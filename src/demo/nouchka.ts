import { and, eq, like, notInArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import type { AuthorSide } from '@/capture/turn';
import { DEPARTMENT_IDS, isJobOf } from '@/lib/onboarding';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { ingestConnectorItems } from '@/server/connectors/ingest-items';
import { type NormalizedItem, normalizeItem } from '@/server/connectors/normalize';
import type { ConnectorItem, ConnectorTurn } from '@/server/connectors/types';
import { members, organizations, users } from '@/server/db/schema/auth';
import { connections } from '@/server/db/schema/connections';
import { reportingLines } from '@/server/db/schema/organisation';
import raw from './nouchka.json' with { type: 'json' };

// L'espace de démonstration « Nouchka » (une céramiste inventée), pour filmer Leon : tout ce qu'on y montre est en
// anglais. Créer = effacer l'ancien puis tout refaire ; effacer ne touche qu'au slug et au domaine ci-dessous.

export const NOUCHKA_SLUG = 'nouchka';
export const NOUCHKA_DOMAIN = 'nouchka.com';
const IN_DOMAIN = `%@${NOUCHKA_DOMAIN}`;
const PROVIDERS = ['gmail', 'slack', 'linear', 'drive'] as const;

// Le rôle propriétaire, hors RLS.
export type AdminDb = NodePgDatabase;
type AdminTx = Parameters<Parameters<AdminDb['transaction']>[0]>[0];

const Email = z.email();
const Said = z.object({ author: Email, created_at: z.string(), body: z.string() });
const Common = {
  id: z.string(),
  title: z.string(),
  author: Email,
  created_at: z.string(),
  visible_to: z.union([z.literal('workspace'), z.array(Email).min(1)]),
};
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
  contacts: z.array(z.object({ email: Email, name: z.string() })),
  items: z.array(
    z.discriminatedUnion('source', [
      z.object({
        ...Common,
        source: z.literal('gmail'),
        messages: z
          .array(
            z.object({
              from: Email,
              to: z.array(Email),
              cc: z.array(Email).optional(),
              date: z.string(),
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
    ]),
  ),
});
export type Nouchka = z.infer<typeof NouchkaSchema>;
type Item = Nouchka['items'][number];
export const NOUCHKA: Nouchka = NouchkaSchema.parse(raw);

const sideOf = (email: string): AuthorSide =>
  email.endsWith(`@${NOUCHKA_DOMAIN}`) ? 'team' : 'external';
const utcDay = (iso: string) => new Date(iso).toISOString().slice(0, 10);

// Un élément comme le relèverait le connecteur de son outil (gmail/map.ts, slack/connector.ts, linear/map.ts,
// drive/connector.ts), sans lien : le panneau de Leon l'ouvre. `team` : l'équipe Linear.
function toConnectorItem(
  item: Item,
  person: (email: string) => ConnectorTurn['author'],
  team: string,
): ConnectorItem {
  const base = { title: item.title, url: null, origin: {} };
  switch (item.source) {
    case 'gmail': {
      const turns = item.messages.map(
        (message, index): ConnectorTurn => ({
          externalId: `message:${item.id}:${index + 1}`,
          role: 'participant',
          author: person(message.from),
          side: sideOf(message.from),
          // Un correspondant est une personne, pas un envoi automatique : ce que gmail/map.ts lirait.
          ...(sideOf(message.from) === 'external' ? { automated: false } : {}),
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

type Planned = { provider: Item['source']; item: NormalizedItem; readers: string[] | null };

// Tout se vérifie et se construit avant la moindre écriture.
function plan(data: Nouchka): { login: Nouchka['members'][number]; items: Planned[] } {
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
  const items = data.items.map((item): Planned => {
    const normalized = normalizeItem(
      toConnectorItem(item, person, data.workspace.name),
      item.source,
    );
    if (!normalized) throw new Error(`Refused: item ${item.id} does not normalize.`);
    const readers = item.visible_to === 'workspace' ? null : item.visible_to;
    // Le créateur des connexions écrit chaque source : il doit en être lecteur (RLS).
    if (readers && (!readers.includes(login.email) || readers.some((email) => !names.has(email))))
      throw new Error(`Refused: ${item.id} must be readable by ${login.email} and members only.`);
    return { provider: item.source, item: normalized, readers };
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

// `passwordHash` : celui de hashPassword (better-auth/crypto), pour le seul compte qui se connecte. L'indexation n'est
// que mise en file : c'est le serveur branché sur cette base qui la fait.
export async function createNouchka(
  admin: AdminDb,
  passwordHash: string,
  data: Nouchka = NOUCHKA,
): Promise<{
  tenantId: string;
  login: string;
  people: number;
  connections: number;
  sources: number;
  turns: number;
}> {
  const { login, items } = plan(data);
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
          label: provider === 'gmail' ? login.email : `${login.name} (${data.workspace.name})`,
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
    login: login.email,
    people: data.members.length,
    connections: PROVIDERS.length,
    sources: items.length,
    turns,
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
