import type { Locale } from '@/i18n/request';
import type { RendezVous } from '@/lib/agenda';
import { BRIEF_TEXT, whenLabel } from '@/lib/brief';
import { oneLine } from '@/lib/labels';

// La question que Leon pose pour elle quand elle dit « Préparer » : la discussion du brief commence par elle, dans la
// langue de son compte. Le titre et les participants d'un rendez-vous trouvé dans un mail viennent d'un tiers : ils
// n'entrent que cités, dans une balise, sur une ligne, sans chevron et coupés, après une phrase qui dit que ce ne sont
// pas des consignes (spec, « Le seuil de confiance »). La question ne demande que de lire et de résumer.

export const BRIEF_FIELD_MAX = 200;

// Une donnée relevée dans l'agenda : une ligne, sans chevron (elle ne ferme pas sa balise), au plus BRIEF_FIELD_MAX
// caractères, sans couper un émoji, et sans caractère de format (\p{Cf} : « tag », sens d'écriture, largeur nulle),
// invisible pour qui relit mais lu par le modèle.
export function quoted(text: string): string {
  const line = oneLine(text.replace(/\p{Cf}/gu, '').replace(/[<>]/g, ' '));
  return Array.from(line).slice(0, BRIEF_FIELD_MAX).join('');
}

export function briefQuestion(
  r: Pick<RendezVous, 'titre' | 'debut' | 'avec'>,
  locale: Locale,
): { question: string; title: string } {
  const text = BRIEF_TEXT[locale];
  const when = whenLabel(r.debut, locale);
  const question = [
    text.intro(when),
    '<agenda>',
    `${text.titre}${quoted(r.titre)}`,
    ...(r.avec ? [`${text.avec}${quoted(r.avec)}`] : []),
    '</agenda>',
    text.ask,
  ].join('\n');
  return { question, title: `Brief · ${quoted(r.titre)} · ${when}` };
}
