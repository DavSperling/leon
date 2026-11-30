import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import { ExtensionSetup } from './extension';

const NNBSP = '\u202f';

// Les étapes à la main du panneau de la tuile « Extension navigateur », rendues sans balises.
const steps = (locale: 'en' | 'fr') =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === 'en' ? en : fr,
      // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
      children: createElement(ExtensionSetup, {
        prompt: 'prompt',
        serverUrl: 'https://leon.example',
        onToken: () => {},
      }),
    }),
  ).replace(/<[^>]+>/g, '');

// W15 : « Se connecter » dans l'extension, le jeton collé à côté (P3 : rien ne disparaît).
describe('le panneau de la tuile « Extension navigateur »', () => {
  it('en anglais, dit de cliquer “Sign in” ou de coller un jeton personnel', () => {
    const text = steps('en');
    expect(text).toContain('In the extension, click “Sign in”, or paste a personal token.');
    expect(text).not.toContain('extension options');
  });

  it('en français, dit de cliquer « Se connecter » ou de coller un jeton personnel', () => {
    const text = steps('fr');
    expect(text).toContain(
      `Dans l’extension, cliquez sur «${NNBSP}Se connecter${NNBSP}», ou collez un jeton personnel.`,
    );
    expect(text).not.toContain('Dans les options de l’extension');
  });

  it('garde les étapes 1 et 2 et l’adresse du serveur', () => {
    const text = steps('en');
    expect(text).toContain('Build the extension with pnpm ext:build.');
    expect(text).toContain('In Chrome, open chrome://extensions');
    expect(text).toContain('WXT_PUBLIC_LEON_URL');
    expect(text).toContain('https://leon.example');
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
