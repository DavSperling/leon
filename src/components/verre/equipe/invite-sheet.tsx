'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useState, useTransition } from 'react';
import { createInvitationAction } from '@/app/(app)/settings/actions';
import { Field, Input, Notice } from '@/components/verre';
import {
  CopyField,
  EASE,
  Face,
  Label,
  Primary,
  Rows,
  Sheet,
} from '@/components/verre/documents/look';
import { BorderBeam } from '@/components/verre/motion';
import { PlacementFields, usePlacementForm } from '@/components/verre/onboarding/placement-fields';
import { formatDate } from '@/lib/format';
import { nb } from '@/lib/verre';
import { MailLink } from './mail-link';

type Created = { url: string; expiresAt: Date };

/**
 * Inviter quelqu'un, au dessin de la maquette : sous qui (quand on vient du « + » d'une personne), puis le lien, montré
 * une seule fois (le panneau ne se ferme plus que par « Terminé »), à copier ou à envoyer par e-mail. Le serveur veut le
 * service, le poste et le niveau de l'invité : ils se choisissent avant « Créer le lien », avec son nom. Remonté
 * (`key`) à chaque ouverture : le lien disparaît avec lui.
 */
export function InviteSheet({
  open,
  onClose,
  under,
  workspace,
}: {
  open: boolean;
  onClose: () => void;
  under: { id: string; name: string } | null;
  workspace: string;
}) {
  const t = useTranslations('team');
  const n = useTranslations('onboarding.teammates');
  const s = useTranslations('settings');
  const locale = useLocale();
  const form = usePlacementForm();
  const [name, setName] = useState('');
  const [created, setCreated] = useState<Created | null>(null);
  const [pending, startTransition] = useTransition();
  const { department, job, seniority } = form.placement;
  const ready = Boolean(department && job && seniority);
  const formError = form.text('form');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ready) return;
    startTransition(async () => {
      try {
        const result = await createInvitationAction({
          name,
          ...form.placement,
          managerId: under?.id ?? null,
        });
        if ('errors' in result) form.reject(result.errors);
        else setCreated({ url: result.url, expiresAt: result.expiresAt });
      } catch {
        form.reject({ form: 'form' });
      }
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      // le lien n'est montré qu'une fois : fermer pendant la création ou après le ferait perdre
      locked={created !== null || pending}
      title={workspace ? t('inviteTitle', { workspace }) : s('inviteMember')}
    >
      {under && (
        <div className="mb-6 flex items-center gap-3 rounded-2xl border border-line bg-sheet p-3.5">
          <Face name={under.name} size={32} />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-muted">{t('underTeamOf')}</div>
            <div className="truncate text-[14px] font-semibold">{nb(under.name)}</div>
          </div>
        </div>
      )}
      <AnimatePresence mode="wait" initial={false}>
        {!created ? (
          <motion.form
            key="a"
            id="invitation"
            ref={form.formRef}
            noValidate
            onSubmit={submit}
            exit={{ opacity: 0, y: -8 }}
          >
            <p className="text-[15px] leading-[1.55] text-muted">{nb(t('inviteLead'))}</p>
            <div className="mt-6 grid gap-5">
              <Field label={n('name')} error={form.text('name')}>
                <Input
                  autoComplete="off"
                  placeholder={n('namePlaceholder')}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    form.clear('name');
                  }}
                />
              </Field>
              <PlacementFields {...form.fields} />
              {formError && (
                <Notice tone="error" live="alert">
                  {formError}
                </Notice>
              )}
            </div>
            <Primary
              type="submit"
              className="mt-6 h-12 w-full justify-center"
              loading={pending}
              disabled={!ready}
            >
              {pending ? t('creating') : t('createLink')}
            </Primary>
          </motion.form>
        ) : (
          <motion.div
            key="b"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ease: EASE }}
          >
            <Label>{t('link')}</Label>
            <div className="relative rounded-xl">
              <BorderBeam size={60} duration={3} colorFrom="#44d98a" colorTo="#5aaeff" />
              <CopyField id="lien-invitation" value={created.url} label={t('link')} />
            </div>
            <div className="mt-4">
              <Rows
                rows={[
                  [t('works'), t('validFor')],
                  [t('expires'), formatDate(created.expiresAt, locale)],
                ]}
              />
            </div>
            <MailLink url={created.url} className="mt-7" />
            <Primary data-autofocus className="mt-8 h-12 w-full justify-center" onClick={onClose}>
              {s('done')}
            </Primary>
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}
