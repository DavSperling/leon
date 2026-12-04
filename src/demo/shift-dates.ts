// Décaler les données de la démo au jour de l'enregistrement : chaque date ISO avec heure et fuseau avance (ou recule)
// d'un nombre de jours entiers, l'heure et l'écriture du fuseau gardées telles quelles. Une date écrite dans un texte
// n'est jamais touchée : seule une valeur qui est une date entière en est une.

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:\d{2})$/;
const PARIS_OFFSETS = new Set(['+01:00', '+02:00']);
const PARIS = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Paris',
  timeZoneName: 'longOffset',
});

// L'écart de Paris avec UTC ce jour-là à cette heure : « +01:00 » l'hiver, « +02:00 » l'été.
function parisOffset(day: string, time: string): string {
  const name = PARIS.formatToParts(new Date(`${day}T${time}+01:00`)).find(
    (part) => part.type === 'timeZoneName',
  )?.value;
  return name?.replace('GMT', '') || '+01:00';
}

function dayMs(day: string): number {
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (!DAY.test(day) || Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day)
    throw new Error(`Not a day (YYYY-MM-DD): ${day}`);
  return ms;
}

// Les jours entiers de `from` à `to`, deux jours « AAAA-MM-JJ ».
export const daysBetween = (from: string, to: string): number =>
  Math.round((dayMs(to) - dayMs(from)) / DAY_MS);

// Une copie de `value` où chaque date ISO avec heure et fuseau est décalée de `days` jours, à la même heure écrite.
// Une heure de Paris (+01:00 ou +02:00) prend l'écart de Paris du jour d'arrivée : une réunion de 15 h reste à 15 h
// à Paris de l'autre côté d'un changement d'heure. Les autres fuseaux (New York…) gardent leur écart écrit.
export function shiftDates<T>(value: T, days: number): T {
  if (typeof value === 'string') {
    const match = TIMESTAMP.exec(value);
    if (!match?.[1] || !match[2] || !match[3]) return value;
    const day = new Date(dayMs(match[1]) + days * DAY_MS).toISOString().slice(0, 10);
    const zone = PARIS_OFFSETS.has(match[3]) ? parisOffset(day, match[2]) : match[3];
    return `${day}T${match[2]}${zone}` as T;
  }
  if (Array.isArray(value)) return value.map((one) => shiftDates(one, days)) as T;
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, shiftDates(one, days)]),
    ) as T;
  return value;
}
