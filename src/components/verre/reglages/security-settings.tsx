'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import { useState, useTransition } from 'react';
import {
  changePasswordAction,
  disableTotpAction,
  enableTotpAction,
  regenerateBackupCodesAction,
  verifyTotpSetupAction,
} from '@/app/(app)/settings/actions';
import { toast } from '@/components/verre';
import { cn } from '@/lib/verre';
import { nb } from '@/lib/verre/nb';
import {
  Btn,
  Card,
  Check,
  CodeInput,
  CopyField,
  EASE,
  Field,
  H,
  inputCls,
  Pill,
  Sheet,
} from './bits';

/**
 * L'onglet Sécurité, dessin de la maquette du 02/12 : le mot de passe se change sur place ; la double authentification
 * s'active dans un panneau (mot de passe, code QR, code, codes de secours), se désactive sur place.
 */
export function SecuritySettings({ enabled }: { enabled: boolean }) {
  const t = useTranslations('security');
  const auth = useTranslations('auth');
  const r = useTranslations('reglages');
  const [on, setOn] = useState(enabled);
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [conf, setConf] = useState('');
  const [errors, setErrors] = useState<{ current?: string; password?: string; again?: string }>({});
  const [busy, startChanging] = useTransition();
  const [sheet, setSheet] = useState<null | 'activer' | 'codes'>(null);
  // une clé neuve à chaque ouverture : un mot de passe tapé, des codes montrés ne survivent pas à la fermeture
  const [session, setSession] = useState(0);
  const [asking, setAsking] = useState(false);
  const [offPassword, setOffPassword] = useState('');
  const [offError, setOffError] = useState('');
  const [turningOff, startTurningOff] = useTransition();
  const short = nw.length > 0 && nw.length < 8;
  const diff = conf.length > 0 && conf !== nw;
  const ok = cur.length > 0 && nw.length >= 8 && conf === nw;

  const change = () =>
    startChanging(async () => {
      setErrors({});
      const result = await changePasswordAction(cur, nw, conf).catch(() => ({
        error: t('wrongPassword'),
      }));
      if (!('error' in result)) {
        setCur('');
        setNw('');
        setConf('');
        toast.success(r('passwordChanged'));
        return;
      }
      if (result.error === auth('passwordLength')) setErrors({ password: result.error });
      else if (result.error === auth('passwordsMismatch')) setErrors({ again: result.error });
      else setErrors({ current: result.error });
    });

  const open = (mode: 'activer' | 'codes') => {
    setSession((n) => n + 1);
    setSheet(mode);
  };

  const turnOff = () =>
    startTurningOff(async () => {
      setOffError('');
      const result = await disableTotpAction(offPassword).catch(() => ({
        error: t('wrongPassword'),
      }));
      if ('error' in result) return setOffError(result.error);
      setOn(false);
      setAsking(false);
      setOffPassword('');
      toast.success(r('twoFactorOff'));
    });

  return (
    <div className="grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1">
      <Card i={0} className="p-6">
        <H>{t('passwordTitle')}</H>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) change();
          }}
        >
          <div className="mt-4 space-y-4">
            <Field label={t('currentPassword')} hint={errors.current && nb(errors.current)} bad>
              <input
                type="password"
                value={cur}
                onChange={(e) => setCur(e.target.value)}
                autoComplete="current-password"
                className={inputCls}
              />
            </Field>
            <Field
              label={t('newPassword')}
              hint={errors.password ? nb(errors.password) : r('passwordHint')}
              bad={short || Boolean(errors.password)}
            >
              <input
                type="password"
                value={nw}
                onChange={(e) => setNw(e.target.value)}
                autoComplete="new-password"
                maxLength={128}
                className={inputCls}
              />
            </Field>
            <Field
              label={r('confirm')}
              hint={errors.again ? nb(errors.again) : diff ? r('mismatch') : undefined}
              bad={diff || Boolean(errors.again)}
            >
              <input
                type="password"
                value={conf}
                onChange={(e) => setConf(e.target.value)}
                autoComplete="new-password"
                className={inputCls}
              />
            </Field>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-line pt-5">
            <span className="text-[13px] text-muted">{t('othersWillSignOut')}</span>
            <Btn type="submit" kind="primary" disabled={!ok} busy={busy}>
              {t('changePassword')}
            </Btn>
          </div>
        </form>
      </Card>

      <Card i={1} className="p-6">
        <H right={<Pill tone={on ? 'ok' : 'neutre'}>{on ? t('stateOn') : t('stateOff')}</Pill>}>
          {r('twoFactor')}
        </H>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <AnimatePresence mode="wait" initial={false}>
            {!on ? (
              <motion.div
                key="off"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <Btn kind="primary" onClick={() => open('activer')}>
                  {t('activate')}
                </Btn>
              </motion.div>
            ) : asking ? (
              <motion.form
                key="ask"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex w-full flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (offPassword) turnOff();
                }}
              >
                {/* le serveur redemande le mot de passe pour la couper : la maquette n'a pas ce champ */}
                <input
                  type="password"
                  // biome-ignore lint/a11y/noAutofocus: la question vient d'un clic, le curseur y va
                  autoFocus
                  value={offPassword}
                  onChange={(e) => setOffPassword(e.target.value)}
                  autoComplete="current-password"
                  aria-label={t('password')}
                  aria-invalid={offError ? true : undefined}
                  placeholder={t('password')}
                  className={cn(inputCls, 'min-w-[200px] flex-1')}
                />
                <Btn type="submit" kind="danger" disabled={!offPassword} busy={turningOff}>
                  {t('disable')}
                </Btn>
                <Btn
                  kind="quiet"
                  className="h-10"
                  onClick={() => {
                    setAsking(false);
                    setOffError('');
                    setOffPassword('');
                  }}
                >
                  {r('keepIt')}
                </Btn>
                {offError && (
                  <p role="alert" className="basis-full text-[12px] text-destructive">
                    {nb(offError)}
                  </p>
                )}
              </motion.form>
            ) : (
              <motion.div
                key="on"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex gap-2"
              >
                <Btn onClick={() => open('codes')}>{t('regenerate')}</Btn>
                <Btn kind="danger-ghost" onClick={() => setAsking(true)}>
                  {t('disable')}
                </Btn>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Card>

      <TwoFASheet
        key={session}
        mode={sheet}
        onClose={() => setSheet(null)}
        onDone={(m) => {
          setSheet(null);
          if (m === 'activer') {
            setOn(true);
            toast.success(r('twoFactorOn'));
          } else toast.success(r('codesRenewed'));
        }}
      />
    </div>
  );
}

