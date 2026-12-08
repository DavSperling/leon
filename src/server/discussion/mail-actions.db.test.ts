import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ActionView } from '@/lib/actions';
import type { TenantContext } from '@/server/auth/tenant-context';
import { createConnection } from '@/server/connectors/connections';
import { OAUTH_SECRET_FIELDS } from '@/server/connectors/oauth';
import type { AgentTool } from '@/server/llm/llm';
import { adminPool } from '@/test/db';
import { type FakeRoute, fakeFetch } from '@/test/fake-fetch';
import { createTestTenant } from '@/test/fixtures';
import { LEA, mailThread, received } from '@/test/mail-threads';
import { decideAction } from './decide-action';
import { createDiscussion } from './discussions';
import { mailTools, myMailboxes } from './mail-actions';

vi.mock('@/server/pipeline/queue');

// Envoyer un mail et mettre un fil à la corbeille depuis une discussion (mail-actions.ts), sur de vraies lignes : l'outil
// propose sans rien écrire chez Gmail ; seul le clic envoie, une fois, avec la boîte de l'utilisateur ; jamais le fil
// d'un collègue. Données inventées : Julie et Paul chez Acme, Léa leur cliente, des adresses en .test.

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const tenantIds: string[] = [];
afterAll(async () => {
  await adminPool.query('delete from sources where tenant_id = any($1)', [tenantIds]);
  await adminPool.query('delete from connections where tenant_id = any($1)', [tenantIds]);
});

async function team(): Promise<[TenantContext, TenantContext]> {
  const { tenantId, members } = await createTestTenant(['Julie Martin', 'Paul Durand']);
  tenantIds.push(tenantId);
  return members as [TenantContext, TenantContext];
}

// Sa boîte, branchée par elle par l'appli Google ou Microsoft de Leon.
const mailbox = (ctx: TenantContext, provider: 'gmail' | 'outlook') =>
  createConnection(ctx, {
    provider,
    label: 'julie@acme.test',
    config: {
      authMode: 'oauth',
      accessToken: `jeton-${provider}`,
      refreshToken: 'r',
      expiresAt: null,
    },
    secretFields: OAUTH_SECRET_FIELDS,
    since: new Date(Date.now() - 30 * 86_400_000),
  });

// Le fil de Léa relevé par sa boîte : sa source Leon et son fil chez Gmail.
async function thread(
  ctx: TenantContext,
  connectionId: string,
  provider: 'gmail' | 'outlook' = 'gmail',
) {
  const source = await mailThread(
    ctx,
    'Devis 2027',
    [received(new Date(), 'Et le devis ?', { externalId: 'message:m-devis' })],
    { provider, connectionId },
  );
  const { rows } = await adminPool.query<{ external_id: string }>(
    'select external_id from sources where id = $1',
    [source],
  );
  return { source, gmailThread: rows[0]?.external_id.replace('thread:', '') ?? '' };
}

const threadRoute = (gmailThread: string): FakeRoute => ({
  url: new RegExp(`^${GMAIL}/threads/${gmailThread}\\?`),
  json: {
    messages: [
      {
        id: 'm-devis',
        threadId: gmailThread,
        labelIds: ['INBOX'],
        payload: {
          headers: [
            { name: 'Message-ID', value: '<m-devis@client.test>' },
            { name: 'Subject', value: 'Devis 2027' },
            { name: 'From', value: `Léa Roy <${LEA}>` },
          ],
        },
      },
    ],
  },
});

async function tools(ctx: TenantContext, routes: FakeRoute[]) {
  const discussionId = await createDiscussion(ctx, { question: 'Réponds-lui' });
  const fetchImpl = fakeFetch(routes);
  const proposed: ActionView[] = [];
  const list = mailTools(
    ctx,
    {
      budget: { chars: 40_000 },
      discussionId,
      fetchImpl,
      asked: 'Réponds-lui',
      onAction: (action) => proposed.push(action),
    },
    await myMailboxes(ctx),
  );
  const run = async (name: string, input: Record<string, unknown>) => {
    const tool = list.find((one) => one.name === name) as AgentTool;
    return tool.run(tool.input.parse(input));
  };
  return { list, run, proposed, fetchImpl };
}

