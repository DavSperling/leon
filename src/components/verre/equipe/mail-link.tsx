'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { type FormEvent, useId, useState, useTransition } from 'react';
import { type SendInvitationError, sendInvitationEmailAction } from '@/app/(app)/team/actions';
import { Check, Label, Secondary } from '@/components/verre/documents/look';
import { cn, nb } from '@/lib/verre';

/**
 * « Envoyer par e-mail » un lien d'invitation, au dessin de la maquette : une adresse, « Envoyer », puis « Envoyé à … ».
 * Un refus se dit sous le champ. (L'onboarding garde send-by-email.tsx, au dessin du kit.)
 */
export function MailLink({ url, className }: { url: string; className?: string }) {
  const t = useTranslations('team');
  const id = useId();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<SendInvitationError | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      try {
        const result = await sendInvitationEmailAction(url, email);
        if ('error' in result) setError(result.error);
        else setSent(email.trim());
      } catch {
        setError('failed');
      }
    });
  };
  return (
    <form noValidate onSubmit={send} className={cn(className)}>
      <Label>
        <label htmlFor={`${id}-e`}>{t('sendByEmail')}</label>
      </Label>
      <div className="flex gap-2">
        <input
          id={`${id}-e`}
          type="email"
          aria-invalid={error !== null || undefined}
          aria-describedby={error ? `${id}-x` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('emailPlaceholder')}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-sheet px-3.5 text-[14px] outline-none placeholder:text-muted focus:border-fg aria-invalid:border-destructive"
        />
        <Secondary type="submit" className="h-11" loading={pending} disabled={!email.trim()}>
          {t('send')}
        </Secondary>
      </div>
      <AnimatePresence>
        {sent && (
          <motion.p
            role="status"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="mt-2 flex items-center gap-1.5 text-[13px] text-success"
          >
            <Check /> {t('sentTo', { email: sent })}
          </motion.p>
        )}
      </AnimatePresence>
      {error && (
        <p id={`${id}-x`} role="alert" className="mt-2 text-[13px] text-destructive">
          {nb(t(`sendErrors.${error}`))}
        </p>
      )}
    </form>
  );
}
