'use client';

import { motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { answerAgentAction } from '@/app/(app)/settings/actions';
import { Notice, SidePanel, Switch, toast } from '@/components/verre';
import { EASE, rise, Spinner } from '@/components/verre/connexions/bits';
import { TextEffect, TextShimmer } from '@/components/verre/motion';
import { cn } from '@/lib/verre/cn';
import type { AgentId, Missing } from '@/server/portrait/agents';
import type { AgentState } from '@/server/portrait/propositions';
import type { AgentsScreen, FicheEtat } from '@/server/portrait/screen';
import { AgentPreview } from './sheet';

// L'écran Agents (/agents), dessin de la maquette du 02/12 : le titre, un bandeau quand la fiche manque ou se
// construit, puis une carte par agent sur trois colonnes. En haut de chaque carte, la feuille qu'il produit (un exemple
// fictif) ; dessous, son nom, son interrupteur (ou « Bientôt »), ce qu'il fait et, en pied, son déclencheur, ce qui lui
// manque ou « Le recevoir dès sa sortie ». La dernière carte, en pointillé : « Vos propres agents ». Un clic sur la
// carte ouvre son panneau : l'exemple en grand, ce qu'il fait, où le retrouver, qui voit son travail, ce qu'il lui faut,
// et l'interrupteur. `?agent=<id>` ouvre ce panneau. Rien ne se calcule ici : l'état vient de la page
// (portrait/screen.ts, readAgentsScreen).

// Ce qu'il faut à chaque agent, dans l'ordre : un outil (une boîte, un enregistreur), puis sa fiche, sauf au brief qui
// ne la lit pas (needsFiche, portrait/agents.ts).
const NEEDS: Record<AgentId, readonly ('boite' | 'reunions' | 'fiche')[]> = {
  'suite-reunion': ['reunions', 'fiche'],
  'brouillon-reponse': ['boite', 'fiche'],
  'brief-rendez-vous': ['boite'],
  relance: ['boite', 'fiche'],
  'point-du-jour': ['boite', 'fiche'],
};

// Où brancher ce qui manque : Connexions, ou l'onglet « Ma fiche » des réglages.
const FIX: Partial<Record<Missing, string>> = {
  boite: '/connections',
  reunions: '/connections',
  fiche: '/settings#fiche',
};

// L'interrupteur de la maquette, un cran plus grand que celui du kit.
const BIG_SWITCH = 'h-6 w-11 [&>span]:size-5 [&[data-state=checked]>span]:translate-x-[22px]';

export type AgentsProps = {
  /** null : la page n'a pas pu lire (une erreur, pas un écran vide). */
  data: AgentsScreen | null;
  /** `?agent=<id>` : l'agent dont le panneau s'ouvre. */
  openAgent?: AgentId | null;
};

export function Agents({ data, openAgent = null }: AgentsProps) {
  const t = useTranslations('agents');
  const router = useRouter();
  const [shown, setShown] = useState<AgentId | null>(null);
  const [open, setOpen] = useState(false);
  // Ses réponses de la séance, le temps que la page relise les siennes ; l'agent dont la réponse part.
  const [answers, setAnswers] = useState<Partial<Record<AgentId, boolean>>>({});
  const [saving, setSaving] = useState<AgentId | null>(null);
  const show = (agent: AgentId) => {
    setShown(agent);
    setOpen(true);
  };

  useEffect(() => {
    if (!openAgent) return;
    setShown(openAgent);
    setOpen(true);
    window.history.replaceState(null, '', '/agents');
  }, [openAgent]);

  if (!data)
    return (
      <>
        <PageTitle title={t('title')} />
        <Notice tone="error" live="alert" className="mt-6">
          {t('loadFailed')}
        </Notice>
      </>
    );

  const ouiOf = (state: AgentState) => answers[state.agent] ?? state.oui === true;
  const save = async (state: AgentState, next: boolean) => {
    const { agent, enService } = state;
    const name = t(`list.${agent}.name`);
    setAnswers((all) => ({ ...all, [agent]: next }));
    setSaving(agent);
    const result = await answerAgentAction({ agent, oui: next }).catch(() => ({
      error: 'echec' as const,
    }));
    setSaving(null);
    if ('ok' in result) {
      const said = enService ? (next ? 'on' : 'off') : next ? 'wanted' : 'unwanted';
      toast.success(t(`saved.${said}`, { name }));
      return;
    }
    setAnswers(({ [agent]: _, ...rest }) => rest);
    // Un agent qui ne lui est plus proposé (un outil débranché depuis) : la page relit son état.
    if (result.error === 'introuvable') {
      toast.error(t('gone'));
      router.refresh();
    } else toast.error(t('failed'));
  };

  // En service d'abord, puis les autres, chacun dans l'ordre du catalogue : une carte ne change pas de place quand on
  // l'allume.
  const agents = [
    ...data.agents.filter((one) => one.enService),
    ...data.agents.filter((one) => !one.enService),
  ];
  const current = data.agents.find((one) => one.agent === shown) ?? null;
  // Le bandeau du haut dit déjà ce qui manque à tous : les cartes ne le répètent pas.
  const banner = data.etat !== 'faite' && data.etat !== 'a-completer';
  const props = { ouiOf, save, saving, onOpen: show };

  return (
    <>
      <PageTitle title={t('title')} sub={t('sub')} />
      <Setup etat={data.etat} />
      <ul className="mt-9 grid grid-cols-3 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
        {agents.map((one, i) => (
          <AgentCard key={one.agent} state={one} order={i} banner={banner} {...props} />
        ))}
        <motion.li
          {...rise(agents.length)}
          className="flex min-h-[220px] flex-col items-center justify-center rounded-[20px] border border-dashed border-line-strong p-6 text-center"
        >
          <span
            aria-hidden="true"
            className="flex size-11 items-center justify-center rounded-2xl border border-line bg-sheet text-[20px] text-muted"
          >
            +
          </span>
          <h3 className="mt-4 text-[16px] font-semibold">{t('own')}</h3>
          <p className="mt-1.5 text-[14px] text-muted">{t('ownCaption')}</p>
        </motion.li>
      </ul>
      <AgentPanel state={current} open={open} onOpenChange={setOpen} {...props} />
    </>
  );
}

/** Le titre de la page, qui arrive mot à mot, et sa phrase. */
function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <TextEffect
        as="h1"
        per="word"
        preset="fade-in-blur"
        speedReveal={1.6}
        className="text-[34px] leading-none font-semibold tracking-[-0.03em]"
      >
        {title}
      </TextEffect>
      {sub && (
        <motion.p
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.45, ease: EASE }}
          className="mt-3 text-[15px] text-muted"
        >
          {sub}
        </motion.p>
      )}
    </div>
  );
}

