import { describe, expect, it } from 'vitest';
import { daysBetween, shiftDates } from './shift-dates';

describe('daysBetween', () => {
  it('compte les jours entiers, en avant comme en arrière, par-delà un mois et une année', () => {
    expect(daysBetween('2026-12-04', '2026-12-04')).toBe(0);
    expect(daysBetween('2026-12-04', '2026-12-11')).toBe(7);
    expect(daysBetween('2026-12-04', '2027-01-03')).toBe(30);
    expect(daysBetween('2026-12-04', '2026-11-30')).toBe(-4);
  });

  it('refuse ce qui n’est pas un jour', () => {
    expect(() => daysBetween('2026-12-04', '2026-02-30')).toThrow('Not a day');
    expect(() => daysBetween('2026-12-04', '4/12/2026')).toThrow('Not a day');
  });
});

describe('shiftDates', () => {
  it('décale chaque date avec heure et fuseau, garde l’heure et l’écriture du fuseau', () => {
    const data = {
      created_at: '2026-12-03T17:20:00-05:00',
      items: [
        { date: '2026-11-30T10:00:00+01:00', end: '2026-12-31T23:30Z' },
        { at: '2026-10-02T16:40:00.000Z' },
      ],
    };
    expect(shiftDates(data, 3)).toEqual({
      created_at: '2026-12-06T17:20:00-05:00',
      items: [
        { date: '2026-12-03T10:00:00+01:00', end: '2027-01-03T23:30Z' },
        { at: '2026-10-05T16:40:00.000Z' },
      ],
    });
    expect(shiftDates('2026-03-01T09:00:00+01:00', -1)).toBe('2026-02-28T09:00:00+01:00');
  });

  it('garde l’heure de Paris par-delà un changement d’heure, pas celle des autres fuseaux', () => {
    expect(shiftDates('2026-12-04T15:00:00+01:00', 210)).toBe('2027-07-02T15:00:00+02:00');
    expect(shiftDates('2026-10-21T16:40:00+02:00', 30)).toBe('2026-11-20T16:40:00+01:00');
    expect(shiftDates('2026-12-03T17:20:00-05:00', 210)).toBe('2027-07-01T17:20:00-05:00');
  });

  it('ne touche ni aux textes, ni à un jour sans heure, ni à ce qui n’est pas une chaîne', () => {
    const data = {
      reference_day: '2026-12-04',
      body: 'Due by Dec 15, 2026, and 2026-12-15T10:00:00Z in a sentence.',
      count: 600,
      flag: null,
      visible_to: ['riemann.poincare@nouchka.com'],
    };
    expect(shiftDates(data, 5)).toEqual(data);
  });
});
