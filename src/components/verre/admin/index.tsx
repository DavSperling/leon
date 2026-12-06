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
// L'objectif de la semaine, fixé par David le 05/12/2026 : 10 pilotes d'ici le dimanche 13 décembre au soir.
// shortcut: objectif écrit dans le code, à mettre en base si l'équipe veut le changer depuis l'écran.
const PILOT_GOAL = { count: 10, until: new Date('2026-12-13T23:59:59+01:00') };
const goalDay = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Europe/Paris',
}).format(PILOT_GOAL.until);

/** Ce qui reste avant l'échéance, en jours entiers. */
export function goalLeft(count: number, now: Date): string {
  if (count >= PILOT_GOAL.count) return 'Objectif atteint';
  const days = Math.floor((PILOT_GOAL.until.getTime() - now.getTime()) / 86_400_000);
  if (days < 0) return 'Échéance passée';
  if (days === 0) return 'Dernier jour';
  return `Encore ${days} jour${days > 1 ? 's' : ''}`;
}

// Les couleurs de « Où va l'argent », dans l'ordre de la maquette.
const MODEL_COLORS = ['bg-f1', 'bg-f4', 'bg-f3', 'bg-f2'];

const euroComma = (v: number, digits = 2) => v.toFixed(digits).replace('.', ',');
const int = new Intl.NumberFormat('fr-FR');
const usd = (v: number, digits = 2) =>
  `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)} $`;
const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });

function duration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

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

type Day = AdminStats['parJour'][number];

/**
 * Une série sur 30 jours, en barres, au dessin du graphique « Questions par jour » de la maquette : la dernière barre
 * pleine, les autres pâles, celle qu'on survole à l'encre, et sa valeur en haut à droite.
 */
function DailyBars({
  title,
  days,
  pick,
  format,
  idle,
  bar,
  i,
  tall,
}: {
  title: string;
  days: Day[];
  pick: (day: Day) => number;
  format: (value: number) => string;
  idle: string;
  /** La couleur de la dernière barre, puis celle des autres. */
  bar: [string, string];
  i: number;
  tall?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const values = days.map(pick);
  const max = Math.max(...values, 0);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <motion.div {...rise(i)} className="rounded-2xl border border-line bg-sheet p-5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-[15px] font-semibold">{title}</div>
        <AnimatePresence mode="wait">
          <motion.div
            key={hover ?? -1}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            aria-live="polite"
            className="truncate text-[13px] text-muted tabular-nums"
          >
            {hover === null
              ? idle
              : `Il y a ${values.length - 1 - hover} j · ${format(values[hover] ?? 0)}`}
          </motion.div>
        </AnimatePresence>
      </div>
      <div
        role="img"
        aria-label={`${title} : ${format(total)} sur 30 jours, au plus ${format(max)} en un jour`}
        className={cn(
          'flex items-end',
          tall ? 'mt-5 h-[150px] gap-[5px]' : 'mt-4 h-[72px] gap-[3px]',
        )}
        onMouseLeave={() => setHover(null)}
      >
        {values.map((v, k) => (
          <motion.div
            key={days[k]?.jour ?? k}
            onMouseEnter={() => setHover(k)}
            initial={{ height: 0 }}
            animate={{ height: `${max > 0 ? (v / max) * 100 : 0}%` }}
            transition={{ delay: 0.3 + k * 0.015, duration: 0.6, ease: EASE }}
            className={cn(
              'flex-1 rounded-t-[4px] transition-colors',
              hover === k ? 'bg-ink' : k === values.length - 1 ? bar[0] : bar[1],
            )}
          />
        ))}
      </div>
    </motion.div>
  );
}

type Approve = (formData: FormData) => Promise<void>;

