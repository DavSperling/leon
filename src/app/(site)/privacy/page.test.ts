import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import en from '../../../../messages/en.json';
import Page from './page';

// Ce que le Chrome Web Store et addons.mozilla.org exigent de la page sur l'extension (lot 6 du plan
// docs/plans/2026-11-19-extension-store.md) : une retouche de la page ne doit pas le faire disparaître en silence.
const html = renderToStaticMarkup(
  createElement(NextIntlClientProvider, {
    locale: 'en',
    messages: en,
    // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
    children: createElement(Page),
  }),
);
const start = html.indexOf('<section id="browser-extension"');
const section = html.slice(start, html.indexOf('</section>', start));
const text = section
  .replace(/<[^>]*>/g, ' ')
  .replaceAll('&#x27;', "'")
  .replace(/\s+/g, ' ');

describe('la page Privacy, rubrique de l’extension', () => {
  it('existe, et le paragraphe des outils de capture y renvoie', () => {
    expect(start).toBeGreaterThan(-1);
    expect(html).toContain('href="#browser-extension"');
  });

  it('nomme les deux sites lus', () => {
    expect(text).toContain('claude.ai');
    expect(text).toContain('chatgpt.com');
  });

  it('dit que le script de la page ne lit rien avant l’accord et la connexion, ni en pause, ni site coupé', () => {
    expect(text).toContain(
      'It reads none of your conversations until you have accepted its consent screen',
    );
    expect(text).toContain('none while capture is paused or turned off for that site');
    expect(text).toContain('the page’s calls pass through it unread');
    expect(text).toContain(
      'The claude.ai or chatgpt.com page could turn this reading on by itself, even then: the script would only read that page’s own calls, in your tab, and nothing would be kept or sent, because the extension checks these conditions again first.',
    );
    expect(text).toContain(
      'Once Leon refuses its token, the extension learns it the next time it reaches Leon, normally within a minute. From then on it reads nothing until it is connected again',
    );
  });

  it('porte la déclaration Limited Use du Chrome Web Store, avec son lien', () => {
    expect(text).toContain(
      'will adhere to the Chrome Web Store User Data Policy , including the Limited Use requirements.',
    );
    expect(section).toContain(
      'href="https://developer.chrome.com/docs/webstore/program-policies/limited-use"',
    );
  });

  it('dit les trois sortes de données de Firefox, dans ses mots (manifest.ts, data_collection_permissions)', () => {
    for (const category of [
      '“personal communications”',
      '“website content”',
      '“authentication information”',
    ]) {
      expect(text).toContain(category);
    }
  });
});
