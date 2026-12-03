'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import {
  registerSsoAction,
  removeSsoAction,
  verifySsoDomainAction,
} from '@/app/(app)/settings/actions';
import { toast } from '@/components/verre';
import { BorderBeam } from '@/components/verre/motion';
import { cn } from '@/lib/verre';
import { nb } from '@/lib/verre/nb';
import type { SsoSetup } from '@/server/auth/sso';
import { Btn, Card, CopyField, Field, H, inputCls, Pill, Segmented } from './bits';

/** L'état de la carte « SSO d'entreprise » : pas configuré, domaine à vérifier, activé. */
export function ssoState(setup: SsoSetup | null): 'off' | 'pending' | 'on' {
  if (!setup) return 'off';
  return setup.verified ? 'on' : 'pending';
}

/**
 * La carte « SSO d'entreprise », dessin de la maquette du 02/12, pour un propriétaire ou un administrateur : le
 * protocole, le domaine et les champs du fournisseur ; une fois enregistré, l'adresse de retour à recopier,
 * l'enregistrement TXT et « Vérifier » ; « Retirer », confirmé sur place. La carte suit `setup`, que la page relit après
 * chaque action. Le serveur ne rend pas les champs du fournisseur : une fois enregistrés, ils ne se montrent plus.
 */
