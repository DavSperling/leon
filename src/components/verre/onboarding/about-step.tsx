'use client';

import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import {
  type AboutStepErrors,
  type AboutStepState,
  completeAboutStepAction,
} from '@/app/(onboarding)/welcome/actions';
import type { ProviderId } from '@/capture/turn';
import { DotPattern } from '@/components/verre/motion/dot-pattern';
import { InfiniteSlider } from '@/components/verre/motion/infinite-slider';
import { ShimmerButton } from '@/components/verre/motion/shimmer-button';
import { TextEffect } from '@/components/verre/motion/text-effect';
import { TransitionPanel } from '@/components/verre/motion/transition-panel';
import { departmentLabelKey, GOALS, type OnboardingStepId } from '@/lib/onboarding';
import { PROVIDER_LABELS } from '@/lib/providers';
import { cn } from '@/lib/verre/cn';
import type { Placement } from '@/server/auth/onboarding';
import { panelVariants, useArrival, useArrivalNav, VISIBLE } from './arrival';
import { EASE, Field, Kbd, Logo, Question, ROLES, ToolLogo } from './arrival-ui';

export type AboutStepProps = {
  /** newcomer : connecté sans espace (il nomme son entreprise) ; owner : l'espace existe ; member : invité, son poste est fixé par un administrateur. */
  mode: 'newcomer' | 'owner' | 'member';
  /** Le rôle dans l'espace. */
  spaceRole: 'owner' | 'admin' | 'member';
  userName: string;
  organizationName: string | null;
  /** Ce qu'un administrateur a fixé pour un membre. */
  placement: Placement | null;
  /** Les étapes que cette personne va parcourir. */
  steps: OnboardingStepId[];
  /** Les outils que l'étape Vos outils propose (`onboardingReady`) : la bande de l'écran de bienvenue. */
  readyTools: ProviderId[];
};

// Les outils de la bande de bienvenue quand le serveur n'en branche encore aucun en un clic : ceux de la maquette.
const STRIP: ProviderId[] = [
  'gmail',
  'outlook',
  'slack',
  'teams',
  'drive',
  'notion',
  'granola',
  'hubspot',
  'linear',
  'jira',
  'github',
  'whatsapp',
];

/**
 * /welcome : la bienvenue, puis « Votre entreprise » et « Vous » de la maquette. Les réponses vivent dans l'arrivée
 * (l'aperçu les suit) et partent ensemble à la fin de « Vous » : l'espace (nouveau venu), le site, le nom, le rôle
 * (le service gardé en base) ou, pour un invité, ses attentes.
 */
