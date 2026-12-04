// Décaler les données de la démo au jour de l'enregistrement : chaque date ISO avec heure et fuseau avance (ou recule)
// d'un nombre de jours entiers, l'heure et l'écriture du fuseau gardées telles quelles. Une date écrite dans un texte
// n'est jamais touchée : seule une valeur qui est une date entière en est une.

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))$/;

function dayMs(day: string): number {
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (!DAY.test(day) || Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day)
    throw new Error(`Not a day (YYYY-MM-DD): ${day}`);
  return ms;
}

// Les jours entiers de `from` à `to`, deux jours « AAAA-MM-JJ ».
export const daysBetween = (from: string, to: string): number =>
  Math.round((dayMs(to) - dayMs(from)) / DAY_MS);

// Une copie de `value` où chaque date ISO avec heure et fuseau est décalée de `days` jours.
// Exactement N × 24 h, fuseau écrit gardé : une date en +02:00 menée en hiver s'affiche 1 h plus tôt à Paris (assumé).
export function shiftDates<T>(value: T, days: number): T {
  if (typeof value === 'string') {
    const match = TIMESTAMP.exec(value);
    if (!match?.[1]) return value;
    const day = new Date(dayMs(match[1]) + days * DAY_MS).toISOString().slice(0, 10);
    return `${day}${match[2]}` as T;
  }
  if (Array.isArray(value)) return value.map((one) => shiftDates(one, days)) as T;
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, shiftDates(one, days)]),
    ) as T;
  return value;
}