describe('envoyer_mail', () => {
  it('propose la réponse à Léa sans rien envoyer ; le clic l’envoie une fois, dans son fil', async () => {
    const [julie] = await team();
    const gmail = await mailbox(julie, 'gmail');
    const { source, gmailThread } = await thread(julie, gmail);
    const { run, proposed, fetchImpl } = await tools(julie, [threadRoute(gmailThread)]);

    const text = await run('envoyer_mail', { source, texte: 'Bonjour Léa,\n\nLe voici.' });

    expect(text).toContain('Rien n’est encore fait');
    const [action] = proposed;
    expect(action?.params).toMatchObject({
      to: LEA,
      subject: 'Re: Devis 2027',
      body: 'Bonjour Léa,\n\nLe voici.',
      source,
    });
    // Une lecture du fil, et rien d'envoyé.
    expect(fetchImpl.calls.map((call) => call.method)).toEqual(['GET']);

    const click = fakeFetch([
      threadRoute(gmailThread),
      { method: 'POST', url: `${GMAIL}/messages/send`, json: { id: 's1', threadId: gmailThread } },
    ]);
    const done = await decideAction(julie, action?.id ?? '', 'confirmer', { fetchImpl: click });

    expect(done).toMatchObject({
      status: 'faite',
      result: { url: `https://mail.google.com/mail/#all/${gmailThread}`, error: null },
    });
    const sent = click.calls.at(-1)?.body as { raw: string; threadId: string };
    expect(sent.threadId).toBe(gmailThread);
    const message = Buffer.from(sent.raw, 'base64url').toString('utf8');
    expect(message).toContain(`To: ${LEA}`);
    expect(message).toContain('In-Reply-To: <m-devis@client.test>');
    // Un second clic ne renvoie rien.
    const again = fakeFetch([]);
    await decideAction(julie, action?.id ?? '', 'confirmer', { fetchImpl: again });
    expect(again.calls).toHaveLength(0);
  });

  it('n’est pas offert sans boîte Gmail à soi ; le fil d’un collègue n’est jamais proposé', async () => {
    const [julie, paul] = await team();
    const { source } = await thread(julie, await mailbox(julie, 'gmail'));

    expect((await tools(paul, [])).list).toEqual([]);

    await mailbox(paul, 'gmail');
    const { run, proposed, fetchImpl } = await tools(paul, []);
    expect(await run('envoyer_mail', { source, texte: 'Bonjour' })).toContain('rien n’est proposé');
    expect(proposed).toEqual([]);
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it('un nouveau mail demande ses destinataires et son objet', async () => {
    const [julie] = await team();
    await mailbox(julie, 'gmail');
    const { run, proposed } = await tools(julie, []);

    expect(await run('envoyer_mail', { texte: 'Bonjour' })).toContain('rien n’est proposé');
    await run('envoyer_mail', { a: [LEA], objet: 'Devis 2027', texte: 'Bonjour' });
    expect(proposed[0]?.params).toMatchObject({ to: LEA, subject: 'Devis 2027' });
    expect(proposed[0]?.params.source).toBeUndefined();
  });
});

describe('supprimer_mail', () => {
  it('Gmail : le fil entier à la corbeille, au clic seulement', async () => {
    const [julie] = await team();
    const { source, gmailThread } = await thread(julie, await mailbox(julie, 'gmail'));
    const { run, proposed, fetchImpl } = await tools(julie, []);

    await run('supprimer_mail', { source });
    expect(proposed[0]).toMatchObject({
      kind: 'gmail.supprimer',
      params: { subject: 'Devis 2027' },
    });
    expect(fetchImpl.calls).toHaveLength(0);

    const click = fakeFetch([
      { method: 'POST', url: `${GMAIL}/threads/${gmailThread}/trash`, json: { id: gmailThread } },
    ]);
    expect(
      await decideAction(julie, proposed[0]?.id ?? '', 'confirmer', { fetchImpl: click }),
    ).toMatchObject({
      status: 'faite',
    });
    expect(click.calls).toHaveLength(1);
  });

  it('Outlook : chaque message du fil dans les Éléments supprimés', async () => {
    const [julie] = await team();
    const { source } = await thread(julie, await mailbox(julie, 'outlook'), 'outlook');
    const { run, proposed } = await tools(julie, []);

    await run('supprimer_mail', { source });
    expect(proposed[0]?.kind).toBe('outlook.supprimer');

    const click = fakeFetch([
      {
        method: 'POST',
        url: 'https://graph.microsoft.com/v1.0/me/messages/m-devis/move',
        status: 201,
        json: { id: 'm-devis' },
      },
    ]);
    expect(
      await decideAction(julie, proposed[0]?.id ?? '', 'confirmer', { fetchImpl: click }),
    ).toMatchObject({
      status: 'faite',
    });
    expect(click.calls[0]?.body).toEqual({ destinationId: 'deleteditems' });
  });
});
