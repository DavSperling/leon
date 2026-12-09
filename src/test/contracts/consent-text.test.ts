import { describe, expect, it } from 'vitest';
import { readText } from './files';

// L'écran de consentement de l'extension dit à l'utilisateur ce que fait Leon de ses conversations. Le tri
// (extraction de faits, file « sujets sensibles ») est supprimé pour de bon : le texte ne doit plus le promettre.
// La réponse en tête (T10) et la discussion (T11) envoient des passages captés au fournisseur du modèle d'IA pour
// répondre : l'écran le dit, pour les questions de l'utilisateur et, sur le site, celles de ses managers (0057).
// Le texte est lié à CONSENT_VERSION (extension/lib/consent-version.test.ts) : le changer redemande l'accord de
// ceux qui avaient accepté l'ancien.
const OPTIONS_PAGE = 'extension/entrypoints/options/index.html';

function consentSection(): string {
  const html = readText(OPTIONS_PAGE);
  const start = html.indexOf('id="consent"');
  const end = html.indexOf('</section>', start);
  return html.slice(start, end);
}

describe("écran de consentement de l'extension", () => {
  it('existe et dit ce qui est envoyé, ce qui ne l’est jamais et qui voit la conversation', () => {
    const text = consentSection();
    // La destination est nommée (décision O4), en français et dans les data-en.
    expect(text).toContain("l'extension envoie à Leon (leonmemory.com)");
    expect(text).toContain('the extension sends to Leon (leonmemory.com)');
    expect(text).not.toMatch(/votre serveur|your (leon )?server/i);
    expect(text).toContain('Les pièces jointes ne sont jamais envoyées');
    expect(text).toContain('Attachments are never sent');
    expect(text).toContain(
      'peut être lue par vous, par ceux à qui vous ouvrez vos conversations et, sur le site de Leon, par vos managers en remontant',
    );
    expect(text).toContain(
      'can be read by you, by the people you open your conversations to and, on the Leon website, by the managers above you',
    );
    expect(text).not.toContain('vous seul');
    expect(text).not.toContain('Only you can see');
  });

  it('dit que des passages peuvent partir au fournisseur du modèle d’IA, pour répondre aux questions', () => {
    const text = consentSection().replace(/\s+/g, ' ').toLowerCase();
    expect(text).toContain("fournisseur du modèle d'ia");
    expect(text).toContain('pour répondre');
    expect(text).toContain('vos questions');
  });

  it.each(['extraire', 'extraction', 'faits', 'sujets sensibles', 'analyser'])(
    'ne promet plus « %s » : le tri est supprimé',
    (word) => {
      expect(consentSection()).not.toContain(word);
    },
  );
});