// Ce qui manque à toute la page : sa boîte, ou sa fiche, dont partent tous les agents. Rien quand sa fiche existe.
// Pendant la construction, la page se relit d'elle-même : le bandeau s'en va quand la fiche est faite.
function Setup({ etat }: { etat: FicheEtat }) {
  const t = useTranslations('agents');
  const router = useRouter();
  const building = etat === 'en-cours';
  useEffect(() => {
    if (!building) return;
    const id = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(id);
  }, [building, router]);
  if (etat === 'faite' || etat === 'a-completer') return null;
  const mailbox = etat === 'sans-boite';
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      role="status"
      className="mt-6 flex items-center gap-3 rounded-2xl bg-selected px-4 py-3"
    >
      {building ? (
        <>
          <Spinner className="size-3.5" />
          <TextShimmer as="span" className="flex-1 text-[14px] font-medium">
            {t('notice.building')}
          </TextShimmer>
          <Link
            href="/settings#fiche"
            className="text-[13px] font-medium text-muted underline decoration-line-strong underline-offset-4 hover:text-fg"
          >
            {t('notice.seeFiche')}
          </Link>
        </>
      ) : (
        <>
          <p className="flex-1 text-[14px] font-medium">
            {t(mailbox ? 'notice.noMailbox' : 'notice.noFiche')}
          </p>
          <Link
            href={mailbox ? '/connections' : '/settings#fiche'}
            className="flex h-8 shrink-0 items-center rounded-full border border-ink px-3.5 text-[13px] font-medium transition-colors hover:bg-ink hover:text-on-ink"
          >
            {t(mailbox ? 'fix.boite' : 'fix.fiche')}
          </Link>
        </>
      )}
    </motion.div>
  );
}

type Answering = {
  ouiOf: (state: AgentState) => boolean;
  save: (state: AgentState, next: boolean) => void;
  saving: AgentId | null;
  onOpen: (agent: AgentId) => void;
};

/** Ce qui manque à un agent, en un bouton qui y mène (Connexions, ou sa fiche) ; `usage` n'a pas de bouton. */
function Fix({ missing, big }: { missing: Missing; big?: boolean }) {
  const t = useTranslations('agents');
  const href = FIX[missing];
  if (!href) return <p className="text-[13px] text-muted">{t(`missing.${missing}`)}</p>;
  return (
    <Link
      href={href}
      className={cn(
        'flex w-full items-center justify-center gap-2 font-medium transition-colors',
        big
          ? 'h-10 rounded-xl bg-ink text-[14px] text-on-ink hover:bg-accent-hover'
          : 'h-9 rounded-full border border-ink text-[13px] hover:bg-ink hover:text-on-ink',
      )}
    >
      {t(`fix.${missing as 'boite'}`)}
      {!big && <span aria-hidden="true">→</span>}
    </Link>
  );
}