export function AdminDashboard({
  stats,
  pilots,
  requests,
  approve,
  now,
}: {
  stats: AdminStats;
  /** Les noms des espaces pilotes, du plus ancien au plus récent (server/admin/stats.ts). */
  pilots: string[];
  requests: AccessRequest[];
  approve: Approve;
  now: Date;
}) {
  const { utilisateurs, actifs, organisations, connexions, questions, couts } = stats;
  const costMax = Math.max(...couts.parEtape.map((c) => c.cout), 0);
  const modelTotal = couts.parModele.reduce((a, m) => a + m.cout, 0);
  const toolMax = stats.connecteurs[0]?.total ?? 0;
  const asked = questions.mois + questions.recherches30;
  const time = timeFigure(connexions.tempsMedian);
  const seen = (iso: string | null) => (iso ? formatRelative(new Date(iso), now, 'fr') : 'jamais');

  return (
    <>
      <PageTitle title="Administration" sub="Réservé à l'équipe Leon" />

      <motion.section
        {...rise(0)}
        aria-label="Objectif pilotes"
        className="mt-8 rounded-2xl border border-line bg-sheet p-5"
      >
        <div className="flex items-end justify-between gap-6">
          <div>
            <h2 className="text-[15px] font-semibold">
              Objectif : {PILOT_GOAL.count} pilotes d'ici {goalDay}
            </h2>
            <div className="mt-2 text-[30px] font-semibold tracking-[-0.02em]">
              <NumberTicker value={pilots.length} className="tracking-[-0.02em] text-fg" />
              <span className="ml-1.5 text-[17px] font-medium tracking-normal text-muted">
                sur {PILOT_GOAL.count}
              </span>
            </div>
          </div>
          <div className="pb-1.5 text-[13px] text-muted">{goalLeft(pilots.length, now)}</div>
        </div>
        {/* un segment par pilote */}
        <div
          role="img"
          aria-label={`${pilots.length} pilotes sur ${PILOT_GOAL.count}`}
          className="mt-4 grid grid-cols-10 gap-1.5"
        >
          {Array.from({ length: PILOT_GOAL.count }, (_, k) => (
            <motion.div
              // biome-ignore lint/suspicious/noArrayIndexKey: dix cases fixes, jamais réordonnées
              key={k}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ delay: 0.3 + k * 0.05, duration: 0.5, ease: EASE }}
              style={{ originX: 0 }}
              className={cn('h-2 rounded-full', k < pilots.length ? 'bg-f2' : 'bg-selected')}
            />
          ))}
        </div>
        {pilots.length > 0 && (
          <p className="mt-3 text-[13px] leading-[1.45] text-muted">{pilots.join(' · ')}</p>
        )}
      </motion.section>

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
          {
            label: 'Utilisateurs',
            value: utilisateurs.total,
            dec: 0,
            detail: `+${int.format(utilisateurs.nouveaux7)} en 7 jours · +${int.format(utilisateurs.nouveaux30)} en 30`,
          },
          {
            label: 'Actifs (7 j)',
            value: actifs.semaine,
            dec: 0,
            detail: `${int.format(actifs.jour)} aujourd’hui · ${int.format(actifs.mois)} sur 30 jours`,
          },
          {
            label: 'Organisations',
            value: organisations.total,
            dec: 0,
            detail: `${int.format(organisations.actives30)} actives sur 30 jours · ${int.format(organisations.membresMoyen)} membres en moyenne`,
          },
          {
            label: 'Connexions',
            value: connexions.total,
            dec: 0,
            detail: `${int.format(connexions.semaine)} en 7 jours · ${int.format(connexions.mois)} en 30`,
          },
          {
            label: 'Questions (30 j)',
            value: questions.mois,
            dec: 0,
            detail: `en discussion · + ${int.format(questions.recherches30)} réponses de la recherche · ${int.format(questions.total)} au total`,
          },
          {
            label: 'Dépensé en API (30 j)',
            value: couts.mois,
            dec: 2,
            unit: ' $',
            detail: `${usd(couts.semaine)} en 7 jours · ${usd(couts.total)} au total`,
          },
          {
            label: 'Coût par question',
            value: asked > 0 ? couts.mois / asked : 0,
            dec: 3,
            unit: ' $',
            detail: `sur 30 jours · ${int.format(utilisateurs.deuxFacteurs)} comptes avec la 2FA`,
          },
          {
            label: 'Temps par connexion',
            value: time.value,
            dec: time.dec,
            unit: time.unit,
            detail: `médiane · moyenne ${duration(connexions.tempsMoyen)} · ${duration(connexions.tempsTotal30)} sur 30 jours`,
          },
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
            <div className="mt-1 text-[12px] leading-[1.45] text-muted">{k.detail}</div>
          </motion.div>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_400px] gap-3 max-lg:grid-cols-1">
        <DailyBars
          title="Questions par jour"
          days={stats.parJour}
          pick={(d) => d.questions}
          format={(v) => `${int.format(v)} questions`}
          idle="30 derniers jours"
          bar={['bg-f3', 'bg-f3/45']}
          i={4}
          tall
        />
        <motion.div {...rise(5)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="text-[15px] font-semibold">Coût des API par étape</div>
          <div className="mt-4 space-y-3">
            {couts.parEtape.map((c, i) => (
              <div key={c.nom}>
                <div className="flex justify-between text-[13px]">
                  <span className="text-muted">{STEPS[c.nom] ?? c.nom}</span>
                  <span className="font-medium">
                    {euroComma(c.cout)} ${' '}
                    <span className="font-normal text-muted">· {int.format(c.appels)} appels</span>
                  </span>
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

      {/* les trois autres séries par jour du relevé, au même dessin, en plus petit */}
      <div className="mt-3 grid grid-cols-3 gap-3 max-lg:grid-cols-1">
        <DailyBars
          title="Inscriptions par jour"
          days={stats.parJour}
          pick={(d) => d.inscriptions}
          format={(v) => `${int.format(v)} inscription${v > 1 ? 's' : ''}`}
          idle={`${int.format(stats.parJour.reduce((a, d) => a + d.inscriptions, 0))} sur 30 j`}
          bar={['bg-f1', 'bg-f1/45']}
          i={6}
        />
        <DailyBars
          title="Connexions par jour"
          days={stats.parJour}
          pick={(d) => d.connexions}
          format={(v) => `${int.format(v)} connexion${v > 1 ? 's' : ''}`}
          idle={`${int.format(stats.parJour.reduce((a, d) => a + d.connexions, 0))} sur 30 j`}
          bar={['bg-f2', 'bg-f2/45']}
          i={7}
        />
        <DailyBars
          title="Coût des API par jour"
          days={stats.parJour}
          pick={(d) => d.cout}
          format={(v) => usd(v)}
          idle={`${usd(stats.parJour.reduce((a, d) => a + d.cout, 0))} sur 30 j`}
          bar={['bg-f4', 'bg-f4/45']}
          i={8}
        />
      </div>

      <motion.section
        {...rise(9)}
        aria-label="Organisations"
        className="mt-3 overflow-hidden rounded-2xl border border-line bg-sheet"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_80px_110px_90px_100px_150px] gap-4 border-b border-line bg-selected/50 px-5 py-2.5 text-[12px] font-medium text-muted">
          <span>Organisation</span>
          <span>Membres</span>
          <span>Questions (30 j)</span>
          <span>Questions</span>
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
              className="grid grid-cols-[minmax(0,1fr)_80px_110px_90px_100px_150px] items-center gap-4 border-b border-line px-5 py-3 text-[14px] last:border-b-0"
            >
              <span className="truncate font-medium">{o.nom}</span>
              <span className="text-muted tabular-nums">{o.membres}</span>
              <span className="text-muted tabular-nums">{o.questions30}</span>
              <span className="text-muted tabular-nums">{o.questions}</span>
              <span className="text-muted tabular-nums">{o.connecteurs}</span>
              <span className="text-right text-muted">{seen(o.derniereActivite)}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.section>

      <div className="mt-3 grid grid-cols-3 gap-3 max-lg:grid-cols-1">
        <motion.section {...rise(10)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="text-[15px] font-semibold">Où va l'argent</div>
          <p className="mt-1 text-[12px] leading-[1.45] text-muted">
            Sur 30 jours : {int.format(couts.appels30)} appels au modèle,{' '}
            {compact.format(couts.tokensEntree30)} tokens lus,{' '}
            {compact.format(couts.tokensSortie30)} écrits.
            {couts.nonChiffres30 > 0 &&
              ` ${int.format(couts.nonChiffres30)} appels à un modèle sans tarif connu ne sont pas chiffrés.`}
          </p>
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
                    <span className="text-muted">
                      {usd(m.cout)} · {int.format(m.appels)} appels
                    </span>
                    <span className="w-10 text-right font-medium">
                      {Math.round((m.cout / modelTotal) * 100)} %
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-4 text-[13px] text-muted">Aucun appel sur 30 jours.</p>
          )}
        </motion.section>
        <motion.section {...rise(11)} className="rounded-2xl border border-line bg-sheet p-5">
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
                <span className="w-12 text-right text-muted">{c.organisations} org.</span>
              </div>
            ))}
            {stats.connecteurs.length === 0 && (
              <p className="text-[13px] text-muted">Aucun connecteur branché.</p>
            )}
          </div>
        </motion.section>
        <motion.section {...rise(12)} className="rounded-2xl border border-line bg-sheet p-5">
          <div className="text-[15px] font-semibold">Derniers inscrits</div>
          <div className="mt-3">
            {stats.derniersInscrits.map((u) => (
              <div key={`${u.email}`} className="flex items-center gap-3 py-2">
                <Avatar name={u.nom} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium">{u.nom}</div>
                  <div className="truncate text-[12px] text-muted">
                    {[u.organisation, u.email].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div className="shrink-0 text-right text-[12px] leading-[1.4] text-muted">
                  {seen(u.creeLe)}
                  <br />
                  {u.derniereActivite ? `actif ${seen(u.derniereActivite)}` : 'jamais actif'}
                </div>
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
