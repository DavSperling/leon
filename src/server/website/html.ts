// Le texte d'une page de site et ses liens, sans analyseur HTML (aucun n'est une dépendance du projet) : quelques
// expressions suffisent pour ce que Leon en garde, le titre et le texte visible.

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  agrave: 'à',
  ccedil: 'ç',
  copy: '©',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED[name.toLowerCase()] ?? match;
  });
}

// Ce qu'un visiteur ne lit pas : supprimé avec son contenu.
const HIDDEN = /<(script|style|noscript|svg|template|iframe|head|title)\b[\s\S]*?<\/\1\s*>/gi;
// Ces balises finissent une ligne.
const BLOCK =
  /<\/?(p|div|section|article|header|footer|main|nav|aside|li|ul|ol|h[1-6]|br|tr|td|th|table|blockquote|pre|dt|dd)\b[^>]*>/gi;

export function pageText(html: string): { title: string; text: string } {
  const title = decodeEntities(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const text = decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(HIDDEN, '')
      .replace(BLOCK, '\n')
      // Un espace, pas rien : les liens d'un menu ne se collent pas (« AccueilÀ propos »).
      .replace(/<[^>]*>/g, ' '),
  )
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return { title, text };
}

// Les pages qui disent ce que fait l'entreprise passent d'abord ; ni connexion, ni pages légales, ni fichiers.
const PREFERRED =
  /about|company|product|pricing|price|customer|client|service|solution|team|offre|offer|tarif|propos|entreprise|equipe|produit|qui-sommes/i;
const SKIPPED =
  /login|log-in|signin|sign-in|signup|sign-up|register|account|cart|checkout|logout|admin|legal|privacy|terms|cookie|cgu|cgv|mentions|confidentialite|rgpd|gdpr/i;
const FILE = /\.(?!html?$)[a-z0-9]{1,5}$/i;

// Au plus `max` adresses de la même origine que `base`, sans ancre ni paramètres, les plus courtes et les plus
// parlantes d'abord. La page elle-même n'y est pas.
export function pageLinks(html: string, base: URL, max: number): URL[] {
  const seen = new Set([base.pathname.replace(/\/$/, '') || '/']);
  const found: URL[] = [];
  for (const [, , double, single, bare] of html.matchAll(
    /<a\b[^>]*?\shref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
  )) {
    let url: URL;
    try {
      url = new URL(decodeEntities(double ?? single ?? bare ?? ''), base);
    } catch {
      continue;
    }
    if (url.origin !== base.origin) continue;
    const path = url.pathname.replace(/\/$/, '') || '/';
    if (seen.has(path) || SKIPPED.test(path) || FILE.test(path)) continue;
    seen.add(path);
    found.push(new URL(path, base.origin));
  }
  const rank = (url: URL) =>
    (PREFERRED.test(url.pathname) ? 0 : 1000) +
    url.pathname.split('/').filter(Boolean).length * 100 +
    url.pathname.length;
  return found.sort((a, b) => rank(a) - rank(b)).slice(0, max);
}