// Une carte d'agent. Son nom est le bouton qui ouvre le panneau ; sa surface couvre aussi la feuille du haut.
function AgentCard({
  state,
  order,
  banner,
  ouiOf,
  save,
  saving,
  onOpen,
}: { state: AgentState; order: number; banner: boolean } & Answering) {
  const t = useTranslations('agents');
  const { agent, enService, missing } = state;
  const name = t(`list.${agent}.name`);
  const oui = ouiOf(state);
  return (
    <motion.li
      {...rise(order)}
      data-agent={agent}
      className="group relative flex flex-col overflow-hidden rounded-[20px] border border-line bg-sheet transition-shadow hover:shadow-[0_18px_40px_-24px_rgba(15,15,13,0.35)]"
    >
      <AgentPreview agent={agent} card tilt={order % 2 ? 1 : -1} />
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-[17px] font-semibold tracking-[-0.01em]">
            <button
              type="button"
              onClick={() => onOpen(agent)}
              className="text-left decoration-line-strong underline-offset-4 before:absolute before:inset-x-0 before:top-0 before:h-[150px] hover:underline"
            >
              {name}
            </button>
          </h2>
          {enService && !missing && (
            <Switch
              checked={oui}
              disabled={saving === agent}
              onCheckedChange={(next) => save(state, next)}
              aria-label={t('switchOn', { name })}
              className={BIG_SWITCH}
            />
          )}
          {!enService && (
            <span className="rounded-full bg-selected px-2.5 py-1 text-[12px] font-medium text-muted">
              {t('soon')}
            </span>
          )}
        </div>
        <p className="mt-2 text-[14px] leading-[1.5] text-muted">{t(`list.${agent}.card`)}</p>
        <div className="mt-auto pt-4">
          {missing && !(banner && missing === 'fiche') ? (
            <Fix missing={missing} />
          ) : !enService && !missing ? (
            <button
              type="button"
              aria-pressed={oui}
              disabled={saving === agent}
              onClick={() => save(state, !oui)}
              className="h-9 w-full rounded-full border border-line text-[13px] font-medium transition-colors hover:border-line-strong disabled:opacity-60"
            >
              {oui ? t('asked') : t('switchSoon')}
            </button>
          ) : (
            <span className="text-[13px] text-muted">{t(`list.${agent}.when`)}</span>
          )}
        </div>
      </div>
    </motion.li>
  );
}

// Le panneau d'un agent : la feuille de côté de la maquette, large de 500 px, sans pied.
export function AgentPanel({
  state,
  open,
  onOpenChange,
  ...answering
}: {
  state: AgentState | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
} & Answering) {
  const t = useTranslations('agents');
  if (!state) return null;
  const { agent, enService, missing } = state;
  const oui = answering.ouiOf(state);
  const status = missing ? 'missing' : enService ? (oui ? 'on' : 'off') : 'soon';
  const name = t(`list.${agent}.name`);
  // Chacun coché, ou marqué de ce qui manque ; la fiche manque aussi quand elle ne montre pas assez de mails.
  const needs = NEEDS[agent].map((key) => ({
    key,
    ok:
      key === 'fiche'
        ? missing !== 'fiche' && missing !== 'usage'
        : !missing || missing === 'fiche' || missing === 'usage',
  }));
  return (
    <SidePanel
      open={open}
      onOpenChange={onOpenChange}
      title={name}
      sub={t(`state.${status}`)}
      className="w-[min(500px,calc(100vw-2*var(--inset)))] rounded-[22px] [&_.panel-foot]:hidden"
    >
      <AgentPreview agent={agent} />
      {(['does', 'where', 'who'] as const).map((fact) =>
        fact === 'where' && !enService ? null : (
          <div key={fact} className="mt-6">
            <h3 className="mb-1.5 text-[13px] font-semibold">{t(`facts.${fact}`)}</h3>
            <p className="text-[15px] leading-[1.55] text-muted">
              {fact === 'does'
                ? t(`list.${agent}.text`)
                : fact === 'where'
                  ? t(agent === 'brief-rendez-vous' ? 'whereBrief' : 'whereHome')
                  : t('whoYou')}
            </p>
          </div>
        ),
      )}
      <div className="mt-6">
        <h3 className="mb-2 text-[13px] font-semibold">{t('facts.needs')}</h3>
        <ul>
          {needs.map(({ key, ok }) => (
            <li key={key} className="flex items-center gap-2.5 py-1.5 text-[14px]">
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold',
                  ok ? 'bg-success-soft text-success' : 'bg-destructive-soft text-destructive',
                )}
              >
                {ok ? (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    className="size-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  '!'
                )}
              </span>
              <span className="sr-only">{t(ok ? 'needOk' : 'needMissing')}</span>
              {t(`need.${key}`)}
            </li>
          ))}
        </ul>
        {missing && (
          <div className="mt-3">
            <Fix missing={missing} big />
          </div>
        )}
      </div>
      {!missing && (
        <div className="mt-7 flex items-center justify-between gap-4 rounded-2xl border border-line bg-sheet p-4">
          <span className="text-[15px] font-medium">
            {enService ? t(`state.${oui ? 'on' : 'off'}`) : t('switchSoon')}
          </span>
          <Switch
            checked={oui}
            disabled={answering.saving === agent}
            onCheckedChange={(next) => answering.save(state, next)}
            aria-label={enService ? t('switchOn', { name }) : t('switchSoon')}
            className={BIG_SWITCH}
          />
        </div>
      )}
    </SidePanel>
  );
}
