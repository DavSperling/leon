'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { NumberTicker } from '@/components/verre/motion';
import { EASE, PageTitle, rise, Spinner } from '@/components/verre/reglages/bits';
import { formatRelative } from '@/lib/format';
import { cn } from '@/lib/verre';
import type { AdminStats } from '@/server/admin/stats';
import type { AccessRequest } from '@/server/auth/access';
import { Avatar, initialsOf } from '../ui/avatar';
import { ToolLogo } from '../ui/chips';

// Tableau des admins de Leon, dessin de la maquette du 02/12 : en français seulement, il ne sert qu'à l'équipe.

const STEPS: Record<string, string> = {
  reponse: 'Réponses de la recherche',
  discussion: 'Discussions',
  point: 'Points du matin',
  resume: 'Résumés de session',
  fil: 'États des fils',
  agenda: 'Rendez-vous de la semaine',
  fiche: 'Fiches des personnes',
  brouillon: 'Brouillons de réponse',
  tri: 'Tri des mails',
};
// Les couleurs de « Où va l'argent », dans l'ordre de la maquette.
const MODEL_COLORS = ['bg-f1', 'bg-f4', 'bg-f3', 'bg-f2'];

const euroComma = (v: number, digits = 2) => v.toFixed(digits).replace('.', ',');

/** Le temps par connexion, dans l'unité qui le lit le mieux : secondes, minutes ou heures. */
export function timeFigure(seconds: number): { value: number; dec: number; unit: string } {
  if (seconds < 60) return { value: seconds, dec: 1, unit: ' s' };
  if (seconds < 3600) return { value: seconds / 60, dec: 0, unit: ' min' };
  return { value: seconds / 3600, dec: 1, unit: ' h' };
}

function AcceptButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex h-9 items-center gap-2 rounded-xl bg-ink px-3.5 text-[13px] font-medium text-on-ink disabled:opacity-40"
    >
      {pending && <Spinner className="size-3.5" />}
      Accepter
    </button>
  );
}

type Approve = (formData: FormData) => Promise<void>;

