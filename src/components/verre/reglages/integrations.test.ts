import { Puzzle } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import { IntegrationsSettings } from './integrations';
import { captionOf, GLYPHS, type Token, TokenFacts } from './tokens';

// Les actions importent Better Auth : seul le dessin de la section se teste ici.
vi.mock('@/app/(app)/settings/actions', () => ({
  revokeTokenAction: vi.fn(),
  createTokenAction: vi.fn(),
}));

// Une extension branchée par « Se connecter » : la page lui a déjà donné le titre traduit du panneau de la tuile,
// `extensionTitle` (W11).
const CHROME: Token = {
  id: 'e1',
  name: 'Browser extension',
  hint: 'wxyz',
  createdAt: new Date('2026-11-01T10:00:00Z'),
  lastUsedAt: new Date('2026-11-02T10:00:00Z'),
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

const render = (extensions: Token[]) =>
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
  );

// W11 : la carte « Extension navigateur » parmi les choses connectées.
describe('IntegrationsSettings, avec une extension branchée', () => {
  it('montre une carte par extension, comptée parmi les connectés, légendée par l’indice de son jeton', () => {
    const html = render([CHROME, ZEN]);

    expect(html).toContain('>Connected<');
    // deux cartes, chacune un bouton dont le nom accessible porte l’indice : deux navigateurs se distinguent aussi à l’oreille
    expect(html).toMatch(/<button[^>]*aria-label="Manage Browser extension leon_…wxyz"/);
    expect(html).toMatch(/<button[^>]*aria-label="Manage Browser extension leon_…k9q2"/);
    expect(html).toContain('>leon_…wxyz<');
    expect(html).toContain('>leon_…k9q2<');
    expect(html).not.toContain('Nothing connected yet');
  });

  it('sans extension, aucune carte : seule la tuile pour en installer une', () => {
    const html = render([]);

    expect(html).not.toContain('Manage Browser extension');
    expect(html).toContain('aria-label="Install the browser extension"');
  });

  it('prend l’icône de la tuile, légende par l’indice, et dit la connexion et la dernière utilisation', () => {
    expect(GLYPHS.extension).toBe(Puzzle);
    expect(captionOf(CHROME, 'Computer')).toBe('leon_…wxyz');

    const facts = wrap(createElement(TokenFacts, { token: CHROME }));
    expect(facts).toContain('>Connected<');
    expect(facts).toContain('>Last used<');
    // une extension est féminine ; un ordinateur garde « Connecté le » et « Jamais utilisé »
    const french = wrap(createElement(TokenFacts, { token: ZEN }), 'fr');
    expect(french).toContain('>Connectée le<');
    expect(french).toContain('>Jamais utilisée<');
    const computer = wrap(
      createElement(TokenFacts, { token: { ...ZEN, kind: 'ordinateur' } }),
      'fr',
    );
    expect(computer).toContain('>Connecté le<');
    expect(computer).toContain('>Jamais utilisé<');
  });
});

// Les mots de la carte, décidés pour W11 ; la déconnexion suit la forme de l'ordinateur et de l'assistant.
describe('les textes de la carte de l’extension', () => {
  it('nomme la carte et dit ce qu’elle envoie, dans les deux langues', () => {
    // le nom de la carte est le titre du panneau de la tuile ; le mot de la tuile reste court, pour ne pas y être coupé
    expect(en.settings.extensionTitle).toBe('Browser extension');
    expect(fr.settings.extensionTitle).toBe('Extension navigateur');
    expect(fr.settings.kindExtension).toBe('Extension');
    expect(en.settings.extensionsDescription).toBe(
      'Sends the conversations captured on claude.ai and ChatGPT to Leon.',
    );
    expect(fr.settings.extensionsDescription).toBe(
      'Envoie à Leon les conversations captées sur claude.ai et ChatGPT.',
    );
  });

  it('se déconnecte avec ses propres mots, qui disent comment la reconnecter', () => {
    expect(en.settings.extensionRevoked).toBe('Extension disconnected.');
    expect(fr.settings.extensionRevoked).toBe('Extension déconnectée.');
    expect(en.settings.extensionRevokeDescription).toMatch(
      /click “Sign in” in the Leon extension options/,
    );
    expect(fr.settings.extensionRevokeDescription).toMatch(
      /cliquez sur « Se connecter » dans les options de l’extension Leon/,
    );
    expect(en.settings.disconnect).toBe('Disconnect');
    expect(fr.settings.disconnect).toBe('Déconnecter');
  });
});