export function SsoCard({ setup }: { setup: SsoSetup | null }) {
  const t = useTranslations('settings');
  const r = useTranslations('reglages');
  const router = useRouter();
  const [proto, setProto] = useState<'oidc' | 'saml'>(setup?.protocol ?? 'oidc');
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [miss, setMiss] = useState(false);
  const [asking, setAsking] = useState(false);
  const [saving, startSaving] = useTransition();
  const [checking, startChecking] = useTransition();
  const [removing, startRemoving] = useTransition();
  const state = ssoState(setup);
  const value = (name: string) => values[name] ?? '';
  const set = (name: string) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [name]: e.target.value }));
  const filled =
    value('domain').trim() &&
    (proto === 'oidc'
      ? value('issuer') && value('clientId') && value('clientSecret')
      : value('entryPoint') && value('metadata'));

  const save = () =>
    startSaving(async () => {
      setError('');
      const data = new FormData();
      data.set('protocol', proto);
      for (const [name, v] of Object.entries(values)) data.set(name, v);
      const result = await registerSsoAction({}, data).catch(() => ({ error: t('ssoInvalid') }));
      if (result.error) return setError(result.error);
      router.refresh();
    });
  const verify = () =>
    startChecking(async () => {
      setMiss(false);
      const { ok } = await verifySsoDomainAction().catch(() => ({ ok: false }));
      if (ok) {
        toast.success(r('ssoVerifiedToast'));
        router.refresh();
      } else setMiss(true);
    });
  const remove = () =>
    startRemoving(async () => {
      const { ok } = await removeSsoAction().catch(() => ({ ok: false }));
      setAsking(false);
      if (!ok) {
        toast.error(t('ssoRemoveFailed'));
        return;
      }
      setValues({});
      setMiss(false);
      toast.success(r('ssoRemoved'));
      router.refresh();
    });

  return (
    <Card i={0} id="sso" className="relative scroll-mt-6 overflow-hidden p-6">
      {checking && <BorderBeam size={90} duration={3} colorFrom="#ffd48f" colorTo="#5aaeff" />}
      <H
        right={
          state === 'on' ? (
            <Pill tone="ok">{r('ssoActive')}</Pill>
          ) : state === 'pending' ? (
            <Pill tone="attente">{r('ssoProve')}</Pill>
          ) : (
            <Pill tone="neutre">{r('ssoNone')}</Pill>
          )
        }
      >
        {t('ssoTitle')}
      </H>

      <div className="mt-4 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <div>
          <div className="mb-1.5 text-[13px] font-medium">{t('ssoProtocol')}</div>
          <Segmented
            id="sso-proto"
            label={t('ssoProtocol')}
            value={proto}
            onChange={setProto}
            disabled={Boolean(setup)}
            options={[
              { v: 'oidc', label: 'OIDC' },
              { v: 'saml', label: 'SAML' },
            ]}
          />
        </div>
        <Field label={r('ssoDomain')}>
          <input
            value={setup ? setup.domain : value('domain')}
            onChange={set('domain')}
            disabled={Boolean(setup)}
            autoComplete="off"
            spellCheck={false}
            placeholder="acme.com"
            className={inputCls}
          />
        </Field>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${proto}-${Boolean(setup)}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22 }}
          className="mt-4 space-y-4"
        >
          {!setup &&
            (proto === 'oidc' ? (
              <>
                <Field label={r('ssoIssuer')}>
                  <input
                    type="url"
                    value={value('issuer')}
                    onChange={set('issuer')}
                    spellCheck={false}
                    placeholder="https://login.microsoftonline.com/…/v2.0"
                    className={inputCls}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
                  <Field label={t('ssoClientId')}>
                    <input
                      value={value('clientId')}
                      onChange={set('clientId')}
                      spellCheck={false}
                      className={inputCls}
                    />
                  </Field>
                  <Field label={t('ssoClientSecret')}>
                    <input
                      type="password"
                      value={value('clientSecret')}
                      onChange={set('clientSecret')}
                      autoComplete="off"
                      className={inputCls}
                    />
                  </Field>
                </div>
              </>
            ) : (
              <>
                <Field label={r('ssoEntryPoint')}>
                  <input
                    type="url"
                    value={value('entryPoint')}
                    onChange={set('entryPoint')}
                    spellCheck={false}
                    placeholder="https://…/saml2"
                    className={inputCls}
                  />
                </Field>
                <Field label={r('ssoMetadata')}>
                  <textarea
                    value={value('metadata')}
                    onChange={set('metadata')}
                    rows={4}
                    spellCheck={false}
                    placeholder={
                      '<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" …>'
                    }
                    className={cn(
                      inputCls,
                      'h-auto resize-none py-2.5 font-mono text-[12px] leading-[1.5]',
                    )}
                  />
                </Field>
              </>
            ))}
          {setup && (
            <>
              <div>
                <div className="mb-1.5 text-[13px] font-medium">
                  {setup.protocol === 'oidc' ? r('ssoCallback') : t('ssoAcsUrl')}
                </div>
                <CopyField value={setup.redirectUrl} />
              </div>
              {setup.entityId && (
                <div>
                  <div className="mb-1.5 text-[13px] font-medium">{t('ssoEntityId')}</div>
                  <CopyField value={setup.entityId} />
                </div>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {setup?.dns && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-6 rounded-2xl bg-selected p-4">
              <div className="text-[13px] font-semibold">{r('ssoTxt')}</div>
              <div className="mt-3 space-y-2">
                <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-3 text-[12px] text-muted">
                  {r('ssoTxtName')}
                  <CopyField value={setup.dns.name} />
                </div>
                <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-3 text-[12px] text-muted">
                  {t('ssoDnsValue')}
                  <CopyField value={setup.dns.value} />
                </div>
              </div>
              <AnimatePresence>
                {miss && (
                  <motion.p
                    role="alert"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="mt-3 text-[13px] text-warning"
                  >
                    {r('ssoMiss')}
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {error && (
        <p role="alert" className="mt-4 text-[13px] leading-[1.5] text-destructive">
          {nb(error)}
        </p>
      )}

      <div className="mt-6 flex items-center justify-end gap-2 border-t border-line pt-5">
        {setup &&
          (asking ? (
            <>
              <Btn kind="quiet" className="h-10" onClick={() => setAsking(false)}>
                {t('cancel')}
              </Btn>
              <Btn kind="danger" busy={removing} onClick={remove}>
                {r('ssoRemove')}
              </Btn>
            </>
          ) : (
            <Btn kind="danger-ghost" className="mr-auto" onClick={() => setAsking(true)}>
              {t('remove')}
            </Btn>
          ))}
        {!asking && !setup && (
          <Btn kind="primary" disabled={!filled} busy={saving} onClick={save}>
            {t('save')}
          </Btn>
        )}
        {!asking && state === 'pending' && (
          <Btn kind="primary" busy={checking} onClick={verify}>
            {checking ? t('verifying') : r('verify')}
          </Btn>
        )}
      </div>
    </Card>
  );
}
