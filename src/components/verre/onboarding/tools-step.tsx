'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import { chooseToolsAction } from '@/app/(onboarding)/welcome/actions';
import type { ProviderId } from '@/capture/turn';
import { ReturnNotice } from '@/components/verre/connexions/return-notice';
import { ToolDialog } from '@/components/verre/connexions/tool-dialog';
import type { OAuthNotice } from '@/lib/connection-form';
import type { OnboardingStepId } from '@/lib/onboarding';
import { cn } from '@/lib/verre/cn';
import { useArrival, useArrivalNav } from './arrival';
import { Check, EASE, Question, ToolLogo } from './arrival-ui';
import { CodeToolsCard } from './code-tools-card';
import { connectQueue, defaultChecked, type ToolState } from './tools-model';

export type ToolsStepProps = {
  states: ToolState[];
  viewerId: string;
  now: Date;
  canConnect: boolean;
  /** Lien d'accord de l'administrateur de l'outil du retour : il vient du catalogue, jamais de l'adresse. */
  consentUrl: string | null;
  nextHref: '/welcome/teammates' | '/welcome/ready';
  steps: OnboardingStepId[];
  notice: OAuthNotice | null;
  /** La file « Branchez-les un par un » plutôt que le choix : après le choix, et au retour de l'éditeur. */
  connecting: boolean;
  /** Le choix gardé (cookie) ; null : les outils conseillés. */
  chosen: ProviderId[] | null;
  /** `curl -fsSL <leon>/install | sh` ; null quand l'adresse du serveur est refusée : pas de bloc « Vos outils de code ». */
  codeCommand: string | null;
  /** La consigne de « Je demande à Claude » ; null avec la commande. */
  codeInstructions: string | null;
};

/**
 * L'étape « Outils » de la maquette (/welcome/tools), en deux temps. D'abord le choix : la grille des outils qu'on sait
 * brancher en un clic sur ce serveur (les conseillés pour le rôle déjà cochés, ceux déjà branchés cochés d'office).
 * Puis « Branchez-les un par un » : chaque outil choisi ouvre son panneau de Connexions (le même qu'ailleurs). Le
 * choix vit dans un cookie (le départ chez l'éditeur recharge la page), rien n'est gardé en base. L'aperçu de droite
 * montre ce que Leon lira.
 */