/**
 * Activer la double authentification (le mot de passe, le vrai code QR et sa clé, le code de l'application, puis les
 * codes de secours, que Better Auth crée dès la première étape), ou de nouveaux codes de secours (le mot de passe,
 * puis les codes). Dès que le code QR ou des codes se montrent, ni Échap ni un clic dehors ne ferment.
 */
function TwoFASheet({
  mode,
  onClose,
  onDone,
}: {
  mode: null | 'activer' | 'codes';
  onClose: () => void;
  onDone: (m: 'activer' | 'codes') => void;
}) {
  const t = useTranslations('security');
  const s = useTranslations('settings');
  const r = useTranslations('reglages');
  // le mode reste le temps que le panneau se ferme
  const [last] = useState(mode);
  const [step, setStep] = useState(0);
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [uri, setUri] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();

  const run = (work: () => Promise<void>) =>
    start(async () => {
      setError('');
      try {
        await work();
      } catch {
        setError(t('enableFailed'));
      }
    });

  const askPassword = () =>
    run(async () => {
      if (last === 'codes') {
        const result = await regenerateBackupCodesAction(pw);
        if ('error' in result) return setError(result.error);
        setCodes(result.backupCodes);
        setStep(3);
        return;
      }
      const result = await enableTotpAction(pw);
      if ('error' in result) return setError(result.error);
      setUri(result.uri);
      setCodes(result.backupCodes);
      setStep(1);
    });

  const verify = () =>
    run(async () => {
      const result = await verifyTotpSetupAction(code);
      if ('error' in result) return setError(result.error);
      setStep(3);
    });

  const secret = uri ? new URL(uri).searchParams.get('secret') : null;

  return (
    <Sheet
      open={mode !== null}
      onOpenChange={(next) => !next && onClose()}
      title={last === 'codes' ? t('regenerate') : r('twoFactor')}
      locked={step > 0 || busy}
      busy={busy}
    >
      {last === 'activer' && (
        <div className="mb-7 flex gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-selected">
              <motion.span
                className="block h-full rounded-full bg-ink"
                initial={false}
                animate={{ width: step >= i ? '100%' : '0%' }}
                transition={{ duration: 0.4, ease: EASE }}
              />
            </span>
          ))}
        </div>
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ duration: 0.25, ease: EASE }}
        >
          {step === 0 && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (pw) askPassword();
              }}
            >
              <Field label={t('password')} hint={error && nb(error)} bad>
                <input
                  type="password"
                  // biome-ignore lint/a11y/noAutofocus: le seul champ de l'étape
                  autoFocus
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                  autoComplete="current-password"
                  className={inputCls}
                />
              </Field>
              <Btn type="submit" kind="primary" className="mt-6 w-full" disabled={!pw} busy={busy}>
                {t('continue')}
              </Btn>
            </form>
          )}
          {step === 1 && (
            <>
              <p className="text-[14px] leading-[1.55] text-muted">{r('scan')}</p>
              <div className="mt-5 flex justify-center">
                {/* le vrai code, sur blanc dans les deux thèmes : un téléphone le lit */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.5, ease: EASE }}
                >
                  <QRCodeSVG
                    value={uri}
                    size={188}
                    marginSize={2}
                    title={r('qrLabel')}
                    className="size-[188px] rounded-2xl border border-line bg-white"
                  />
                </motion.div>
              </div>
              <div className="mt-6 mb-2 text-[13px] font-medium">{r('orTypeKey')}</div>
              {secret && <CopyField value={secret} />}
              <Btn kind="primary" className="mt-6 w-full" onClick={() => setStep(2)}>
                {t('continue')}
              </Btn>
            </>
          )}
          {step === 2 && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (code.length === 6) verify();
              }}
            >
              <Field label={r('codeLabel')} hint={error && nb(error)} bad>
                <CodeInput value={code} onChange={setCode} autoFocus />
              </Field>
              <Btn
                type="submit"
                kind="primary"
                className="mt-6 w-full"
                disabled={code.length < 6}
                busy={busy}
              >
                {r('verify')}
              </Btn>
            </form>
          )}
          {step === 3 && (
            <>
              <p className="text-[14px] leading-[1.55] text-muted">{r('backupHelp')}</p>
              <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 rounded-2xl bg-selected p-5 font-mono text-[14px]">
                {codes.map((c, i) => (
                  <motion.span
                    key={c}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.05 + i * 0.03 }}
                  >
                    {c}
                  </motion.span>
                ))}
              </div>
              <div className="mt-4 flex gap-2">
                <Btn
                  className="h-10 flex-1"
                  onClick={() =>
                    navigator.clipboard?.writeText(codes.join('\n')).then(
                      () => setCopied(true),
                      () => {},
                    )
                  }
                >
                  {copied ? (
                    <>
                      <Check className="size-3.5" /> {r('copiedCodes')}
                    </>
                  ) : (
                    t('copyCodes')
                  )}
                </Btn>
                <Btn kind="primary" className="flex-1" onClick={() => last && onDone(last)}>
                  {last === 'activer' ? r('keptCodes') : s('done')}
                </Btn>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </Sheet>
  );
}