export function AdminDashboard({
  stats,
  requests,
  approve,
  now,
}: {
  stats: AdminStats;
  requests: AccessRequest[];
  approve: Approve;
  now: Date;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const { utilisateurs, actifs, organisations, connexions, questions, couts } = stats;
  const days = stats.parJour.map((d) => d.questions);
  const max = Math.max(...days, 0);
  const costMax = Math.max(...couts.parEtape.map((c) => c.cout), 0);
  const modelTotal = couts.parModele.reduce((a, m) => a + m.cout, 0);
  const toolMax = stats.connecteurs[0]?.total ?? 0;
  const asked = questions.mois + questions.recherches30;
  const time = timeFigure(connexions.tempsMedian);
  const seen = (iso: string | null) => (iso ? formatRelative(new Date(iso), now, 'fr') : 'jamais');

  return (
    <>
      <PageTitle title="Administration" sub="Réservé à l'équipe Leon" />

      <AnimatePresence>
        {requests.length > 0 && (
          <motion.section
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-8"
          >
            <div className="mb-3 flex items-center gap-2.5">
              <span aria-hidden="true" className="relative flex size-2">
                <span className="absolute inset-0 animate-ping rounded-full bg-f4 opacity-70" />
                <span className="relative size-2 rounded-full bg-f4" />
              </span>
              <h2 className="text-[17px] font-semibold">En attente d'accord</h2>
            </div>
            <ul className="grid grid-cols-2 gap-3 max-lg:grid-cols-1">
              <AnimatePresence mode="popLayout">
                {requests.map((p) => (
                  <motion.li
                    key={p.id}
                    layout
                    exit={{ opacity: 0, scale: 0.95, x: 40 }}
                    className="flex items-center gap-4 rounded-2xl border border-line bg-sheet p-4"
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink text-[14px] font-semibold text-on-ink"
                    >
                      {initialsOf(p.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-semibold">{p.name}</div>
                      <div className="truncate text-[13px] text-muted">
                        {p.email} · {formatRelative(p.requestedAt, now, 'fr')}
                      </div>
                    </div>
                    <form action={approve}>
                      <input type="hidden" name="userId" value={p.id} />
                      <AcceptButton />
                    </form>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </motion.section>
        )}
      </AnimatePresence>

      <div className="mt-8 grid grid-cols-4 gap-3 max-lg:grid-cols-2">
        {[
          { label: 'Utilisateurs', value: utilisateurs.total, dec: 0 },
          { label: 'Actifs (7 j)', value: actifs.semaine, dec: 0 },
          { label: 'Organisations', value: organisations.total, dec: 0 },
          { label: 'Connexions', value: connexions.total, dec: 0 },
          { label: 'Questions (30 j)', value: questions.mois, dec: 0 },
          { label: 'Dépensé en API (30 j)', value: couts.mois, dec: 2, unit: ' $' },
          {
            label: 'Coût par question',
            value: asked > 0 ? couts.mois / asked : 0,
            dec: 3,
            unit: ' $',
          },
          { label: 'Temps par connexion', value: time.value, dec: time.dec, unit: time.unit },
        ].map((k, i) => (
          <motion.div
            key={k.label}
            {...rise(i)}
            className="rounded-2xl border border-line bg-sheet p-5"
          >
            <div className="text-[13px] text-muted">{k.label}</div>
            <div className="mt-2 text-[30px] font-semibold tracking-[-0.02em]">
              <NumberTicker
                value={k.value}
                decimalPlaces={k.dec}
                className="tracking-[-0.02em] text-fg"
              />
              {k.unit}
            </div>
          </motion.div>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_400px] gap-3 max-lg:grid-cols-1">
        <motion.div {...rise(4)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="flex items-baseline justify-between">
            <div className="text-[15px] font-semibold">Questions par jour</div>
            <AnimatePresence mode="wait">
              <motion.div
                key={hover ?? -1}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                aria-live="polite"
                className="text-[13px] text-muted tabular-nums"
              >
                {hover === null
                  ? '30 derniers jours'
                  : `Il y a ${days.length - 1 - hover} j · ${days[hover]} questions`}
              </motion.div>
            </AnimatePresence>
          </div>
          <div
            role="img"
            aria-label={`Questions par jour : ${questions.mois} sur 30 jours, au plus ${max} en un jour`}
            className="mt-5 flex h-[150px] items-end gap-[5px]"
            onMouseLeave={() => setHover(null)}
          >
            {days.map((v, i) => (
              <motion.div
                key={stats.parJour[i]?.jour ?? i}
                onMouseEnter={() => setHover(i)}
                initial={{ height: 0 }}
                animate={{ height: `${max > 0 ? (v / max) * 100 : 0}%` }}
                transition={{ delay: 0.3 + i * 0.015, duration: 0.6, ease: EASE }}
                className={cn(
                  'flex-1 rounded-t-[4px] transition-colors',
                  hover === i ? 'bg-ink' : i === days.length - 1 ? 'bg-f3' : 'bg-f3/45',
                )}
              />
            ))}
          </div>
        </motion.div>
        <motion.div {...rise(5)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="text-[15px] font-semibold">Coût des API par étape</div>
          <div className="mt-4 space-y-3">
            {couts.parEtape.map((c, i) => (
              <div key={c.nom}>
                <div className="flex justify-between text-[13px]">
                  <span className="text-muted">{STEPS[c.nom] ?? c.nom}</span>
                  <span className="font-medium">{euroComma(c.cout)} $</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-selected">
                  <motion.div
                    className="h-full rounded-full bg-f4"
                    initial={{ width: 0 }}
                    animate={{ width: `${costMax > 0 ? (c.cout / costMax) * 100 : 0}%` }}
                    transition={{ delay: 0.4 + i * 0.06, duration: 0.7, ease: EASE }}
                  />
                </div>
              </div>
            ))}
            {couts.parEtape.length === 0 && (
              <p className="text-[13px] text-muted">Aucun appel sur 30 jours.</p>
            )}
          </div>
        </motion.div>
      </div>

      <motion.section
        {...rise(6)}
        aria-label="Organisations"
        className="mt-3 overflow-hidden rounded-2xl border border-line bg-sheet"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_120px_120px_160px] gap-4 border-b border-line bg-selected/50 px-5 py-2.5 text-[12px] font-medium text-muted">
          <span>Organisation</span>
          <span>Membres</span>
          <span>Connecteurs</span>
          <span className="text-right">Dernière activité</span>
        </div>
        <AnimatePresence initial={false}>
          {stats.listeOrganisations.map((o) => (
            <motion.div
              key={`${o.nom}-${o.creeLe}`}
              layout
              initial={{ opacity: 0, backgroundColor: 'rgba(68,217,138,.18)' }}
              animate={{ opacity: 1, backgroundColor: 'rgba(68,217,138,0)' }}
              transition={{ duration: 1.6 }}
              className="grid grid-cols-[minmax(0,1fr)_120px_120px_160px] items-center gap-4 border-b border-line px-5 py-3 text-[14px] last:border-b-0"
            >
              <span className="truncate font-medium">{o.nom}</span>
              <span className="text-muted tabular-nums">{o.membres}</span>
              <span className="text-muted tabular-nums">{o.connecteurs}</span>
              <span className="text-right text-muted">{seen(o.derniereActivite)}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.section>

      <div className="mt-3 grid grid-cols-3 gap-3 max-lg:grid-cols-1">
        <motion.section {...rise(7)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="text-[15px] font-semibold">Où va l'argent</div>
          {modelTotal > 0 ? (
            <>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full">
                {couts.parModele.map((m, i) => (
                  <motion.div
                    key={m.nom}
                    className={MODEL_COLORS[i % MODEL_COLORS.length]}
                    initial={{ width: 0 }}
                    animate={{ width: `${(m.cout / modelTotal) * 100}%` }}
                    transition={{ delay: 0.5 + i * 0.08, duration: 0.7, ease: EASE }}
                  />
                ))}
              </div>
              <div className="mt-4 space-y-2">
                {couts.parModele.map((m, i) => (
                  <div key={m.nom} className="flex items-center gap-2.5 text-[13px]">
                    <span
                      className={cn('size-2 rounded-full', MODEL_COLORS[i % MODEL_COLORS.length])}
                    />
                    <span className="flex-1 truncate text-muted">{m.nom}</span>
                    <span className="font-medium">{Math.round((m.cout / modelTotal) * 100)} %</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-4 text-[13px] text-muted">Aucun appel sur 30 jours.</p>
          )}
        </motion.section>
        <motion.section {...rise(8)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="text-[15px] font-semibold">Connecteurs branchés</div>
          <div className="mt-4 space-y-2.5">
            {stats.connecteurs.map((c, i) => (
              <div key={c.nom} className="flex items-center gap-2.5 text-[13px]">
                <ToolLogo kind={c.nom} size={16} />
                <span className="sr-only">{c.nom}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-selected">
                  <motion.div
                    className="h-full rounded-full bg-f3"
                    initial={{ width: 0 }}
                    animate={{ width: `${toolMax > 0 ? (c.total / toolMax) * 100 : 0}%` }}
                    transition={{ delay: 0.5 + i * 0.06, duration: 0.7, ease: EASE }}
                  />
                </div>
                <span className="w-5 text-right font-medium">{c.total}</span>
              </div>
            ))}
            {stats.connecteurs.length === 0 && (
              <p className="text-[13px] text-muted">Aucun connecteur branché.</p>
            )}
          </div>
        </motion.section>
        <motion.section {...rise(9)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="text-[15px] font-semibold">Derniers inscrits</div>
          <div className="mt-3">
            {stats.derniersInscrits.map((u) => (
              <div key={`${u.email}`} className="flex items-center gap-3 py-2">
                <Avatar name={u.nom} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium">{u.nom}</div>
                  <div className="truncate text-[12px] text-muted">{u.organisation ?? u.email}</div>
                </div>
                <span className="shrink-0 text-[12px] text-muted">{seen(u.creeLe)}</span>
              </div>
            ))}
            {stats.derniersInscrits.length === 0 && (
              <p className="text-[13px] text-muted">Personne pour l'instant.</p>
            )}
          </div>
        </motion.section>
      </div>
    </>
  );
}
