import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SOURCE_KINDS } from '@/capture/turn';
import fr from '../../../../messages/fr.json';
import { SourceChip } from './chips';

const render = (kind: string, label = 'Outil') =>
  renderToStaticMarkup(createElement(SourceChip, { kind, label }));

describe('SourceChip', () => {
  it('dessine une icône (ou le logo de l’outil) et le libellé pour chaque outil que le code connaît', () => {
    for (const kind of SOURCE_KINDS) {
      const html = render(kind, 'Mon outil');

      expect(html, kind).toMatch(/<svg|<img/);
      expect(html, kind).toContain('Mon outil');
    }
  });

  // `sources.kind` n'a plus de contrainte en base : une ligne d'un autre outil, ou d'une autre version du code,
  // arrive jusqu'ici. Une icône absente ferait tomber toute la page qui l'affiche.
  it('prend l’icône de repli pour un outil que le code ne connaît pas', () => {
    for (const kind of [
      'nouvel_outil',
      'ancien_outil',
      '',
      'constructor',
      'toString',
      '__proto__',
    ]) {
      const html = render(kind, 'Un outil');

      expect(html, JSON.stringify(kind)).toContain('<svg');
      expect(html, JSON.stringify(kind)).toContain('Un outil');
    }
  });

  // `tabular-nums` donne à chaque signe la largeur d'un chiffre : dans la police de l'interface, il écarte la ponctuation
  // d'une date (« 2 déc . 2026 , 22 : 03 »). La puce écrit sa date en chiffres proportionnels.
  it('écrit sa date, avec ou sans l’heure, sans chiffres tabulaires', () => {
    for (const time of [false, true]) {
      const html = renderToStaticMarkup(
        createElement(NextIntlClientProvider, {
          locale: 'fr',
          messages: fr,
          // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
          children: createElement(SourceChip, {
            kind: 'gmail',
            label: 'Gmail',
            date: new Date('2026-12-02T21:03:00Z'),
            time,
          }),
        }),
      );
      const tag = /<time [^>]*>/.exec(html)?.[0];

      expect(tag, `time=${time}`).toBeDefined();
      expect(tag, `time=${time}`).not.toContain('tabular-nums');
    }
  });
});