export function ToolsStep({
  states,
  viewerId,
  now,
  canConnect,
  consentUrl,
  nextHref,
  notice,
  connecting,
  chosen,
  codeCommand,
  codeInstructions,
}: ToolsStepProps) {
  const ta = useTranslations('onboarding.arrival');
  const tt = useTranslations('onboarding.tools');
  const router = useRouter();
  const { set } = useArrival();
  const [checked, setChecked] = useState<ReadonlySet<ProviderId>>(() =>
    chosen ? new Set(chosen) : defaultChecked(states),
  );
  // Au retour d'un échec chez l'éditeur, le panneau de l'outil concerné s'ouvre, prêt à réessayer, avec le retour.
  const failed = connecting && notice?.tone === 'error' ? notice.tool : null;
  const [shownId, setShownId] = useState<ProviderId | null>(failed);
  const [open, setOpen] = useState(failed !== null);
  const [session, setSession] = useState(0);
  const [refreshing, startRefresh] = useTransition();
  const [choosing, startChoose] = useTransition();
  const mainBox = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);

  const toggle = (id: ProviderId) => {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    setChecked(next);
  };
  const connect = (id: ProviderId) => {
    setSession((n) => n + 1);
    setShownId(id);
    setOpen(true);
  };
  // Pas de signal de réussite côté panneau : on recharge à chaque fermeture.
  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (!o) startRefresh(() => router.refresh());
  };
  const onCloseAutoFocus = (e: Event) => {
    e.preventDefault();
    if (refreshing) focusPending.current = true;
    else mainBox.current?.focus();
  };
  useEffect(() => {
    if (!refreshing && focusPending.current) {
      focusPending.current = false;
      mainBox.current?.focus();
    }
  }, [refreshing]);

  const offered = states.filter((s) => s.ready);
  const reads = (s: ToolState) => s.status !== 'free' && !s.broken;
  const queue = connectQueue(states, checked);
  // Sans rien à brancher (un choix perdu, un autre navigateur), on revient au choix.
  const inQueue = connecting && queue.length > 0;
  const toConnect = queue.filter((s) => s.status === 'free' || s.broken).length;
  const done = queue.length - toConnect;
  const next = queue.find((s) => s.status === 'free' || s.broken) ?? null;
  const shown = states.find((s) => s.item.id === shownId);
  // Un échec qui nomme un outil se dit dans son panneau ; le reste (une réussite, un échec sans outil) ici.
  const pageNotice = notice && !(inQueue && failed) ? notice : null;

  // L'aperçu : ce que Leon lira, cochés et déjà branchés pendant le choix, la file ensuite.
  const hub = (inQueue ? queue : offered.filter((s) => reads(s) || checked.has(s.item.id))).map(
    (s) => ({ id: s.item.id, name: s.item.label }),
  );
  const hubKey = hub.map((tool) => tool.id).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `hubKey` résume `hub`
  useEffect(() => set({ tools: hub }), [hubKey, set]);

  const choose = () => {
    const data = new FormData();
    for (const id of checked) data.append('outils', id);
    startChoose(() => chooseToolsAction(data));
  };
  useArrivalNav(
    inQueue
      ? {
          label: toConnect === 0 ? ta('next') : ta('later'),
          canNext: true,
          back: '/welcome/tools',
          next: () => router.push(nextHref),
        }
      : {
          label: toConnect > 0 ? ta('next') : ta('skip'),
          canNext: true,
          pending: choosing,
          next: toConnect > 0 ? choose : () => router.push(nextHref),
        },
  );

  return (
    <div ref={mainBox} tabIndex={-1} className="outline-none">
      {inQueue ? (
        <Question title={tt('connectTitle')} sub={tt('progress', { done, total: queue.length })}>
          <ReturnNotice notice={pageNotice} consentUrl={consentUrl} className="mt-0 mb-4" />
          <ul className="grid gap-2.5">
            {queue.map((state, i) => {
              const { item, broken } = state;
              const ready = reads(state);
              const action = broken ? tt('reconnect') : tt('connect');
              return (
                <motion.li
                  key={item.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.4 + i * 0.025, duration: 0.45, ease: EASE }}
                  className="flex h-[68px] items-center gap-4 rounded-2xl border border-line bg-card px-4"
                >
                  <ToolLogo id={item.id} className="size-[26px]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold">{item.label}</div>
                    <div
                      className={cn(
                        'truncate text-[13px]',
                        broken ? 'text-destructive' : 'text-faint',
                      )}
                    >
                      {ready ? tt('connected') : broken ? tt('reconnectNeeded') : tt('toConnect')}
                    </div>
                  </div>
                  {ready ? (
                    <span className="flex size-[18px] items-center justify-center rounded-full bg-ink text-paper">
                      <Check className="size-2.5" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => connect(item.id)}
                      aria-label={`${action} ${item.label}`}
                      className={cn(
                        'h-9 rounded-full px-4 text-[14px] font-medium transition-colors',
                        next?.item.id === item.id
                          ? 'bg-ink text-paper'
                          : 'border border-line bg-card text-ink hover:border-line-strong',
                      )}
                    >
                      {action}
                    </button>
                  )}
                </motion.li>
              );
            })}
          </ul>
          {toConnect === 0 && (
            <p role="status" className="mt-5 text-[15px] font-medium">
              <span className="ob-hl">{tt('allDone')}</span>
            </p>
          )}
          {codeCommand !== null && (
            <div className="mt-8">
              <CodeToolsCard command={codeCommand} instructions={codeInstructions} />
            </div>
          )}
        </Question>
      ) : (
        <Question title={ta('toolsTitle')} sub={ta('toolsSub')}>
          <ReturnNotice notice={pageNotice} consentUrl={consentUrl} className="mt-0 mb-4" />
          {offered.length > 0 ? (
            <div className="grid grid-cols-4 gap-2.5 max-sm:grid-cols-3">
              {offered.map((state, i) => {
                const { item } = state;
                const fixed = reads(state);
                const on = fixed || checked.has(item.id);
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    aria-pressed={on}
                    aria-disabled={fixed || undefined}
                    onClick={() => !fixed && toggle(item.id)}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.4 + i * 0.025, duration: 0.45, ease: EASE }}
                    whileTap={fixed ? undefined : { scale: 0.96 }}
                    className={cn(
                      'relative flex h-[78px] flex-col items-center justify-center gap-2 rounded-2xl border bg-card text-[13px] font-medium transition-[border-color,box-shadow] duration-200',
                      on
                        ? 'border-ink shadow-[0_0_0_1px_var(--ink)]'
                        : 'border-line hover:border-line-strong',
                    )}
                  >
                    <ToolLogo id={item.id} className="size-[26px]" />
                    {item.label}
                    {fixed && (
                      <span className="sr-only">
                        ,{' '}
                        {state.status === 'mine'
                          ? tt('connected')
                          : tt('connectedBy', { name: state.connectedBy ?? '' })}
                      </span>
                    )}
                    <AnimatePresence>
                      {on && (
                        <motion.span
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          exit={{ scale: 0 }}
                          transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                          className="absolute top-2 right-2 flex size-[18px] items-center justify-center rounded-full bg-ink text-paper"
                        >
                          <Check className="size-2.5" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </motion.button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed border-line-strong px-5 py-4 text-[15px] text-muted">
              {tt('noneReady')}
            </p>
          )}
        </Question>
      )}

      <ToolDialog
        entry={shown?.item ?? null}
        open={open}
        onOpenChange={onOpenChange}
        onCloseAutoFocus={onCloseAutoFocus}
        // Un outil branché par l'équipe n'a aucune connexion du lecteur ; la sienne en erreur offre « Reconnecter ».
        conns={shown?.broken ? [shown.broken] : []}
        viewerId={viewerId}
        now={now}
        canConnect={canConnect}
        session={session}
        returnTo="/welcome/tools"
        notice={notice}
        consentUrl={consentUrl}
      />
    </div>
  );
}