export function AboutStep({ mode, organizationName, placement, readyTools }: AboutStepProps) {
  const t = useTranslations('onboarding');
  const ta = useTranslations('onboarding.arrival');
  const { step, dir, go, s, set, path } = useArrival();
  const member = mode === 'member';
  const [state, formAction, pending] = useActionState<AboutStepState, FormData>(
    completeAboutStepAction,
    {},
  );
  const [goals, setGoals] = useState<string[]>([]);

  // Les erreurs sont des codes, traduits au rendu ; chacune s'efface quand son champ change.
  const [seen, setSeen] = useState(state);
  const [errors, setErrors] = useState<AboutStepErrors>({});
  if (state !== seen) {
    setSeen(state);
    setErrors(state.errors ?? {});
  }
  const errorOf = (field: keyof AboutStepErrors) => {
    const code = errors[field];
    return code ? t(`errors.${code}`) : undefined;
  };
  const clear = (field: keyof AboutStepErrors) => setErrors(({ [field]: _, ...rest }) => rest);
  // Le nom de l'entreprise ou le site refusé : on revient à l'étape qui les demande.
  // Une fois par réponse du serveur (pas à chaque étape : `go` change avec elle).
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (!member && (state.errors?.organizationName || state.errors?.website)) goRef.current(1);
  }, [state, member]);

  const submit = () => {
    const data = new FormData();
    if (mode === 'newcomer') data.set('organizationName', s.company.trim());
    if (!member) {
      data.set('website', s.site.trim());
      const role = ROLES.find((r) => r.id === s.role);
      if (role) data.set('department', role.department);
    }
    data.set('name', s.name.trim());
    for (const goal of goals) data.append('goals', goal);
    startTransition(() => formAction(data));
  };

  const canNext =
    step === 1
      ? mode !== 'newcomer' || s.company.trim().length > 1
      : s.name.trim().length > 0 && (member || Boolean(s.role));
  useArrivalNav(
    step === 0
      ? null
      : {
          label: ta('next'),
          canNext,
          pending,
          back: step > (VISIBLE[path][0] ?? 1) ? () => go(step - 1) : undefined,
          next: step === 1 ? () => go(2) : submit,
        },
  );

  if (step === 0)
    return (
      <Welcome
        onStart={() => go(VISIBLE[path][0] ?? 1)}
        tools={readyTools.length > 0 ? readyTools : STRIP}
      />
    );

  const formError = errors.form && (
    <p role="alert" className="mt-5 text-[14px] font-medium text-destructive">
      {errorOf('form')}
    </p>
  );

  const nameField = (
    <Field
      label={ta('yourName')}
      autoFocus
      autoComplete="name"
      value={s.name}
      onChange={(e) => set({ name: e.target.value })}
    />
  );

  return (
    <TransitionPanel
      activeIndex={member ? 0 : step - 1}
      custom={dir}
      variants={panelVariants}
      transition={{ duration: 0.5, ease: EASE }}
      className="w-full"
    >
      {member
        ? [
            <Question
              key="2"
              title={t('memberTitle', { organization: organizationName ?? '' })}
              sub={ta('memberSub')}
            >
              <div className="space-y-7">
                {nameField}
                {placement?.department && (
                  <p className="text-[14px] text-muted">
                    {ta('memberRole', { role: t(departmentLabelKey(placement.department)) })}
                  </p>
                )}
                <fieldset>
                  <legend className="mb-3 block text-[14px] font-medium">{t('goalsLabel')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {GOALS.map((goal) => {
                      const on = goals.includes(goal);
                      return (
                        <button
                          key={goal}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            setGoals(on ? goals.filter((g) => g !== goal) : [...goals, goal])
                          }
                          className={cn(
                            'relative h-11 rounded-full border px-5 text-[15px] font-medium transition-colors duration-200',
                            on
                              ? 'border-ink bg-ink text-paper'
                              : 'border-line bg-card text-ink hover:border-line-strong',
                          )}
                        >
                          {t(`goals.${goal}`)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
              {formError}
            </Question>,
          ]
        : [
            <Question key="1" title={ta('companyTitle')} sub={ta('companySub')}>
              <div className="space-y-5">
                <Field
                  label={t('company')}
                  autoFocus={mode === 'newcomer'}
                  autoComplete="organization"
                  placeholder={ta('companyPlaceholder')}
                  readOnly={mode !== 'newcomer'}
                  value={s.company}
                  error={errorOf('organizationName')}
                  onChange={(e) => {
                    set({ company: e.target.value });
                    clear('organizationName');
                  }}
                />
                <Field
                  label={t('website')}
                  hint={ta('optional')}
                  inputMode="url"
                  autoComplete="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={ta('sitePlaceholder')}
                  value={s.site}
                  error={errorOf('website')}
                  onChange={(e) => {
                    set({ site: e.target.value });
                    clear('website');
                  }}
                />
              </div>
              {formError}
            </Question>,
            <Question key="2" title={ta('roleTitle')} sub={ta('roleSub')}>
              <div className="space-y-7">
                {nameField}
                <fieldset>
                  <legend className="mb-3 block text-[14px] font-medium">{ta('roleLabel')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {ROLES.map((r) => {
                      const on = s.role === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set({ role: r.id })}
                          className={cn(
                            'relative h-11 rounded-full border px-5 text-[15px] font-medium transition-colors duration-200',
                            on
                              ? 'border-ink text-paper'
                              : 'border-line bg-card text-ink hover:border-line-strong',
                          )}
                        >
                          {on && (
                            <motion.span
                              layoutId="role-pill"
                              className="absolute inset-0 rounded-full bg-ink"
                              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            />
                          )}
                          <span className="relative">{ta(`roles.${r.id}`)}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
              {formError}
            </Question>,
          ]}
    </TransitionPanel>
  );
}

function Welcome({ onStart, tools }: { onStart: () => void; tools: ProviderId[] }) {
  const t = useTranslations('onboarding.arrival');
  return (
    <div className="relative flex h-full flex-col items-center justify-center overflow-hidden max-lg:min-h-[calc(100dvh-4rem)]">
      <DotPattern
        width={22}
        height={22}
        className="text-line-strong/70 [mask-image:radial-gradient(520px_circle_at_50%_45%,white,transparent)]"
      />
      <div className="relative flex flex-col items-center px-4 text-center">
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.8, ease: EASE }}
        >
          <Logo draw className="size-20" />
        </motion.div>
        <TextEffect
          as="h1"
          per="word"
          preset="fade-in-blur"
          delay={0.35}
          className="mt-8 text-[76px] font-semibold leading-[0.95] tracking-[-0.035em] max-sm:text-[48px]"
        >
          {t('welcomeTitle')}
        </TextEffect>
        <motion.p
          initial={{ opacity: 0, y: 8, filter: 'blur(4px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ delay: 0.8, duration: 0.6, ease: EASE }}
          className="mt-6 max-w-[34rem] text-[20px] leading-[1.45] text-muted"
        >
          {t('welcomeLead')}
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.05, duration: 0.6, ease: EASE }}
          className="mt-10 flex items-center gap-4"
        >
          <ShimmerButton
            onClick={onStart}
            background="var(--ink)"
            shimmerColor="#ffd48f"
            className="h-14 px-8 text-[17px] font-medium text-paper"
          >
            {t('start')}
          </ShimmerButton>
          <span className="flex items-center gap-2 text-[14px] text-faint">
            {t('or')} <Kbd>{t('enterKey')}</Kbd>
          </span>
        </motion.div>
      </div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.4, duration: 1 }}
        className="absolute inset-x-0 bottom-12 flex flex-col items-center gap-5 max-lg:hidden"
      >
        <span className="text-[13px] text-faint">{t('toolsStrip')}</span>
        <div className="w-[min(860px,80vw)] [mask-image:linear-gradient(90deg,transparent,black_18%,black_82%,transparent)]">
          <InfiniteSlider gap={56} speed={28}>
            {tools.map((id) => (
              <span
                key={id}
                className="flex items-center gap-2.5 text-[15px] font-medium text-muted"
              >
                <ToolLogo id={id} className="size-6" />
                {PROVIDER_LABELS[id]}
              </span>
            ))}
          </InfiniteSlider>
        </div>
      </motion.div>
    </div>
  );
}
