'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import { createInvitationAction, type PlacementInput } from '@/app/(app)/settings/actions';
import { sendInvitationEmailAction } from '@/app/(app)/team/actions';
import { CopyButton } from '@/components/verre/ui/copy';
import { departmentLabelKey, type OnboardingStepId } from '@/lib/onboarding';
import type { Placement } from '@/server/auth/onboarding';
import { useArrival, useArrivalNav } from './arrival';
import { Avatar, INPUT, Question } from './arrival-ui';
import { PlacementFields, usePlacementForm } from './placement-fields';

export type TeammatesStepProps = {
  steps: OnboardingStepId[];
  organizationName: string;
  /** Le propriétaire (ou l'administrateur) qui invite : sa place dans l'organigramme. */
  you: { name: string; placement: Placement };
};

type Invitee = {
  email: string;
  placement: PlacementInput;
  /** sent : invitation partie ; failed : refusée, avec le lien à copier quand il a pu être créé. */
  status: 'todo' | 'sent' | 'failed';
  url?: string;
  error?: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * L'étape « Équipe » de la maquette (/welcome/teammates) : une adresse et « Ajouter », puis « Envoyer et continuer ».
 * Une invitation de Leon porte le service, le poste et le niveau de la personne (l'organigramme en a besoin) : les
 * trois listes suivent l'adresse. À l'envoi, chaque personne reçoit son lien par e-mail (le flux de l'écran Équipe) ;
 * un envoi refusé garde la personne ici, avec son lien à copier.
 */
export function TeammatesStep(_: TeammatesStepProps) {
  const t = useTranslations('onboarding');
  const ta = useTranslations('onboarding.arrival');
  const tTeam = useTranslations('team');
  const router = useRouter();
  const { set } = useArrival();
  const form = usePlacementForm();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<Invitee[]>([]);
  const [sending, startSending] = useTransition();

  const subOf = (p: Invitee) => t(departmentLabelKey(p.placement.department));
  const peopleKey = people.map((p) => `${p.email}:${p.placement.department}`).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `peopleKey` résume `people`
  useEffect(() => {
    set({ people: people.map((p) => ({ name: p.email, sub: subOf(p) })) });
  }, [peopleKey, set]);

  const add = () => {
    const value = email.trim();
    const { department, job, seniority } = form.placement;
    if (!EMAIL.test(value)) return setError(ta('emailInvalid'));
    if (!department || !job || !seniority) return setError(ta('placementMissing'));
    if (!people.some((p) => p.email === value))
      setPeople([...people, { email: value, placement: form.placement, status: 'todo' }]);
    setEmail('');
    setError(null);
  };

  const todo = people.filter((p) => p.status === 'todo');
  const sendAll = () =>
    startSending(async () => {
      const results: Invitee[] = [];
      for (const p of people) {
        if (p.status !== 'todo') {
          results.push(p);
          continue;
        }
        try {
          const link = await createInvitationAction({ name: p.email, ...p.placement });
          if ('errors' in link) {
            const code = Object.values(link.errors)[0] ?? 'form';
            results.push({ ...p, status: 'failed', error: t(`inviteErrors.${code}`) });
            continue;
          }
          const sent = await sendInvitationEmailAction(link.url, p.email);
          results.push(
            'error' in sent
              ? {
                  ...p,
                  status: 'failed',
                  url: link.url,
                  error: tTeam(`sendErrors.${sent.error}`),
                }
              : { ...p, status: 'sent' },
          );
        } catch {
          results.push({ ...p, status: 'failed', error: t('inviteErrors.form') });
        }
      }
      setPeople(results);
      if (results.every((p) => p.status === 'sent')) router.push('/welcome/ready');
    });

  useArrivalNav({
    label: todo.length > 0 ? ta('sendAndContinue') : people.length > 0 ? ta('next') : ta('later'),
    canNext: true,
    pending: sending,
    back: '/welcome/tools',
    next: todo.length > 0 ? sendAll : () => router.push('/welcome/ready'),
  });

  return (
    <Question title={ta('teamTitle')} sub={ta('teamSub')}>
      <div className="flex gap-2">
        <input
          // biome-ignore lint/a11y/noAutofocus: la maquette pose le curseur dans le champ, seul de l'étape
          autoFocus
          type="email"
          aria-label={ta('emailLabel')}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          spellCheck={false}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && email.trim()) {
              e.preventDefault();
              e.stopPropagation();
              add();
            }
          }}
          placeholder={ta('emailPlaceholder')}
          className={`${INPUT} min-w-0 flex-1`}
        />
        <button
          type="button"
          onClick={add}
          className="h-14 rounded-2xl border border-line bg-card px-6 text-[15px] font-medium hover:border-line-strong"
        >
          {ta('add')}
        </button>
      </div>
      <form ref={form.formRef} className="mt-5 grid gap-4" onSubmit={(e) => e.preventDefault()}>
        <PlacementFields {...form.fields} />
      </form>
      {error && (
        <p role="alert" className="mt-3 text-[14px] font-medium text-destructive">
          {error}
        </p>
      )}

      <AnimatePresence initial={false}>
        {people.length > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-6"
          >
            <span className="mb-3 block text-[14px] text-faint">{ta('toInvite')}</span>
            <ul className="flex flex-wrap gap-2">
              <AnimatePresence>
                {people.map((p, i) => (
                  <motion.li
                    layout
                    key={p.email}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className="contents"
                  >
                    <span className="flex h-11 items-center gap-2.5 rounded-full border border-line bg-card pr-4 pl-1.5 text-[14px] font-medium">
                      <Avatar label={p.email} i={i + 3} size={30} />
                      {p.email}
                      {p.status === 'sent' ? (
                        <span className="text-success">{ta('sent')}</span>
                      ) : (
                        p.status === 'todo' && (
                          <button
                            type="button"
                            aria-label={ta('remove', { email: p.email })}
                            onClick={() => setPeople(people.filter((x) => x.email !== p.email))}
                            className="text-faint hover:text-ink"
                          >
                            ×
                          </button>
                        )
                      )}
                    </span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </motion.div>
        )}
      </AnimatePresence>

      {people
        .filter((p) => p.status === 'failed')
        .map((p) => (
          <div
            key={p.email}
            className="mt-4 grid gap-2 rounded-2xl border border-destructive-line px-4 py-3"
          >
            <p role="alert" className="text-[14px] text-destructive">
              {p.email} : {p.error}
            </p>
            {p.url && (
              <div className="flex min-w-0 items-center gap-2">
                <code className="min-w-0 flex-1 truncate text-[13px] text-muted">{p.url}</code>
                <CopyButton value={p.url} />
              </div>
            )}
          </div>
        ))}
    </Question>
  );
}
