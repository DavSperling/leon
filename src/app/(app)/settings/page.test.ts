import { redirect } from 'next/navigation';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FicheSection } from '@/components/verre/reglages/fiche';
import { IntegrationsSettings } from '@/components/verre/reglages/integrations';
import { MemorySection } from '@/components/verre/reglages/memoire';
import { SharingSection } from '@/components/verre/reglages/partage';
import { SettingsTabs } from '@/components/verre/reglages/settings-tabs';
import { type ApiTokenRow, listApiTokens } from '@/server/auth/api-tokens';
import { listGroups } from '@/server/auth/groupes';
import { dreamOffAt, listMembers, notesRefusedAt } from '@/server/auth/members';
import { signedInRecently } from '@/server/auth/session';
import { claudeCodeInstructions, installCommand } from '@/server/cli/install-command';
import { logError } from '@/server/log';
import {
  listMemoryLessons,
  listMemoryNotes,
  listMemoryRepos,
  listMemoryThreads,
} from '@/server/memory/memory-section';
import { readSharing } from '@/server/memory/partages';
import { listProposals } from '@/server/memory/proposals';
import { RESOURCE } from '@/server/oauth/metadata';
import { readFicheScreen } from '@/server/portrait/screen';
import SettingsPage from './page';

// La page lit beaucoup de choses ; seul le partage des jetons entre jetons personnels, ordinateurs connectés,
// assistants connectés et extensions (le groupe Assistants) se teste ici (S14, M08), par la sorte (`kind`) de chaque jeton. Les actions importent Better Auth : les sections ne sont jamais dessinées, seulement bâties.
vi.mock('@/app/(app)/settings/actions', () => ({}));
vi.mock('@/server/auth/api-tokens', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/auth/api-tokens')>()),
  listApiTokens: vi.fn(),
}));
vi.mock('@/server/auth/session', () => ({
  hasPassword: vi.fn(async () => true),
  requireUserContext: vi.fn(async () => ({
    userId: 'u1',
    tenantId: 't1',
    principals: ['u1', 't1'],
  })),
  getSession: vi.fn(async () => ({ user: { name: 'Paul', email: 'paul@example.com' } })),
  signedInRecently: vi.fn(async () => true),
}));
vi.mock('@/server/memory/lessons', () => ({ LESSON_MAX: 300 }));
vi.mock('@/server/memory/memory-section', () => ({
  listMemoryThreads: vi.fn(async () => []),
  listMemoryLessons: vi.fn(async () => []),
  listMemoryNotes: vi.fn(async () => []),
  listMemoryRepos: vi.fn(async () => []),
}));
vi.mock('@/server/memory/proposals', () => ({ listProposals: vi.fn(async () => []) }));
vi.mock('@/server/memory/partages', () => ({
  readSharing: vi.fn(async () => ({ partages: [], lectures: {}, repos: [] })),
}));
vi.mock('@/server/auth/groupes', () => ({ listGroups: vi.fn(async () => []) }));
vi.mock('@/server/portrait/screen', () => ({
  readFicheScreen: vi.fn(async () => ({
    etat: 'sans-boite',
    lines: [],
    sources: {},
  })),
}));
vi.mock('@/server/log', () => ({ logError: vi.fn() }));
vi.mock('@/server/auth/members', () => ({
  listMembers: vi.fn(async () => []),
  canInvite: vi.fn(async () => false),
  getMembership: vi.fn(async () => null),
  notesRefusedAt: vi.fn(async () => null),
  dreamOffAt: vi.fn(async () => null),
}));
vi.mock('@/server/auth/delete-account', () => ({
  deletionInfo: vi.fn(async () => ({ isOwner: false })),
}));
vi.mock('@/server/briefing/about', () => ({
  ABOUT_MAX_CHARS: 1000,
  readAbout: vi.fn(async () => null),
}));
vi.mock('@/server/cli/install-command', () => ({
  installCommand: vi.fn(),
  claudeCodeInstructions: vi.fn(),
}));
vi.mock('@/server/connectors/github/depots-equipe', () => ({
  listDepotsEquipe: vi.fn(async () => ({ depots: [], githubBranche: false })),
}));
vi.mock('@/server/auth/organisation', () => ({ managersSeeAll: vi.fn(async () => true) }));
vi.mock('@/server/auth/sso', () => ({ readSsoSetup: vi.fn(async () => null) }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect ${to}`);
  }),
}));
vi.mock('@/server/env', () => ({ env: { BETTER_AUTH_URL: 'https://leon.example' } }));

const DAY_MS = 24 * 60 * 60 * 1000;
// Sans retour de Google ou de Microsoft (?annuaire=…).
const PROPS = { searchParams: Promise.resolve({}) };
const COMMAND = 'curl -fsSL https://leon.example/install | sh';
const INSTRUCTIONS = `Install Leon: ${COMMAND}`;
const token = (
  id: string,
  name: string,
  kind: ApiTokenRow['kind'] = 'manuel',
  revokedAt: Date | null = null,
  refreshExpiresAt: Date | null = kind === 'assistant' ? new Date(Date.now() + DAY_MS) : null,
): ApiTokenRow => ({
  id,
  name,
  hint: 'abcd',
  createdAt: new Date('2026-11-01T10:00:00Z'),
  lastUsedAt: null,
  revokedAt,
  kind,
  clientName: kind === 'assistant' ? name : null,
  clientHost: kind === 'assistant' ? 'claude.ai' : null,
  refreshExpiresAt,
});

// Les éléments d'un type donné dans l'arbre que la page rend (fragments compris).
function findAll(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, type));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [
    ...(node.type === type ? [node] : []),
    ...findAll(node.props.children as ReactNode, type),
  ];
}

async function integrations(tokens: ApiTokenRow[]) {
  vi.mocked(listApiTokens).mockResolvedValue(tokens);
  const page = (await SettingsPage(PROPS)) as ReactElement;
  const [tabs] = findAll(page, SettingsTabs);
  const panels = tabs?.props.panels as Record<string, ReactNode>;
  const props = findAll(panels.integrations, IntegrationsSettings)[0]?.props;
  return {
    tokens: props?.tokens as { name: string }[] | undefined,
    computers: props?.computers as { name: string }[] | undefined,
    assistants: props?.assistants as { name: string }[] | undefined,
    extensions: props?.extensions as { name: string; hint: string }[] | undefined,
    address: props?.address,
    command: props?.command,
    instructions: props?.instructions,
  };
}

beforeEach(() => {
  vi.mocked(signedInRecently).mockResolvedValue(true);
  vi.mocked(installCommand).mockReturnValue(COMMAND);
  vi.mocked(claudeCodeInstructions).mockReturnValue(INSTRUCTIONS);
});

describe('page de Réglages : jetons, ordinateurs et assistants connectés', () => {
  it('range « Ordinateur : MacBook » dans la section des ordinateurs, pas dans la liste des jetons', async () => {
    const shown = await integrations([
      token('c1', 'Ordinateur : MacBook', 'ordinateur'),
      token('t1', 'Mon script'),
    ]);

    expect(shown.computers?.map((c) => c.name)).toEqual(['MacBook']);
    expect(shown.tokens?.map((t) => t.name)).toEqual(['Mon script']);
  });

  it('range un jeton assistant dans la section des assistants, ni dans les jetons ni dans les ordinateurs', async () => {
    const shown = await integrations([
      token('a1', 'Claude', 'assistant'),
      token('c1', 'Ordinateur : MacBook', 'ordinateur'),
      token('t1', 'Mon script'),
    ]);

    expect(shown.assistants?.map((a) => a.name)).toEqual(['Claude']);
    expect(shown.computers?.map((c) => c.name)).toEqual(['MacBook']);
    expect(shown.tokens?.map((t) => t.name)).toEqual(['Mon script']);
  });

  // Claude compare l'adresse collée à la ressource des métadonnées : la page montre RESOURCE, pas une adresse recomposée.
  it('donne à la section des assistants l’adresse du MCP, celle des métadonnées', async () => {
    const shown = await integrations([]);

    expect(shown.address).toBe('https://leon.example/api/mcp');
    expect(shown.address).toBe(RESOURCE);
  });

  it('ne montre plus la commande à jeton de « Brancher Claude Code »', async () => {
    const page = (await SettingsPage(PROPS)) as ReactElement;
    const [tabs] = findAll(page, SettingsTabs);
    const props = JSON.stringify(tabs?.props.panels, (_, value) =>
      typeof value === 'function' ? undefined : value,
    );

    expect(props).not.toContain('--header');
    expect(props).not.toContain('Les outils de Leon dans Claude Code');
    expect(props).not.toContain('"claude-code"');
  });

  it('donne à la section la commande d’installation et la consigne de Claude Code', async () => {
    const shown = await integrations([]);
    expect(shown.command).toBe(COMMAND);
    expect(shown.instructions).toBe(INSTRUCTIONS);
    expect(claudeCodeInstructions).toHaveBeenCalledWith(expect.any(Function));

    vi.mocked(installCommand).mockReturnValue(null);
    vi.mocked(claudeCodeInstructions).mockReturnValue(null);
    const refused = await integrations([]);
    expect(refused.command).toBeNull();
    expect(refused.instructions).toBeNull();
  });

  // W11 : le jeton tiré par « Se connecter » de l'extension (nommé « Extension » par l'échange) a sa propre liste, sous
  // le titre traduit du panneau de la tuile (`extensionTitle`) ; deux navigateurs se distinguent par l'indice, que la
  // carte montre.
  it('range un jeton extension dans sa propre liste, sous le nom traduit, ni parmi les ordinateurs ni parmi les jetons', async () => {
    const shown = await integrations([
      token('e1', 'Extension', 'extension'),
      token('c1', 'Ordinateur : MacBook', 'ordinateur'),
      token('a1', 'Claude', 'assistant'),
      token('t1', 'Mon script'),
    ]);

    expect(shown.extensions).toEqual([
      expect.objectContaining({ id: 'e1', name: 'Extension navigateur', hint: 'abcd' }),
    ]);
    expect(shown.computers?.map((c) => c.name)).toEqual(['MacBook']);
    expect(shown.assistants?.map((a) => a.name)).toEqual(['Claude']);
    expect(shown.tokens?.map((t) => t.name)).toEqual(['Mon script']);
  });

  it('un jeton révoqué disparaît des quatre listes', async () => {
    const revoked = new Date('2026-11-02T10:00:00Z');
    const shown = await integrations([
      token('c1', 'Ordinateur : MacBook', 'ordinateur', revoked),
      token('t1', 'Mon script', 'manuel', revoked),
      token('a1', 'Claude', 'assistant', revoked),
      token('e1', 'Extension', 'extension', revoked),
    ]);

    expect(shown.computers).toEqual([]);
    expect(shown.tokens).toEqual([]);
    expect(shown.assistants).toEqual([]);
    expect(shown.extensions).toEqual([]);
  });

  // Un assistant dont le renouvellement a expiré ne se reconnectera plus : il ne reste dans la liste qu'en apparence.
  it('ne montre un assistant que si son renouvellement n’a pas expiré', async () => {
    const shown = await integrations([
      token('a1', 'Claude', 'assistant', null, new Date(Date.now() - 1000)),
      token('a2', 'ChatGPT', 'assistant', null, new Date(Date.now() + DAY_MS)),
      token('a3', 'Cursor', 'assistant', null, null),
    ]);

    expect(shown.assistants?.map((a) => a.name)).toEqual(['ChatGPT']);
  });

  // La sorte vient de la colonne `kind`, plus du préfixe du nom : un jeton manuel qui porte le préfixe reste un jeton.
  it('range par la sorte, pas par le nom : « Ordinateur : x » créé à la main reste un jeton', async () => {
    const shown = await integrations([
      token('t1', 'Ordinateur : x'),
      token('t2', 'Claude', 'manuel'),
    ]);

    expect(shown.computers).toEqual([]);
    expect(shown.assistants).toEqual([]);
    expect(shown.tokens?.map((t) => t.name)).toEqual(['Ordinateur : x', 'Claude']);
  });
});

// L'import de l'organigramme vit dans l'écran Équipe : le retour de Google ou de Microsoft y est remis tel quel.
describe('page de Réglages : retour de l’import de l’organigramme', () => {
  it('renvoie ?annuaire=… et ?error=… vers l’écran Équipe', async () => {
    await expect(
      SettingsPage({
        searchParams: Promise.resolve({ annuaire: 'google', error: 'access_denied' }),
      }),
    ).rejects.toThrow('redirect /team?annuaire=google&error=access_denied');
    expect(redirect).toHaveBeenCalledWith('/team?annuaire=google&error=access_denied');
  });
});

// T55 : le cinquième onglet. La page lit la connexion récente et la mémoire de l'auteur, et les donne à la section.
describe('page de Réglages : l’onglet Mémoire', () => {
  const memoire = async () => {
    const page = (await SettingsPage(PROPS)) as ReactElement;
    const [tabs] = findAll(page, SettingsTabs);
    const panels = tabs?.props.panels as Record<string, ReactNode>;
    return findAll(panels.memoire, MemorySection)[0]?.props;
  };

  it('donne à la section ses leçons, ses fils, ses notes, ses dépôts, le plafond de 300 et la connexion récente', async () => {
    vi.mocked(listMemoryThreads).mockResolvedValue([]);
    vi.mocked(listMemoryLessons).mockResolvedValue([]);
    vi.mocked(listMemoryNotes).mockResolvedValue([]);
    vi.mocked(listMemoryRepos).mockResolvedValue(['github.com/acme/app']);

    const props = await memoire();

    expect(props?.recent).toBe(true);
    expect(props?.max).toBe(300);
    expect(props?.data).toEqual({
      threads: [],
      lessons: [],
      notes: [],
      repos: ['github.com/acme/app'],
      notesOpen: true,
      proposals: [],
      dreamOn: true,
    });
  });

  // T61 : les suggestions du rêve, lues sous les droits de la personne, et l'interrupteur de "reveCoupeLe".
  it('donne à la section les suggestions de la personne et l’état du rêve', async () => {
    const proposals = [{ id: 'p1' }] as never;
    vi.mocked(listProposals).mockResolvedValueOnce(proposals);
    vi.mocked(dreamOffAt).mockResolvedValueOnce(new Date('2026-11-01T10:00:00Z'));

    expect((await memoire())?.data).toMatchObject({ proposals, dreamOn: false });
    expect(listProposals).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', tenantId: 't1' }),
    );
  });

  // T65 (C16) : l'interrupteur des notes montre le réglage `noter` du compte, lu sur la ligne du lecteur.
  it('le réglage noter daté donne notesOpen à false', async () => {
    vi.mocked(notesRefusedAt).mockResolvedValueOnce(new Date('2026-11-01T10:00:00Z'));

    expect((await memoire())?.data).toMatchObject({ notesOpen: false });
    expect(notesRefusedAt).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', tenantId: 't1' }),
    );
  });

  it('passe recent à false quand la connexion a plus d’une heure', async () => {
    vi.mocked(signedInRecently).mockResolvedValue(false);
    expect((await memoire())?.recent).toBe(false);
  });

  it('une lecture qui échoue donne data null, pas une page cassée', async () => {
    vi.mocked(listMemoryLessons).mockRejectedValueOnce(new Error('base absente'));
    expect((await memoire())?.data).toBeNull();
    vi.mocked(listMemoryNotes).mockRejectedValueOnce(new Error('base absente'));
    expect((await memoire())?.data).toBeNull();
    vi.mocked(listProposals).mockRejectedValueOnce(new Error('base absente'));
    expect((await memoire())?.data).toBeNull();
  });
});

// Le sixième onglet : la fiche de la personne connectée, lue sous ses droits, et d'elle seule.
describe('page de Réglages : l’onglet « Ma fiche »', () => {
  const fiche = async () => {
    const page = (await SettingsPage(PROPS)) as ReactElement;
    const [tabs] = findAll(page, SettingsTabs);
    const panels = tabs?.props.panels as Record<string, ReactNode>;
    return findAll(panels.fiche, FicheSection)[0]?.props;
  };

  it('donne à l’onglet la fiche de la personne connectée, avec son état', async () => {
    const screen = {
      etat: 'a-construire' as const,
      lines: [],
      sources: {},
    };
    vi.mocked(readFicheScreen).mockResolvedValueOnce(screen);

    expect((await fiche())?.data).toEqual(screen);
    expect(readFicheScreen).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'u1', tenantId: 't1' }),
    );
  });

  it('une lecture qui échoue donne data null, pas une page cassée', async () => {
    vi.mocked(readFicheScreen).mockRejectedValueOnce(new Error('base absente'));

    expect((await fiche())?.data).toBeNull();
  });
});

// L'onglet Partage (0109) : ce qui est ouvert et ce que chacun a lu, lus avec les membres et les groupes de la page.
describe('page de Réglages : l’onglet Partage', () => {
  const partage = async () => {
    const page = (await SettingsPage(PROPS)) as ReactElement;
    const [tabs] = findAll(page, SettingsTabs);
    const panels = tabs?.props.panels as Record<string, ReactNode>;
    return findAll(panels.partage, SharingSection)[0]?.props;
  };

  it('donne à l’onglet le partage, les membres et les groupes que la page lit une fois', async () => {
    const members = [
      { id: 'm1', userId: 'u1', role: 'member', former: false, self: true },
    ] as never;
    const groups = [{ id: 'g1', service: null, nom: 'Produit', membres: ['m1'] }];
    const data = { partages: [], lectures: {}, repos: ['github.com/acme/app'] };
    vi.mocked(listMembers).mockClear();
    vi.mocked(listMembers).mockResolvedValueOnce(members);
    vi.mocked(listGroups).mockResolvedValueOnce(groups);
    vi.mocked(readSharing).mockResolvedValueOnce(data);

    expect(await partage()).toEqual({ data, members, groups });
    expect(readSharing).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'u1', tenantId: 't1' }),
      members,
      groups,
    );
    expect(listMembers).toHaveBeenCalledTimes(1);
  });

  it('une lecture qui échoue donne data null et le journal, pas une page cassée', async () => {
    vi.mocked(readSharing).mockRejectedValueOnce(new Error('base absente'));

    expect((await partage())?.data).toBeNull();
    expect(logError).toHaveBeenCalledWith('settings.sharing', expect.any(Error));
  });
});
