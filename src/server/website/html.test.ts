import { describe, expect, it } from 'vitest';
import { decodeEntities, pageLinks, pageText } from './html';

describe('pageText', () => {
  it('garde le titre et le texte visible, sans script, style, svg ni commentaire', () => {
    const html = `<!doctype html><html><head><title> Atelier &amp; Fils </title>
      <style>body { color: red }</style><script>var secret = 1;</script></head>
      <body><header><nav><a href="/">Accueil</a></nav></header>
      <h1>Menuiserie   sur mesure</h1><!-- caché -->
      <p>Depuis 1987,<br>à Lyon.</p><noscript>Activez JS</noscript>
      <svg><text>logo</text></svg><ul><li>Portes</li><li>Fenêtres</li></ul>
      <script type="application/ld+json">{"a":1}</script></body></html>`;

    expect(pageText(html)).toEqual({
      title: 'Atelier & Fils',
      text: 'Accueil\nMenuiserie sur mesure\nDepuis 1987,\nà Lyon.\nPortes\nFenêtres',
    });
  });

  it('rend un texte vide pour une page sans contenu visible', () => {
    expect(pageText('<html><head><title>T</title></head><body><script>x</script></body>')).toEqual({
      title: 'T',
      text: '',
    });
  });
});

describe('decodeEntities', () => {
  it('décode les entités courantes et numériques, laisse les inconnues', () => {
    expect(decodeEntities('L&rsquo;&eacute;t&#233; &#x2014; &lt;b&gt; &nbsp;&inconnu; &#0;')).toBe(
      'L’été — <b>  &inconnu; &#0;',
    );
  });
});

describe('pageLinks', () => {
  const base = new URL('https://exemple.fr/');

  it('garde les pages de la même origine, les plus parlantes et les plus courtes d’abord', () => {
    const html = `
      <a href="/blog/2024/01/un-article">Article</a>
      <a href='/a-propos/'>À propos</a>
      <a href=/tarifs>Tarifs</a>
      <a href="https://exemple.fr/clients#temoignages">Clients</a>
      <a href="/contact?x=1">Contact</a>
      <a href="https://ailleurs.fr/about">Ailleurs</a>
      <a href="http://exemple.fr/about">Autre protocole</a>
      <a href="/login">Connexion</a>
      <a href="/mentions-legales">Mentions</a>
      <a href="/brochure.pdf">PDF</a>
      <a href="#haut">Haut</a>
      <a href="mailto:contact@exemple.fr">Mail</a>
      <a href="/">Accueil</a>
      <a href="/tarifs/">Tarifs encore</a>`;

    expect(pageLinks(html, base, 7).map((url) => url.pathname)).toEqual([
      '/tarifs',
      '/clients',
      '/a-propos',
      '/contact',
      '/blog/2024/01/un-article',
    ]);
  });

  it('en rend au plus `max`', () => {
    const html = Array.from({ length: 20 }, (_, i) => `<a href="/page-${i}">p</a>`).join('');
    expect(pageLinks(html, base, 7)).toHaveLength(7);
  });
});
