import { useTranslations } from 'next-intl';
import type { CSSProperties } from 'react';
import { DotPattern } from '@/components/verre/motion';
import { cn } from '@/lib/verre/cn';
import { nb } from '@/lib/verre/nb';
import type { AgentId } from '@/server/portrait/agents';

// La feuille qu'un agent laisse : ce qu'il produit, en petit (le brouillon, la relance, le compte rendu, le brief, le
// point du matin), posée sur un bureau à points, comme dans la maquette du 02/12. Un exemple fictif, dans les mots de
// l'écran (messages, agents.list.<id>.sheet). Décorative : cachée aux lecteurs d'écran.

// Ce que porte chaque feuille en plus de sa première ligne : une seconde ligne, et le pied (« Envoyer », ou une étiquette).
const SECOND = new Set<AgentId>(['suite-reunion', 'brief-rendez-vous', 'point-du-jour']);
const FOOT = new Set<AgentId>(['suite-reunion', 'brouillon-reponse', 'relance']);

// Le trait de surligneur de la maquette : le bas de la ligne seulement.
const HL =
  'bg-[linear-gradient(transparent_55%,var(--mark-bg)_55%,var(--mark-bg)_92%,transparent_92%)] px-[0.1em]';

// Les mots balisés <hl> passent sous le surligneur. Les espaces du français tiennent (nb), et une heure ne se coupe pas
// en fin de ligne (« 10 h », « 9 h 00 »).
const marked = (text: string) =>
  nb(text)
    .replace(/(\d) h(?: (\d))?/g, (_, d: string, m?: string) => (m ? `${d} h ${m}` : `${d} h`))
    .split(/<hl>(.*?)<\/hl>/)
    .map((part, i) =>
      i % 2 ? (
        <span key={part} className={HL}>
          {part}
        </span>
      ) : (
        part
      ),
    );

/** La feuille d'un agent : `card` en haut de sa carte (penchée de `tilt` degrés, elle se lève quand on pointe la
 *  carte), sinon dans son panneau (droite, sans pied, dite « exemple fictif »). */
export function AgentPreview({
  agent,
  card,
  tilt = 0,
}: {
  agent: AgentId;
  card?: boolean;
  tilt?: number;
}) {
  const t = useTranslations('agents');
  const lines = SECOND.has(agent) ? (['a', 'b'] as const) : (['a'] as const);
  return (
    <div
      aria-hidden="true"
      className={cn('relative overflow-hidden bg-selected', card ? 'h-[150px]' : 'rounded-2xl p-5')}
    >
      <DotPattern width={18} height={18} className="text-line-strong/60" />
      <div
        className={cn(
          'rounded-xl border border-line bg-sheet shadow-[0_10px_24px_-14px_rgba(15,15,13,0.3)]',
          card
            ? 'absolute inset-x-6 top-6 p-3.5 transition-transform duration-500 group-hover:-translate-y-1.5'
            : 'relative p-4',
        )}
        style={card ? ({ rotate: `${tilt}deg` } as CSSProperties) : undefined}
      >
        <div className="text-[11px] font-medium text-icon">
          {marked(t.raw(`list.${agent}.sheet.meta`))}
          {!card && ` · ${t('exampleTag')}`}
        </div>
        {lines.map((line) => (
          <p key={line} className={cn(card ? 'text-[13px]' : 'text-[14px]', 'mt-1.5 leading-snug')}>
            {marked(t.raw(`list.${agent}.sheet.${line}` as `list.suite-reunion.sheet.a`))}
          </p>
        ))}
        {card && FOOT.has(agent) && (
          <span className="mt-2.5 inline-block rounded-full bg-ink px-2.5 py-1 text-[11px] font-medium text-on-ink">
            {t(`list.${agent}.sheet.foot` as `list.suite-reunion.sheet.foot`)}
          </span>
        )}
      </div>
    </div>
  );
}
