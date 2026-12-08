import type { RendezVous } from './agenda';

// L'agent « Brief avant rendez-vous » (docs/specs/2026-12-07-brief-rendez-vous.md) : ce que le serveur et l'écran
// partagent. Module pur.

// La clé d'un rendez-vous : sa source et son début, à l'heure de Paris. Un rendez-vous déplacé change de clé et se
// propose de nouveau (limite acceptée par la spec).
export const briefKey = (r: Pick<RendezVous, 'sourceId' | 'debut'>): string =>
  `${r.sourceId}|${r.debut}`;

// Une clé telle que le navigateur la renvoie : rien d'autre ne passe les actions.
export const BRIEF_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\|\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

// L'état du brief d'un rendez-vous préparé, pour le calendrier : prêt (sa discussion a une réponse), en cours (Leon y
// répond), pas abouti (ni l'un ni l'autre : « Réessayer »).
export type BriefEtat = 'pret' | 'en-cours' | 'pas-abouti';
export type BriefMark = { discussionId: string; etat: BriefEtat };

// Les rendez-vous à proposer : à venir (`now`, l'heure de Paris ; un jour entier commencé ne l'est plus) et sans
// réponse de sa part, dans l'ordre du calendrier.
export const pendingOffers = (
  rendezVous: RendezVous[],
  answered: ReadonlySet<string>,
  now: string,
): RendezVous[] => rendezVous.filter((r) => r.debut > now && !answered.has(briefKey(r)));

// « jeudi 10 décembre, 14 h 05 » ; « Thursday, December 10, 14:05 » ; un jour entier sans heure. À l'heure de Paris,
// déjà calculée par le serveur : rien ne dépend du fuseau du navigateur.
export function whenLabel(debut: string, locale: string): string {
  const day = new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'fr-FR', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${debut.slice(0, 10)}T12:00:00Z`));
  if (debut.length <= 10) return day;
  const hour = Number(debut.slice(11, 13));
  return `${day}, ${hour}${locale === 'en' ? ':' : ' h '}${debut.slice(14, 16)}`;
}
