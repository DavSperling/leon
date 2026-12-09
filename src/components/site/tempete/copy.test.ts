import { describe, expect, it } from 'vitest';
import { COPY } from './copy';

// L'exemple de Kalia, dans les deux langues : la même histoire, des surlignages qui existent dans leur source, et
// assez de feuilles pour remplir l'atlas de la tempête (8 × 8).
describe('la tempête, ses textes', () => {
  for (const [lang, { kalia }] of Object.entries(COPY)) {
    it(`${lang} : chaque passage surligné est un extrait exact de sa source`, () => {
      for (const sc of kalia.scenarios)
        for (const s of sc.sources) expect(s.quote, `${sc.id} ${s.n}`).toContain(s.hl);
    });

    it(`${lang} : chaque drapeau de la réponse renvoie à une source de la même scène`, () => {
      for (const sc of kalia.scenarios) {
        const ns = sc.sources.map((s) => s.n);
        for (const part of sc.answer) if (typeof part !== 'string') expect(ns).toContain(part.n);
      }
    });

    it(`${lang} : assez de documents pour l'atlas de la tempête`, () => {
      const sources = kalia.scenarios.flatMap((sc) => sc.sources).length;
      expect(sources + kalia.decoys.length + kalia.noise.length).toBeGreaterThanOrEqual(64);
    });
  }

  it('raconte la même histoire en anglais qu’en français', () => {
    const shape = (lang: 'fr' | 'en') =>
      COPY[lang].kalia.scenarios.map((sc) => ({
        id: sc.id,
        sources: sc.sources.map((s) => [s.n, s.tool]),
        flags: sc.answer.flatMap((p) => (typeof p === 'string' ? [] : [p.n])),
        send: sc.action.send,
      }));
    expect(shape('en')).toEqual(shape('fr'));
    expect(COPY.en.kalia.morning.items.map((i) => [i.n, i.tool])).toEqual(
      COPY.fr.kalia.morning.items.map((i) => [i.n, i.tool]),
    );
  });

  it('pose les espaces insécables du français', () => {
    const [first] = COPY.fr.kalia.scenarios;
    expect(first?.sources[1]?.hl).toBe('24 000 €');
    expect(COPY.fr.t.lead).toContain('messages :');
  });
});
