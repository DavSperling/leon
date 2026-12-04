import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import { assistantLogo, IntegrationsSettings, lastLine, type Token } from './integrations';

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
