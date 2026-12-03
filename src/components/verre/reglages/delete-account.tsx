'use client';

import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { type FormEvent, useId, useState, useTransition } from 'react';
import { deleteAccountAction, deleteOrganizationAction } from '@/app/(app)/settings/actions';
import { cn } from '@/lib/verre';
import { nb } from '@/lib/verre/nb';
import type { DeletionInfo } from '@/server/auth/delete-account';
import { Btn, Card, CodeInput, EASE, Field, inputCls, Sheet } from './bits';

type Confirmation = { password: string; code: string; word: string };
type Run = (input: Confirmation, successorId: string | null) => Promise<{ error: string }>;

type DeletionProps = {
  /** Le titre de la carte et du panneau. */
  title: string;
  /** Le bouton rouge du panneau. */
  button: string;
  effects: string[];
  successors?: DeletionInfo['successors']; // présent seulement quand un nouveau propriétaire est obligatoire
  twoFactor: boolean;
  // Faux pour un compte entré par Google, Microsoft ou le SSO : le serveur demande alors une connexion récente.
  hasPassword: boolean;
  run: Run;
  /** Le rang de la carte dans l'arrivée de l'onglet. */
  i: number;
  className?: string;
};

// La carte « Supprimer … » et son panneau, dessin de la maquette du 02/12 : ce qui part, en points rouges, puis le
// successeur s'il le faut, le mot à taper, le mot de passe et le code. En cas de succès, l'action redirige vers la
// connexion (/sign-in?supprime=…).
function Deletion(props: DeletionProps) {
  const [open, setOpen] = useState(false);
  // une clé neuve à chaque ouverture : le mot de passe, le mot tapé et l'erreur ne survivent pas à la fermeture
  const [session, setSession] = useState(0);
  return (
    <>
      <Card i={props.i} className={cn('flex items-center justify-between gap-6', props.className)}>
        <div className="text-[15px] font-semibold">{props.title}</div>
        <Btn
          kind="danger-ghost"
          onClick={() => {
            setSession((n) => n + 1);
            setOpen(true);
          }}
        >
          {props.title}
        </Btn>
      </Card>
      <DeletionPanel key={session} open={open} onOpenChange={setOpen} {...props} />
    </>
  );
}

function DeletionPanel({
  open,
  onOpenChange,
  title,
  button,
  effects,
  successors,
  twoFactor,
  hasPassword,
  run,
}: DeletionProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations('deleteAccount');
  const security = useTranslations('security');
  const id = useId();
  const [who, setWho] = useState('');
  const [word, setWord] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const ok =
    word.trim() === t('word') &&
    (!successors || who !== '') &&
    (!hasPassword || password.length > 0) &&
    (!twoFactor || code.length === 6);

  // chaque refus sous le champ qu'il concerne ; le reste (situation changée, échec) au-dessus du bouton
  const at = {
    password: [security('wrongPassword'), security('tooManyAttempts')].includes(error),
    code: error === t('wrongCode'),
    word: error === t('wrongWord', { word: t('word') }),
  };
  const general = error && !at.password && !at.code && !at.word ? error : '';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ok || pending) return;
    setError('');
    startTransition(async () => {
      // pas de catch : en cas de succès, la redirection de l'action passe par ici
      const result = await run({ password, code, word: word.trim() }, who || null);
      setError(result.error);
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title} busy={pending} locked={pending}>
      <ul className="space-y-2.5">
        {effects.map((p, i) => (
          <motion.li
            key={p}
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1 + i * 0.05, ease: EASE }}
            className="flex gap-3 text-[14px] leading-[1.5]"
          >
            <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-destructive" />
            {nb(p)}
          </motion.li>
        ))}
      </ul>
      <form id={`${id}-form`} noValidate onSubmit={submit}>
        <div className="mt-7 space-y-4">
          {successors && (
            <Field label={t('successor')}>
              <select
                value={who}
                onChange={(e) => setWho(e.target.value)}
                className={cn(inputCls, !who && 'text-muted')}
              >
                <option value="">{t('successorPlaceholder')}</option>
                {successors.map((s) => (
                  <option key={s.userId} value={s.userId} className="text-fg">
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field
            label={nb(t('typeWord', { word: t('word') }))}
            hint={at.word ? nb(error) : undefined}
            bad={at.word}
          >
            <input
              value={word}
              onChange={(e) => setWord(e.target.value)}
              placeholder={t('word')}
              autoComplete="off"
              spellCheck={false}
              className={cn(inputCls, 'font-mono tracking-[0.08em] placeholder:text-line-strong')}
            />
          </Field>
          {twoFactor && (
            <Field label={security('code')} hint={at.code ? nb(error) : undefined} bad={at.code}>
              <CodeInput value={code} onChange={setCode} />
            </Field>
          )}
          {hasPassword ? (
            <Field
              label={security('password')}
              hint={at.password ? nb(error) : undefined}
              bad={at.password}
            >
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className={inputCls}
              />
            </Field>
          ) : (
            <p className="text-[13px] leading-[1.5] text-muted">{nb(t('noPassword'))}</p>
          )}
        </div>
        {general && (
          <p role="alert" className="mt-5 text-[13px] leading-[1.5] text-destructive">
            {nb(general)}
          </p>
        )}
        <Btn type="submit" kind="danger" disabled={!ok} busy={pending} className="mt-7 w-full">
          {button}
        </Btn>
      </form>
    </Sheet>
  );
}

/** Sous le profil : supprimer son compte. Seul membre actif, c'est aussi supprimer l'organisation. */
export function DeleteAccountSection({
  info,
  twoFactor,
  hasPassword,
}: {
  info: DeletionInfo;
  twoFactor: boolean;
  hasPassword: boolean;
}) {
  const t = useTranslations('deleteAccount');
  const organization = info.organizationName;
  return (
    <Deletion
      i={2}
      className="mt-4"
      title={t('title')}
      button={t('title')}
      effects={
        info.soleActiveMember
          ? [t('effectLogin'), t('effectSole', { organization }), t('irreversible')]
          : [
              t('effectLogin'),
              t('effectTools'),
              t('effectStays', { organization }),
              t('irreversible'),
            ]
      }
      successors={info.needsSuccessor ? info.successors : undefined}
      twoFactor={twoFactor}
      hasPassword={hasPassword}
      // Ce que le panneau annonce part avec la demande : si l'équipe a changé entre-temps, le serveur refuse.
      run={(input, successorId) =>
        deleteAccountAction({ ...input, successorId, organizationToo: info.soleActiveMember })
      }
    />
  );
}

/** Au pied de l'espace de travail, pour le propriétaire seulement : supprimer l'organisation et tout ce qu'elle contient. */
export function DeleteOrganizationSection({
  info,
  twoFactor,
  hasPassword,
}: {
  info: DeletionInfo;
  twoFactor: boolean;
  hasPassword: boolean;
}) {
  const t = useTranslations('deleteOrganization');
  const a = useTranslations('deleteAccount');
  return (
    <Deletion
      i={5}
      className="mt-6"
      title={t('title')}
      button={t('button', { organization: info.organizationName })}
      effects={[
        t('effectAll', { organization: info.organizationName }),
        t('effectMembers', { count: info.activeMembers }),
        a('irreversible'),
      ]}
      twoFactor={twoFactor}
      hasPassword={hasPassword}
      run={(input) => deleteOrganizationAction(input)}
    />
  );
}
