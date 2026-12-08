'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { BriefPanel } from '@/components/verre/brief/brief-panel';
import { DoneMark } from '@/components/verre/ui/marks';
import { type RendezVous, shownDays } from '@/lib/agenda';
import { type BriefEtat, type BriefMark, briefKey } from '@/lib/brief';
import { cn } from '@/lib/verre/cn';
import { SPRING } from './look';

// Le widget « Cette semaine » de l'Accueil (la maquette) : les cinq jours ouvrés en pastilles (le jour choisi prend l'encre, un point
// par rendez-vous dessous), puis les rendez-vous du jour choisi, l'heure à gauche. Un rendez-vous préparé porte la
// marque de son brief et l'ouvre dans la grande fenêtre ; un autre qui a un lien s'ouvre dans son outil. Tout est à
// l'heure de Paris, calculé par le serveur (src/lib/agenda.ts) : rien ne dépend du fuseau du navigateur.

// Les points sous un jour : trois au plus.
const DOTS_MAX = 3;

const dayFormat = (locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'fr-FR', { timeZone: 'UTC', ...options });
const asDate = (day: string) => new Date(`${day}T12:00:00Z`);
const hourOf = (time: string | null) => (time && time.length > 10 ? time.slice(11, 16) : null);
// « 9 h 00 » en français (la maquette), « 9:00 » en anglais
const showHour = (hour: string, locale: string) =>
  `${Number(hour.slice(0, 2))}${locale === 'en' ? ':' : ' h '}${hour.slice(3)}`;

/** La marque d'un brief, à droite de son rendez-vous : prêt (le trait vert), en préparation (l'ambre), pas abouti. */
function BriefLabel({ etat }: { etat: BriefEtat }) {
  const t = useTranslations('brief');
  const text = t(`mark.${etat}`);
  return (
    <span className="ml-auto shrink-0 pt-0.5 pl-2 text-[12px] font-medium whitespace-nowrap text-fg">
      {etat === 'pret' ? (
        <DoneMark>{text}</DoneMark>
      ) : etat === 'en-cours' ? (
        <span className="mark is-working">{text}</span>
      ) : (
        <span className="text-muted">{text}</span>
      )}
    </span>
  );
}

export function WeekCalendar({
  days,
  rendezVous,
  now,
  briefs = {},
}: {
  days: string[];
  rendezVous: RendezVous[];
  /** L'heure de Paris : « 2026-11-17T14:05 ». */
  now: string;
  /** L'état du brief de chaque rendez-vous préparé, par sa clé (agenda/briefs.ts). */
  briefs?: Record<string, BriefMark>;
}) {
  const t = useTranslations('welcome.agenda');
  const [brief, setBrief] = useState<{ rendezVous: RendezVous; discussionId: string } | null>(null);
  const [briefOpen, setBriefOpen] = useState(false);
  const locale = useLocale();
  const today = now.slice(0, 10);
  const five = shownDays(days, today);
  const [day, setDay] = useState(five.includes(today) ? today : (five[0] ?? today));
  const byDay = new Map(
    five.map((one) => [one, rendezVous.filter((r) => r.debut.startsWith(one))]),
  );
  const isPast = (r: RendezVous) => (r.fin ?? r.debut) < (hourOf(r.debut) ? now : today);
  const short = dayFormat(locale, { weekday: 'short' });
  const long = dayFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const items = byDay.get(day) ?? [];

  return (
    <div>
      <ol className="grid grid-cols-5 gap-1.5">
        {five.map((one) => {
          const count = byDay.get(one)?.length ?? 0;
          const on = one === day;
          return (
            <li key={one}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={t('dayLabel', { day: long.format(asDate(one)), count })}
                onClick={() => setDay(one)}
                className={cn(
                  'relative flex w-full flex-col items-center gap-0.5 rounded-xl py-2 transition-colors',
                  on ? 'text-on-ink' : 'text-muted hover:bg-desk',
                )}
              >
                {on && (
                  <motion.span
                    layoutId="accueil-jour"
                    className="absolute inset-0 rounded-xl bg-ink"
                    transition={SPRING}
                  />
                )}
                <span className="relative text-[11px] font-medium opacity-80 first-letter:uppercase">
                  {one === today ? t('todayShort') : short.format(asDate(one)).replace('.', '')}
                </span>
                <span className="relative text-[16px] font-semibold tabular-nums">
                  {Number(one.slice(8))}
                </span>
                <span aria-hidden="true" className="relative mt-0.5 flex h-1 gap-0.5">
                  {Array.from({ length: Math.min(count, DOTS_MAX) }).map((_, i) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: des points identiques, comptés
                      key={i}
                      className={cn('size-1 rounded-full', on ? 'bg-f4' : 'bg-line-strong')}
                    />
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <AnimatePresence mode="wait">
        <motion.div
          key={day}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="mt-3"
        >
          {items.length === 0 ? (
            <p className="py-2.5 text-ui text-muted">
              {rendezVous.length === 0 ? t('emptyWeek') : t('nothing')}
            </p>
          ) : (
            <ul aria-label={long.format(asDate(day))} className="divide-y divide-line">
              {items.map((r) => {
                const hour = hourOf(r.debut);
                const body = (
                  <>
                    <span className="w-14 shrink-0 pt-0.5 text-label font-medium text-muted">
                      {hour ? showHour(hour, locale) : t('allDay')}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-ui font-medium text-fg">{r.titre}</span>
                      {r.avec && (
                        <span className="block truncate text-[12px] text-muted">
                          {t('with', { names: r.avec })}
                        </span>
                      )}
                    </span>
                  </>
                );
                const mark = briefs[briefKey(r)];
                return (
                  <li
                    key={`${r.sourceId}-${r.debut}-${r.titre}`}
                    className={cn(isPast(r) && 'opacity-60')}
                  >
                    {mark ? (
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => {
                          setBrief({ rendezVous: r, discussionId: mark.discussionId });
                          setBriefOpen(true);
                        }}
                        className="-mx-2 flex w-[calc(100%+1rem)] gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-desk"
                      >
                        {body}
                        <BriefLabel etat={mark.etat} />
                      </button>
                    ) : r.lien ? (
                      <a
                        href={r.lien}
                        target="_blank"
                        rel="noreferrer"
                        className="-mx-2 flex gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-desk"
                      >
                        {body}
                        <span className="sr-only">{t('newTab')}</span>
                      </a>
                    ) : (
                      <div className="flex gap-3 py-2.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </motion.div>
      </AnimatePresence>
      {brief && (
        <BriefPanel
          open={briefOpen}
          onOpenChange={setBriefOpen}
          rendezVous={brief.rendezVous}
          discussionId={brief.discussionId}
        />
      )}
    </div>
  );
}
