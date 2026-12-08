import { describe, expect, it } from 'vitest';
import type { RendezVous } from './agenda';
import { BRIEF_KEY, briefKey, pendingOffers, whenLabel } from './brief';

const ID = '0b9c1f8e-4f3a-4c4e-9a59-3c2b1d0e8f7a';
const rdv = (debut: string, sourceId = ID): RendezVous => ({
  titre: 'Point',
  debut,
  fin: null,
  avec: null,
  sourceId,
  outil: 'outlook',
  lien: null,
});

describe('briefKey', () => {
  it('la source et le début, que BRIEF_KEY accepte', () => {
    expect(briefKey(rdv('2026-12-10T14:00'))).toBe(`${ID}|2026-12-10T14:00`);
    expect(BRIEF_KEY.test(briefKey(rdv('2026-12-10T14:00')))).toBe(true);
    expect(BRIEF_KEY.test(briefKey(rdv('2026-12-10')))).toBe(true);
  });

  it('refuse ce qui n’est pas une clé', () => {
    for (const bad of [
      '',
      `${ID}|`,
      `${ID}|2026-12-10T14:00' or 1=1`,
      'x|2026-12-10',
      `${ID}|2026-12-10T14:00|x`,
    ])
      expect(BRIEF_KEY.test(bad)).toBe(false);
  });
});

describe('pendingOffers', () => {
  const now = '2026-12-08T10:00';

  it('garde les rendez-vous à venir, dans l’ordre ; un jour entier commencé ne l’est plus', () => {
    const list = [
      rdv('2026-12-08T09:00'),
      rdv('2026-12-08'),
      rdv('2026-12-08T11:00'),
      rdv('2026-12-09'),
    ];
    expect(pendingOffers(list, new Set(), now).map((r) => r.debut)).toEqual([
      '2026-12-08T11:00',
      '2026-12-09',
    ]);
  });

  it('écarte ceux qui ont déjà une réponse', () => {
    const first = rdv('2026-12-09T10:00');
    const second = rdv('2026-12-10T10:00');
    expect(pendingOffers([first, second], new Set([briefKey(first)]), now)).toEqual([second]);
  });
});

describe('whenLabel', () => {
  it('le jour et l’heure, en français et en anglais', () => {
    expect(whenLabel('2026-12-10T14:05', 'fr')).toBe('jeudi 10 décembre, 14 h 05');
    expect(whenLabel('2026-12-10T09:00', 'en')).toBe('Thursday, December 10, 9:00');
  });

  it('un jour entier : le jour seul', () => {
    expect(whenLabel('2026-12-10', 'fr')).toBe('jeudi 10 décembre');
  });
});
