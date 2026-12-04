import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import {
  assistantLogo,
  ExtensionPanel,
  IntegrationsSettings,
  lastLine,
  type Token,
} from './integrations';

// Les actions importent Better Auth : seul le dessin de l'onglet se teste ici.
vi.mock('@/app/(app)/settings/actions', () => ({
  revokeTokenAction: vi.fn(),
  createTokenAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const NOW = new Date('2026-12-03T10:00:00Z');
// Une extension branchée par « Se connecter » : la page lui a déjà donné le titre traduit du panneau de la tuile.
const CHROME: Token = {
  id: 'e1',
  name: 'Browser extension',
  hint: 'wxyz',
  createdAt: new Date('2026-11-01T10:00:00Z'),
  lastUsedAt: new Date('2026-12-03T08:00:00Z'),
  kind: 'extension',
  clientName: null,
  clientHost: null,
};
const ZEN: Token = { ...CHROME, id: 'e2', hint: 'k9q2', lastUsedAt: null };

const wrap = (child: ReturnType<typeof createElement>, locale: 'en' | 'fr' = 'en') =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === 'en' ? en : fr,
      // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
      children: child,
    }),
  );

const render = (extensions: Token[], locale: 'en' | 'fr' = 'en') =>
  wrap(
    createElement(IntegrationsSettings, {
      computers: [],
      assistants: [],
      extensions,
      tokens: [],
      command: null,
      instructions: null,
      address: 'https://leon.example/api/mcp',
      serverUrl: 'https://leon.example',
      extensionPrompt: 'prompt',
    }),
    locale,
  );

describe('lastLine', () => {
  it('dit l’indice d’un jeton ou d’une extension, l’hôte d’un assistant, rien pour un ordinateur', () => {
    expect(lastLine(CHROME, NOW, 'fr').who).toBe('leon_…wxyz');
    expect(lastLine({ ...CHROME, kind: 'manuel' }, NOW, 'fr').who).toBe('leon_…wxyz');
    expect(lastLine({ ...CHROME, kind: 'assistant', clientHost: 'claude.ai' }, NOW, 'fr').who).toBe(
      'claude.ai',
    );
    expect(lastLine({ ...CHROME, kind: 'ordinateur' }, NOW, 'fr').who).toBeNull();
  });

  it('dit « il y a » sous deux jours, la date au-delà, et accorde l’extension', () => {
    expect(lastLine(CHROME, NOW, 'fr').when?.key).toBe('usedAgoF');
    const old = {
      ...CHROME,
      kind: 'manuel' as const,
      lastUsedAt: new Date('2026-11-20T10:00:00Z'),
    };
    expect(lastLine(old, NOW, 'fr').when?.key).toBe('usedOn');
    expect(lastLine(ZEN, NOW, 'fr')).toMatchObject({ when: null, never: 'neverUsedF' });
    expect(lastLine({ ...ZEN, kind: 'ordinateur' }, NOW, 'fr').never).toBe('neverUsed');
  });
});

describe('assistantLogo', () => {
  it('reconnaît Cursor, Codex et Claude, et rien d’autre', () => {
    const base = { name: 'x', clientName: null, clientHost: null };
    expect(assistantLogo({ ...base, clientName: 'Cursor' })).toBe('/logos/cursor.svg');
    expect(assistantLogo({ ...base, name: 'Codex CLI' })).toBe('/logos/codex.png');
    expect(assistantLogo({ ...base, clientHost: 'claude.ai' })).toBe('/logos/claude-code.svg');
    expect(assistantLogo({ ...base, clientName: 'ChatGPT' })).toBeNull();
  });
});

describe('IntegrationsSettings', () => {
  it('montre une carte par extension, nommée avec l’indice de son jeton', () => {
    const html = render([CHROME, ZEN]);
    expect(html).toContain('aria-label="Disconnect · Browser extension leon_…wxyz"');
    expect(html).toContain('aria-label="Disconnect · Browser extension leon_…k9q2"');
    expect(html).not.toContain('Nothing connected');
  });

  it('sans rien de connecté, le dit, et garde les tuiles pour ajouter', () => {
    const html = render([], 'fr');
    expect(html).toContain('Rien de connecté');
    expect(html).toContain('id="assistants"');
    expect(html).toContain('id="jetons"');
    expect(html).toContain('id="extension"');
    // sans commande d'installation, pas de tuile ordinateur
    expect(html).not.toContain('id="ordinateurs"');
  });
});

const NNBSP = ' ';

// W15 : « Se connecter » dans les options de l'extension (la petite fenêtre n'a ni ce bouton ni le champ), le jeton
// collé à côté (P3). Le panneau est lu tel qu'il s'affiche, sans ses balises.
describe('le panneau de la tuile « Extension navigateur »', () => {
  const panel = (locale: 'en' | 'fr') =>
    wrap(
      createElement(ExtensionPanel, { prompt: 'la demande', onToken: () => {} }),
      locale,
    ).replace(/<[^>]+>/g, '');

  it('en anglais, dit de cliquer “Sign in” ou de coller un jeton personnel', () => {
    expect(panel('en')).toContain(
      'In the extension options, click “Sign in”, or paste a personal token.',
    );
  });

  it('en français, dit de cliquer « Se connecter » ou de coller un jeton personnel', () => {
    expect(panel('fr')).toContain(
      `Dans les options de l’extension, cliquez sur «${NNBSP}Se connecter${NNBSP}», ou collez un jeton personnel.`,
    );
  });

  it('montre la demande à coller dans Claude Code', () => {
    expect(panel('en')).toContain('la demande');
  });

  it('garde « un jeton personnel » en bouton, suivi du point', () => {
    const html = wrap(createElement(ExtensionPanel, { prompt: 'la demande', onToken: () => {} }));
    expect(html).toContain('a personal token</button>.');
  });
});

// La demande à coller dans Claude Code : l'agent construit et charge l'extension, la personne se connecte elle-même.
describe('la demande à coller dans Claude Code', () => {
  const point3 = (messages: typeof en | typeof fr) =>
    messages.settings.extensionPrompt.split('\n')[3];

  it('en anglais, laisse la personne cliquer “Sign in” ou coller un jeton', () => {
    expect(point3(en)).toBe(
      '3. Then open the extension options and let me click “Sign in” myself, or paste a personal token there.',
    );
  });

  it('en français, laisse la personne cliquer « Se connecter » ou coller un jeton', () => {
    expect(point3(fr)).toBe(
      "3. Ouvre ensuite les options de l'extension et laisse-moi cliquer moi-même sur « Se connecter », ou y coller un jeton personnel.",
    );
  });

  it.each([en, fr])('garde les deux premiers points et le paramètre du serveur', (messages) => {
    const lines = messages.settings.extensionPrompt.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('WXT_PUBLIC_LEON_URL={serverUrl} pnpm ext:build');
    expect(lines[2]).toContain('chrome://extensions');
  });
});
