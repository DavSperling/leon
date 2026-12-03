'use client';

import { ArrowUpRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from 'react';
import {
  connectAction,
  deleteConnectionAction,
  replaceKeyAction,
  setPausedAction,
  shareConnectionAction,
  syncNowAction,
} from '@/app/(app)/connections/actions';
import {
  Button,
  DoneMark,
  Field,
  Input,
  Notice,
  PanelClose,
  PanelNote,
  Select,
  SidePanel,
  Textarea,
  ToolLogo,
  toast,
} from '@/components/verre';
import { TextEffect } from '@/components/verre/motion';
import {
  type ActionResult,
  ADMIN_CONSENT_MESSAGE,
  ADMIN_CONSENT_MESSAGE_EN,
  canReconnect,
  canSyncNow,
  DEFAULT_SINCE,
  inputTypeFor,
  type OAuthNotice,
  type OAuthReturnPath,
  oauthStartPath,
  otherOwnersNote,
  panelMode,
  SINCE_VALUES,
  type SinceDays,
} from '@/lib/connection-form';
import { cn, formatDate, formatNumber, formatSince, nb } from '@/lib/verre';
import type { CatalogField, CatalogItem } from '@/server/connectors/catalog';
import type { ConnectionView } from '@/server/connectors/connections';
import { type GroupOption, usePartageLabel, usePartageOptions } from '../documents/partage';
import { CopyField, Segmented, Spinner } from './bits';
import { blockHeading, credentialText, scopeOf, troubleOf } from './model';
import { connState, stateDetail } from './parts';

/*
 * Le panneau d'un outil (la feuille de côté du kit, au dessin de la maquette du 02/12 : 460 px, sans pied, tous les
 * gestes dans le corps ; le pied ne sert plus qu'à confirmer une suppression) : brancher (bouton chez l'éditeur, ou clé), gérer chacune de ses
 * connexions (état, synchroniser, qui voit, pause, clé, reconnexion, suppression), réparer celle de la personne qui
 * est en panne, et dire « branché » sur place. Pause et suppression : créateur ou administrateur (`canManage`) ; clé et
 * reconnexion : créateur seul (`isCreator`) ; « Synchroniser maintenant » : tous. Les actions sont celles du serveur.
 */

const LINK =
  'inline-flex items-center gap-0.5 font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg';
const SMALL = 'text-label leading-[1.5] text-muted';
const DONE_MS = 2400;
// Les pièces de la maquette : le titre d'un bloc, le grand bouton d'encre, le bouton en contour, le champ.
const LABEL = 'mb-2.5 text-[13px] font-semibold';
const INK =
  'flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-medium text-on-ink transition-colors hover:bg-accent-hover disabled:cursor-wait';
const OUTLINE =
  'flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-sheet text-[14px] font-medium transition-colors hover:border-line-strong disabled:cursor-wait';
const FIELD =
  'w-full rounded-xl border border-line bg-sheet px-3.5 text-[13px] outline-none placeholder:text-muted focus:border-ink disabled:opacity-60';

const sinceOf = (value: FormDataEntryValue | null): SinceDays =>
  SINCE_VALUES.find((candidate) => candidate === value) ?? DEFAULT_SINCE;

function External({ href, children }: { href: string; children: ReactNode }) {
  const t = useTranslations('connections');
  return (
    <a href={href} target="_blank" rel="noreferrer" className={LINK}>
      {children}
      <ArrowUpRight aria-hidden="true" strokeWidth={1.8} className="size-3.5" />
      <span className="sr-only">{t('newTab')}</span>
    </a>
  );
}

function PeriodField({ disabled, panel }: { disabled?: boolean; panel?: boolean }) {
  const t = useTranslations('connections');
  const id = useId();
  const [since, setSince] = useState<SinceDays>(DEFAULT_SINCE);
  if (panel)
    return (
      <div>
        <h3 className={LABEL}>{t('periodLabel')}</h3>
        <input type="hidden" name="since" value={since} />
        <Segmented
          id={`since-${id}`}
          label={t('periodLabel')}
          value={since}
          onChange={setSince}
          disabled={disabled}
          options={SINCE_VALUES.map((v) => ({ v, label: t(`sinceShort.${v}`) }))}
        />
        <p className="mt-1.5 text-[12.5px] text-muted">{t('periodHelp')}</p>
      </div>
    );
  return (
    <Field label={t('periodLabel')} help={t('periodHelp')}>
      <Select
        name="since"
        options={SINCE_VALUES.map((value) => ({ value, label: t(`since.${value}`) }))}
        defaultValue={DEFAULT_SINCE}
        disabled={disabled}
      />
    </Field>
  );
}

// Un champ du formulaire d'un outil. Une clé n'est jamais préremplie ni réaffichée.
function FieldInput({
  field,
  disabled,
  first,
  panel,
  aside,
}: {
  field: CatalogField;
  disabled?: boolean;
  /** Le champ que le panneau vise à l'ouverture (une clé à ressaisir). */
  first?: boolean;
  /** Le dessin de la maquette : le nom en gras, `aside` à sa droite (« Où trouver la clé ? »). */
  panel?: boolean;
  aside?: ReactNode;
}) {
  const type = inputTypeFor(field);
  const id = useId();
  const common = {
    name: field.name,
    placeholder: field.placeholder,
    disabled,
    'data-autofocus': first ? '' : undefined,
  };
  if (panel && type !== 'select')
    return (
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-3 text-[13px] font-semibold">
          <label htmlFor={id}>{field.label}</label>
          {aside}
        </div>
        {type === 'textarea' ? (
          <textarea
            {...common}
            id={id}
            rows={3}
            spellCheck={false}
            className={cn(FIELD, 'py-2.5 font-mono')}
          />
        ) : (
          <input
            {...common}
            id={id}
            type={type}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className={cn(FIELD, 'h-11', field.kind === 'secret' && 'font-mono')}
          />
        )}
        {field.help && (
          <p className="mt-1.5 text-[12.5px] leading-[1.45] text-muted">{nb(field.help)}</p>
        )}
      </div>
    );
  return (
    <Field label={field.label} help={field.help}>
      {type === 'textarea' ? (
        <Textarea {...common} rows={3} spellCheck={false} />
      ) : type === 'select' ? (
        <Select
          name={field.name}
          options={field.options ?? []}
          defaultValue={field.options?.[0]?.value}
          disabled={disabled}
        />
      ) : (
        <Input {...common} type={type} autoComplete="off" autoCapitalize="off" spellCheck={false} />
      )}
    </Field>
  );
}

function Refusal({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-label font-medium text-destructive">
      {typeof children === 'string' ? nb(children) : children}
    </p>
  );
}

type KeyState = {
  pending: boolean;
  error: string | null;
  submit: (e: FormEvent<HTMLFormElement>) => void;
};

/** « Tester et brancher » / « Tester et remplacer » : rien n'est enregistré avant un test réussi ; la saisie s'efface après.
 *  `shared` : le formulaire OAuth voisin, qui porte déjà les champs communs (oauthPreFields) et la période. */
function useKeySubmit({
  entry,
  replaceId,
  shared,
  onSuccess,
  onPending,
}: {
  entry: CatalogItem;
  replaceId?: string;
  shared?: RefObject<HTMLFormElement | null>;
  onSuccess: (account: string) => void;
  /** Le test de la clé part ou finit : le panneau se verrouille pendant ce temps. */
  onPending?: (pending: boolean) => void;
}): KeyState {
  const t = useTranslations('connections');
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const common = shared?.current ? new FormData(shared.current) : null;
    const read = (name: string) => String(data.get(name) ?? common?.get(name) ?? '');
    const fields = keyFields(entry, replaceId, Boolean(shared));
    setError(null);
    startTransition(async () => {
      let outcome: ActionResult;
      try {
        outcome = replaceId
          ? await replaceKeyAction({
              id: replaceId,
              fields: Object.fromEntries(fields.map((x) => [x.name, read(x.name)])),
            })
          : await connectAction({
              provider: entry.id,
              fields: Object.fromEntries(entry.fields.map((x) => [x.name, read(x.name)])),
              since: sinceOf(common?.get('since') ?? data.get('since')),
            });
      } catch {
        outcome = { error: t('syncUnavailable') };
      }
      if ('error' in outcome) {
        setError(outcome.error);
        // une erreur ramène au premier champ secret, à corriger (une fois l'envoi fini : avant, le champ est grisé)
        const bad = fields.find((x) => x.kind === 'secret') ?? fields[0];
        refocus.current = form.querySelector<HTMLElement>(`[name="${bad?.name}"]`);
        return;
      }
      form.reset();
      onSuccess(outcome.account);
    });
  };
  const refocus = useRef<HTMLElement | null>(null);
  // le retour à « fini » passe aussi par le démontage (un changement de vue pendant le test ne laisse pas le verrou)
  useEffect(() => {
    if (!pending) return;
    onPending?.(true);
    return () => onPending?.(false);
  }, [pending, onPending]);
  useEffect(() => {
    if (pending || !refocus.current) return;
    refocus.current.focus();
    refocus.current = null;
  }, [pending]);
  return { pending, error, submit };
}

const keyFields = (entry: CatalogItem, replaceId?: string, shared?: boolean) =>
  replaceId
    ? entry.fields.filter((x) => x.kind === 'secret')
    : entry.fields.filter((x) => !shared || !entry.oauthPreFields.includes(x.name));

/** Les champs d'une clé, l'aide « où la trouver », la période pour un ajout ; le bouton vient de l'appelant (dans le
 *  formulaire, ou au pied du panneau avec `form={id}`). */
function KeyFields({
  entry,
  id,
  replaceId,
  shared,
  state,
  autofocus,
  panel,
  children,
}: {
  entry: CatalogItem;
  id?: string;
  replaceId?: string;
  shared?: boolean;
  state: KeyState;
  autofocus?: boolean;
  /** Le dessin de la maquette : la période en segments d'abord, l'aide de la clé repliée sous « Où trouver la clé ? ». */
  panel?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('connections');
  const [help, setHelp] = useState(false);
  if (panel) {
    const fields = keyFields(entry, replaceId, shared);
    const helpAt = fields.findIndex((x) => x.kind === 'secret');
    return (
      <form id={id} onSubmit={state.submit} noValidate className="grid gap-6">
        {!replaceId && !shared && <PeriodField panel disabled={state.pending} />}
        {fields.map((x, i) => (
          <div key={x.name}>
            <FieldInput
              field={x}
              panel
              disabled={state.pending}
              first={autofocus && i === 0}
              aside={
                i === Math.max(helpAt, 0) && entry.keyHelp ? (
                  <button
                    type="button"
                    aria-expanded={help}
                    onClick={() => setHelp((h) => !h)}
                    className="font-medium text-muted underline decoration-line-strong underline-offset-4 hover:text-fg"
                  >
                    {t('whereKeyAsk')}
                  </button>
                ) : undefined
              }
            />
            {i === Math.max(helpAt, 0) && entry.keyHelp && (
              <AnimatePresence initial={false}>
                {help && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <p className="mt-3 rounded-xl bg-selected px-4 py-3 text-[13px] leading-[1.5] text-muted">
                      {nb(entry.keyHelp)} <External href={entry.docsUrl}>{t('whereKey')}</External>
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </div>
        ))}
        {state.error && <Refusal>{state.error}</Refusal>}
        {children}
      </form>
    );
  }
  return (
    <form id={id} onSubmit={state.submit} noValidate className="grid gap-3.5">
      {keyFields(entry, replaceId, shared).map((x, i) => (
        <FieldInput key={x.name} field={x} disabled={state.pending} first={autofocus && i === 0} />
      ))}
      {!replaceId && !shared && <PeriodField disabled={state.pending} />}
      {entry.keyHelp && (
        <PanelNote>
          {nb(entry.keyHelp)} <External href={entry.docsUrl}>{t('whereKey')}</External>
        </PanelNote>
      )}
      {state.error && <Refusal>{state.error}</Refusal>}
      {children}
    </form>
  );
}

// « Se connecter avec … » : une navigation vers l'éditeur (formulaire POST), pas une action serveur.
// Les champs non secrets et la période partent avec ; les jetons, eux, ne passent jamais ici.
function OAuthFields({
  entry,
  id,
  ref,
  returnTo,
  onLeave,
  panel,
  children,
}: {
  entry: CatalogItem;
  id?: string;
  ref: RefObject<HTMLFormElement | null>;
  returnTo?: OAuthReturnPath;
  onLeave: () => void;
  panel?: boolean;
  children?: ReactNode;
}) {
  return (
    <form
      id={id}
      ref={ref}
      method="post"
      action={oauthStartPath(entry.id)}
      onSubmit={onLeave}
      className={panel ? 'grid gap-6' : 'grid gap-3.5'}
    >
      {returnTo && <input type="hidden" name="retour" value={returnTo} />}
      {entry.fields
        .filter((x) => entry.oauthPreFields.includes(x.name))
        .map((x) => (
          <FieldInput key={x.name} field={x} panel={panel} />
        ))}
      <PeriodField panel={panel} />
      {entry.oauthHelp && <PanelNote>{nb(entry.oauthHelp)}</PanelNote>}
      {children}
    </form>
  );
}

/** Le départ chez l'éditeur prend une seconde (Pipedream crée d'abord un lien) : le bouton le dit. Un retour arrière
 *  peut rendre la page gardée en mémoire par le navigateur, bouton compris : `pageshow` le remet à zéro. */
function useLeaving() {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const reset = () => setLeaving(false);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  return [leaving, () => setLeaving(true)] as const;
}

function AdminConsentLine({ url }: { url: string }) {
  const t = useTranslations('connections');
  const en = useLocale() === 'en';
  return (
    <p className={SMALL}>
      {nb(en ? ADMIN_CONSENT_MESSAGE_EN : ADMIN_CONSENT_MESSAGE)}{' '}
      <External href={url}>{t('adminConsent')}</External>
    </p>
  );
}

/** « ou coller une clé » : le volet de la clé, sous le bouton de l'éditeur. */
function PasteKey({
  entry,
  shared,
  onAdded,
  onPending,
  panel,
}: {
  entry: CatalogItem;
  shared: RefObject<HTMLFormElement | null>;
  onAdded: (account: string) => void;
  onPending?: (pending: boolean) => void;
  panel?: boolean;
}) {
  const t = useTranslations('connections');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const state = useKeySubmit({ entry, shared, onSuccess: onAdded, onPending });
  useEffect(() => {
    if (open) box.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, [open]);
  return (
    <div className={panel ? 'grid justify-items-center gap-4' : 'grid gap-3.5'}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(LINK, 'w-fit text-ui')}
      >
        {t('pasteKey')}
      </button>
      {open && (
        <div
          ref={box}
          className={
            panel
              ? 'w-full rounded-2xl border border-line p-4'
              : 'rounded-card border border-line p-4'
          }
        >
          {/* un seul bouton d'encre par vue : celui de l'éditeur ; le test de la clé est en contour */}
          <KeyFields entry={entry} shared state={state} panel={panel}>
            {panel ? (
              <button type="submit" disabled={state.pending} className={OUTLINE}>
                {state.pending && <Spinner className="size-3.5" />}
                {state.pending ? t('testPending') : t('testConnect')}
              </button>
            ) : (
              <Button
                type="submit"
                size="sm"
                className="w-fit"
                loading={state.pending}
                loadingLabel={t('testPending')}
              >
                {t('testConnect')}
              </Button>
            )}
          </KeyFields>
        </div>
      )}
    </div>
  );
}

/** Le grand bouton d'encre du panneau : le logo de l'outil sur sa pastille, puis la roue et « Ouverture… » quand il part. */
function BigButton({
  children,
  pending,
  pendingLabel,
  logo,
  ref,
  ...props
}: Omit<ComponentProps<'button'>, 'children'> & {
  children: string;
  pending: boolean;
  pendingLabel: string;
  logo?: string;
  ref?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      ref={ref}
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className="relative flex h-13 w-full items-center justify-center overflow-hidden rounded-2xl bg-ink text-[15px] font-medium text-on-ink transition-[background-color,scale] hover:bg-accent-hover active:scale-[0.98] disabled:cursor-wait"
      {...props}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={pending ? 'o' : 'i'}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className="flex items-center gap-3"
        >
          {pending ? (
            <Spinner />
          ) : (
            logo && (
              <span className="flex size-6 items-center justify-center rounded-md bg-white">
                <ToolLogo kind={logo} size={16} />
              </span>
            )
          )}
          {pending ? pendingLabel : children}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/** Le bouton d'abord, la clé en secours (« ou coller une clé ») ; la clé seule quand l'appli n'est pas configurée.
 *  Les boutons sont dans le formulaire : la file de l'onboarding s'en sert hors du panneau. */
export function AddConnection({
  entry,
  onAdded,
  returnTo,
}: {
  entry: CatalogItem;
  onAdded: () => void;
  returnTo?: OAuthReturnPath;
}) {
  const t = useTranslations('connections');
  const mode = panelMode(entry);
  const oauthForm = useRef<HTMLFormElement>(null);
  const [leaving, leave] = useLeaving();
  const keyState = useKeySubmit({ entry, onSuccess: onAdded });
  if (mode === 'none')
    return <p className={SMALL}>{nb(t('unconfiguredApp', { provider: entry.label }))}</p>;
  if (mode === 'key')
    return (
      <KeyFields entry={entry} state={keyState}>
        <Button
          type="submit"
          variant="primary"
          className="w-fit"
          loading={keyState.pending}
          loadingLabel={t('testPending')}
        >
          {t('testConnect')}
        </Button>
      </KeyFields>
    );
  return (
    <div className="grid gap-5">
      <OAuthFields entry={entry} ref={oauthForm} returnTo={returnTo} onLeave={leave}>
        <Button
          type="submit"
          variant="primary"
          className="w-fit"
          loading={leaving}
          loadingLabel={t('opening', { provider: entry.label })}
          data-autofocus
        >
          {t('connectWith', { provider: entry.label })}
        </Button>
      </OAuthFields>
      {mode === 'oauth+key' && <PasteKey entry={entry} shared={oauthForm} onAdded={onAdded} />}
      {entry.adminConsentUrl && <AdminConsentLine url={entry.adminConsentUrl} />}
    </div>
  );
}

/** Qui voit ce qu'une connexion relève, dit en mots : « Équipe », « Vous et vos managers », « Ana et ses managers », un groupe. */
function useScopeWord(groups: GroupOption[]) {
  const t = useTranslations('connections');
  const label = usePartageLabel(groups);
  return (c: Pick<ConnectionView, 'isCreator' | 'createdBy'>, scope: string) =>
    scope === 'equipe'
      ? t('team')
      : scope === 'membres'
        ? t('members')
        : scope === 'moi'
          ? c.isCreator
            ? t('onlyYou')
            : t('onlyName', { name: c.createdBy.name })
          : label(scope);
}

/** Le créateur change qui voit ce que sa connexion relève, en segments (vous et vos managers, toute l'équipe, un
 *  groupe : lequel, dans une liste, s'il y en a plusieurs) : enregistré tout de suite, « Enregistré » dit sur place. */
function ShareField({
  c,
  value,
  groups,
}: {
  c: ConnectionView;
  value: string;
  groups: GroupOption[];
}) {
  const t = useTranslations('connections');
  const d = useTranslations('documents');
  const options = usePartageOptions(groups).filter(
    (o) => o.value !== 'equipe' && o.value !== 'moi',
  );
  const [current, setCurrent] = useState(value);
  const [picking, setPicking] = useState(false);
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<'saved' | 'failed' | null>(null);
  useEffect(() => {
    if (said !== 'saved') return;
    const id = setTimeout(() => setSaid(null), DONE_MS);
    return () => clearTimeout(id);
  }, [said]);
  const change = (partage: string) =>
    startTransition(async () => {
      try {
        const { ok } = await shareConnectionAction(c.id, partage);
        setSaid(ok ? 'saved' : 'failed');
        if (ok) {
          setCurrent(partage);
          setPicking(false);
        }
      } catch {
        setSaid('failed');
      }
    });
  const kind = current === 'moi' || current === 'equipe' ? current : 'groupe';
  const group = kind === 'groupe' || picking;
  return (
    <div className="grid gap-2">
      <Segmented
        id={`share-${c.id}`}
        label={d('shareLabel', { title: c.label })}
        value={picking ? 'groupe' : kind}
        disabled={pending}
        onChange={(v) =>
          v !== 'groupe'
            ? change(v)
            : options.length === 1
              ? change(options[0]?.value ?? '')
              : setPicking(true)
        }
        options={[
          { v: 'moi', label: t('onlyYou') },
          { v: 'equipe', label: d('shareTeam') },
          ...(options.length > 0 ? [{ v: 'groupe' as const, label: d('shareGroup') }] : []),
        ]}
      />
      {group && options.length > 1 && (
        <Select
          aria-label={d('shareGroup')}
          value={options.some((o) => o.value === current) ? current : undefined}
          placeholder={d('shareGroup')}
          onValueChange={change}
          disabled={pending}
          options={options}
          className="h-auto min-h-9 py-1.5 max-shell:h-auto max-shell:min-h-11"
        />
      )}
      <span aria-live="polite" className="text-label">
        {said === 'saved' && <DoneMark>{t('saved')}</DoneMark>}
      </span>
      {said === 'failed' && <Refusal>{d('shareFailed')}</Refusal>}
    </div>
  );
}

/** Une connexion dans le panneau, dessin de la maquette : la panne et sa réparation dans un encart rouge, le tableau de
 *  ce qu'elle est, qui la voit (en segments, pour son créateur), puis ses gestes en boutons (synchroniser, pause,
 *  clé ou reconnexion, dépôts de GitHub), et « Supprimer la connexion » en bas. `repair` : la connexion en panne de la
 *  personne, réparée dans l'encart (sa clé s'y saisit). */
function ConnectionBlock({
  c,
  entry,
  now,
  groups,
  canConnect,
  repair,
  repairKey,
  heading,
  returnTo,
  mayChooseRepos,
  leaving,
  onLeave,
  onAskDelete,
  onPending,
  focusMe,
  consent,
  another,
}: {
  focusMe?: boolean;
  c: ConnectionView;
  entry: CatalogItem;
  now: Date;
  groups?: GroupOption[];
  canConnect: boolean;
  repair: boolean;
  repairKey: KeyState;
  /** Plusieurs comptes : le titre du bloc (blockHeading). */
  heading?: string;
  returnTo?: OAuthReturnPath;
  mayChooseRepos?: boolean;
  /** Le départ chez l'éditeur pour reconnecter : le bouton le dit. */
  leaving: boolean;
  onLeave: () => void;
  onAskDelete: () => void;
  onPending: (pending: boolean) => void;
  /** L'accord de l'administrateur (Microsoft), avant les gestes. */
  consent?: ReactNode;
  /** « Brancher un autre compte », sur toute la largeur, après les gestes. */
  another?: ReactNode;
}) {
  const t = useTranslations('connections');
  const locale = useLocale();
  const scopeWord = useScopeWord(groups ?? []);
  const github = c.provider === 'github';
  const scope = scopeOf(c, entry.privateRaw, entry.memberAccess);
  const oauth = canReconnect(c);
  const trouble = troubleOf(c);
  const paused = c.status === 'paused';
  const [replacing, setReplacing] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [busy, startBusy] = useTransition();
  const [doing, setDoing] = useState<'sync' | 'pause' | null>(null);
  const [said, setSaid] = useState<'synced' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const replaceState = useKeySubmit({
    entry,
    replaceId: c.id,
    onSuccess: () => {
      setReplacing(false);
      setReplaced(true);
    },
    onPending,
  });
  useEffect(() => {
    if (!replaced && !said) return;
    const id = setTimeout(() => {
      setReplaced(false);
      setSaid(null);
    }, DONE_MS);
    return () => clearTimeout(id);
  }, [replaced, said]);
  const run = (
    what: 'sync' | 'pause',
    action: () => Promise<{ ok: boolean }>,
    failed: string,
    done?: 'synced',
  ) => {
    setDoing(what);
    startBusy(async () => {
      setError(null);
      try {
        const { ok } = await action();
        if (!ok) setError(failed);
        else if (done) setSaid(done);
      } catch {
        setError(t('syncUnavailable'));
      }
    });
  };
  const mayKey = c.isCreator && canConnect && !c.creatorLeft;
  const state = connState(c);
  // la raison, écrite par Leon (« Intercom rejected the key ») ou « Ana n'est plus membre »
  const reason = trouble
    ? ((trouble === 'stopped' ? stateDetail(c, now, locale) : c.lastError) ??
      t(trouble === 'stopped' ? 'statusStopped' : trouble))
    : null;
  const rows: [string, ReactNode][] = [
    [
      t('stateRow'),
      <span key="s" className="flex items-center justify-end gap-2">
        <span
          aria-hidden="true"
          className={cn(
            'size-2 rounded-full',
            state.tone === 'success'
              ? 'bg-f2'
              : state.tone === 'muted'
                ? 'bg-line-strong'
                : 'bg-destructive',
          )}
        />
        {t(state.word)}
      </span>,
    ],
    [t('account'), nb(c.label)],
    [t('visibleTo'), scopeWord(c, scope)],
    [t('connectedBy'), `${c.createdBy.name} · ${formatDate(c.createdAt, locale)}`],
    [t('syncedRow'), c.lastSyncAt ? formatSince(c.lastSyncAt, now, locale) : t('firstSync')],
    [t('itemsSaved'), c.itemsSynced ? formatNumber(c.itemsSynced, locale) : t('noneYet')],
    [t('access'), credentialText(c, locale)],
  ];
  const canSync = canSyncNow(c) && trouble !== 'disconnected' && !paused;
  const acts = [
    canSync && (
      <button
        key="sync"
        type="button"
        className={INK}
        disabled={busy && doing === 'sync'}
        onClick={() => run('sync', () => syncNowAction(c.id), t('syncFailed'), 'synced')}
      >
        {busy && doing === 'sync' && <Spinner className="size-3.5" />}
        {said ? t('syncRequestedShort') : busy && doing === 'sync' ? t('requesting') : t('syncNow')}
      </button>
    ),
    c.canManage && (
      <button
        key="pause"
        type="button"
        className={OUTLINE}
        disabled={busy && doing === 'pause'}
        onClick={() => run('pause', () => setPausedAction(c.id, !paused), t('connectionMissing'))}
      >
        {busy && doing === 'pause' && <Spinner className="size-3.5" />}
        {paused ? t('resume') : t('pause')}
      </button>
    ),
    mayKey &&
      !repair &&
      (oauth ? (
        entry.oauthReady && (
          // « Reconnecter » refait le déroulé chez l'éditeur et remplace les jetons de la même connexion
          <form
            key="reconnect"
            method="post"
            action={oauthStartPath(c.provider)}
            onSubmit={onLeave}
          >
            <input type="hidden" name="reconnect" value={c.id} />
            {returnTo && <input type="hidden" name="retour" value={returnTo} />}
            <button type="submit" className={OUTLINE} disabled={leaving}>
              {leaving && <Spinner className="size-3.5" />}
              {t('reconnect')}
            </button>
          </form>
        )
      ) : (
        <button
          key="key"
          type="button"
          className={OUTLINE}
          aria-expanded={replacing}
          onClick={() => setReplacing((o) => !o)}
        >
          {t('replaceKey')}
        </button>
      )),
    github && mayChooseRepos && (
      <Link key="repos" href="/settings#equipe" className={OUTLINE}>
        {t('chooseRepos')}
      </Link>
    ),
  ].filter(Boolean);
  return (
    <div>
      {/* plusieurs comptes portent souvent le même nom : chaque bloc dit d'abord qui l'a branché */}
      {heading && (
        <h3 className="mb-3 text-lead font-semibold [overflow-wrap:anywhere]">{nb(heading)}</h3>
      )}
      {trouble && reason && (
        <div className="mb-6 rounded-2xl bg-destructive-soft p-4">
          <p className="text-[14px] leading-[1.5] text-destructive">{nb(reason)}</p>
          {trouble !== 'stopped' && !c.isCreator && (
            <p className={cn(SMALL, 'mt-2')}>{nb(t('onlyCreator', { name: c.createdBy.name }))}</p>
          )}
          {repair &&
            (oauth ? (
              entry.oauthReady ? (
                <form
                  method="post"
                  action={oauthStartPath(c.provider)}
                  onSubmit={onLeave}
                  className="mt-3"
                >
                  <input type="hidden" name="reconnect" value={c.id} />
                  {returnTo && <input type="hidden" name="retour" value={returnTo} />}
                  <button
                    type="submit"
                    data-autofocus=""
                    disabled={leaving}
                    className="flex h-10 w-full items-center justify-center gap-2.5 rounded-xl bg-destructive text-[14px] font-medium text-on-ink disabled:cursor-wait"
                  >
                    {leaving && <Spinner className="size-3.5" />}
                    {leaving
                      ? t('opening', { provider: entry.label })
                      : t('reconnectTool', { provider: entry.label })}
                  </button>
                </form>
              ) : (
                <p className={cn(SMALL, 'mt-2')}>{nb(t('appGone', { provider: entry.label }))}</p>
              )
            ) : (
              <div className="mt-4">
                <KeyFields
                  entry={entry}
                  id="repair-key"
                  replaceId={c.id}
                  state={repairKey}
                  autofocus
                  panel
                >
                  <button
                    type="submit"
                    disabled={repairKey.pending}
                    className="flex h-10 w-full items-center justify-center gap-2.5 rounded-xl bg-destructive text-[14px] font-medium text-on-ink disabled:cursor-wait"
                  >
                    {repairKey.pending && <Spinner className="size-3.5" />}
                    {repairKey.pending ? t('testPending') : t('testReplace')}
                  </button>
                  <p className={SMALL}>{t('keyNote')}</p>
                </KeyFields>
              </div>
            ))}
        </div>
      )}
      <dl
        tabIndex={focusMe ? -1 : undefined}
        data-autofocus={focusMe ? '' : undefined}
        className="divide-y divide-line rounded-2xl border border-line bg-sheet outline-none"
      >
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 px-4 py-3 text-[14px]">
            <dt className="shrink-0 text-muted">{k}</dt>
            {/* la valeur passe à la ligne plutôt que d'être coupée (qui lit, une date) ; sans tabular-nums, qui écarte
                les dates écrites */}
            <dd className="min-w-0 text-right font-medium break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {(github || entry.memberAccess) && (
        <p className={cn(SMALL, 'mt-2')}>{nb(t(github ? 'githubScope' : 'membersScope'))}</p>
      )}
      {c.isCreator && !github && !entry.memberAccess && groups && (
        <div className="mt-6">
          <h3 className={LABEL}>{t('visibleTo')}</h3>
          <ShareField c={c} value={scope} groups={groups} />
        </div>
      )}
      {consent}
      {(acts.length > 0 || another) && (
        <div className="mt-6 grid grid-cols-2 gap-2">
          {acts}
          {another}
        </div>
      )}
      <span role="status" className="sr-only">
        {said ? t('syncRequestedShort') : ''}
      </span>
      {error && (
        <div className="mt-2">
          <Refusal>{error}</Refusal>
        </div>
      )}
      {replaced && (
        <p role="status" className="mt-2 text-label">
          <DoneMark>{t('keyReplaced')}</DoneMark>
        </p>
      )}
      {replacing && mayKey && (
        <div className="mt-3 rounded-2xl border border-line p-4">
          <KeyFields entry={entry} replaceId={c.id} state={replaceState} panel>
            <button type="submit" disabled={replaceState.pending} className={OUTLINE}>
              {replaceState.pending && <Spinner className="size-3.5" />}
              {replaceState.pending ? t('testPending') : t('testReplace')}
            </button>
          </KeyFields>
        </div>
      )}
      {c.canManage && (
        <div className="mt-8 border-t border-line pt-5">
          <button
            type="button"
            onClick={onAskDelete}
            className="text-[14px] font-medium text-destructive hover:underline"
          >
            {t('deleteConnection')}
          </button>
        </div>
      )}
    </div>
  );
}

type View = 'connect' | 'manage' | 'done' | 'redone';

export type ToolDialogProps = {
  entry: CatalogItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Appelé quand le panneau s'est fermé sans pouvoir rendre le focus (ce qui l'a ouvert a disparu) : event.preventDefault() puis votre focus. */
  onCloseAutoFocus?: (e: Event) => void;
  /** Les connexions de cet outil. */
  conns: ConnectionView[];
  viewerId: string;
  now: Date;
  canConnect: boolean;
  /** Change à chaque ouverture : l'état du panneau repart de zéro. */
  session: number;
  /** La page où le retour de l'éditeur revient (le formulaire poste `retour`) ; absente : Connexions. */
  returnTo?: OAuthReturnPath;
  /** Les groupes de l'organisation : avec eux, le créateur choisit qui voit ce qu'une connexion relève. */
  groups?: GroupOption[];
  /** Le retour de l'éditeur pour cet outil (`?erreur=…&outil=`), dit en tête du panneau. */
  notice?: OAuthNotice | null;
  /** Le lien d'accord de l'administrateur, quand le retour le demande (Outlook). */
  consentUrl?: string | null;
  /** Ouvert au retour d'un branchement réussi (`?branche=`) : « … est branché ». */
  justConnected?: boolean;
  /** Propriétaire ou administrateur : GitHub mène au choix des dépôts d'équipe (Réglages). */
  mayChooseRepos?: boolean;
};

export function ToolDialog(props: ToolDialogProps) {
  const { open, onCloseAutoFocus } = props;
  // Le panneau rend le focus à ce qui l'a ouvert ; si ce n'est plus là (la tuile est devenue une carte), l'écran choisit.
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open && onCloseAutoFocus) {
      const id = setTimeout(() => {
        const a = document.activeElement;
        if (!a || a === document.body) onCloseAutoFocus(new Event('closeautofocus'));
      }, 320);
      was.current = open;
      return () => clearTimeout(id);
    }
    was.current = open;
  }, [open, onCloseAutoFocus]);
  if (!props.entry) return null;
  return <ToolPanel key={`${props.entry.id}-${props.session}`} {...props} entry={props.entry} />;
}

function ToolPanel({
  entry,
  open,
  onOpenChange,
  conns,
  viewerId,
  now,
  canConnect,
  returnTo,
  groups,
  notice,
  consentUrl,
  justConnected,
  mayChooseRepos,
}: ToolDialogProps & { entry: CatalogItem }) {
  const t = useTranslations('connections');
  const common = useTranslations('common');
  const locale = useLocale();
  const mode = panelMode(entry);
  const [view, setView] = useState<View>(
    justConnected ? 'done' : conns.length === 0 ? 'connect' : 'manage',
  );
  const [asking, setAsking] = useState<ConnectionView | null>(null);
  const [deleting, startDelete] = useTransition();
  const [leaving, leave] = useLeaving();
  const oauthForm = useRef<HTMLFormElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  // une clé en cours de test (coller une clé, remplacer une clé) : le panneau ne se ferme pas avant la réponse
  const [testing, setTesting] = useState(false);
  const connectKey = useKeySubmit({ entry, onSuccess: () => setView('done') });
  // la connexion en panne de la personne : l'encart rouge de son bloc la reconnecte
  const repairTarget = canConnect
    ? conns.find((c) => c.isCreator && !c.creatorLeft && c.status === 'error')
    : undefined;
  const repairOauth = repairTarget ? canReconnect(repairTarget) : false;
  const repairKey = useKeySubmit({
    entry,
    replaceId: repairTarget?.id,
    onSuccess: () => setView(repairTarget?.status === 'paused' ? 'manage' : 'redone'),
  });
  const shownNotice = notice && notice.tool === entry.id && !justConnected ? notice : null;
  const github = entry.id === 'github';
  const others = otherOwnersNote(conns, viewerId, locale);

  // Le focus d'ouverture : sans champ à remplir avant, « Se connecter avec … » (le panneau viserait la période) ;
  // une clé à ressaisir, son champ (le panneau viserait « Qui voit »). Le panneau se monte une image plus tard
  // (portail) et pose d'abord son propre focus : on attend qu'il soit là, puis on le déplace.
  const lateFocus =
    view === 'connect' &&
    canConnect &&
    mode.startsWith('oauth') &&
    entry.oauthPreFields.length === 0
      ? 'continue'
      : view === 'manage' && repairTarget && !repairOauth
        ? 'repair'
        : null;
  useEffect(() => {
    if (!lateFocus) return;
    let id = 0;
    let seen = 0;
    let tries = 0;
    const go = () => {
      const el =
        lateFocus === 'continue'
          ? continueRef.current
          : document.querySelector<HTMLElement>('#repair-key :is(input, textarea)');
      if (el && ++seen > 2) el.focus();
      else if (++tries < 60) id = requestAnimationFrame(go);
    };
    id = requestAnimationFrame(go);
    return () => cancelAnimationFrame(id);
  }, [lateFocus]);

  const remove = (c: ConnectionView) =>
    startDelete(async () => {
      let ok = false;
      try {
        ok = (await deleteConnectionAction(c.id)).ok;
      } catch {
        toast.error(t('syncUnavailable'));
        return;
      }
      setAsking(null);
      if (!ok) {
        toast.error(t('connectionMissing'));
        return;
      }
      toast.success(t('connectionDeleted'));
      if (conns.length <= 1) onOpenChange(false);
    });

  // Qui verra ce qu'un nouveau branchement relève : le choix de l'outil (il se change ensuite, dans « Visible par »).
  const who = entry.memberAccess
    ? t('members')
    : github || !entry.privateRaw
      ? t('team')
      : t('onlyYou');
  const notNow =
    conns.length > 0 ? (
      <button
        type="button"
        onClick={() => setView('manage')}
        className="mx-auto mt-6 block text-[14px] font-medium text-muted hover:text-fg"
      >
        {t('notNow')}
      </button>
    ) : null;

  let body: ReactNode;

  if (view === 'done' || view === 'redone') {
    body = (
      <>
        <div role="status" className="flex flex-col items-center pt-6 text-center">
          <motion.span
            initial={{ scale: 0, rotate: -30 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 20 }}
            className="flex size-16 items-center justify-center rounded-full bg-success-soft text-success"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="size-7"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.span>
          <TextEffect
            as="h3"
            per="word"
            preset="fade-in-blur"
            delay={0.15}
            className="mt-5 text-[24px] font-semibold tracking-[-0.02em]"
          >
            {t(view === 'done' ? 'connectedDone' : 'reconnectedDone', { provider: entry.label })}
          </TextEffect>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
            className="mt-2 text-[15px] text-muted"
          >
            {t(view === 'done' ? 'firstSyncSoon' : 'nextSyncSoon')}
          </motion.p>
        </div>
        <dl className="mt-8 rounded-2xl border border-line bg-sheet px-4 py-3 text-[14px]">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">{t('visibleTo')}</dt>
            <dd className="font-medium">{who}</dd>
          </div>
          {(github || entry.memberAccess) && (
            <dd className={cn(SMALL, 'mt-1.5')}>
              {nb(t(github ? 'githubScope' : 'membersScope'))}
            </dd>
          )}
        </dl>
        <div className="mt-6 grid gap-2">
          <PanelClose asChild>
            <button type="button" className={INK}>
              {common('done')}
            </button>
          </PanelClose>
          {conns.length > 0 && (
            <button type="button" className={OUTLINE} onClick={() => setView('manage')}>
              {t('manage')}
            </button>
          )}
        </div>
      </>
    );
  } else if (view === 'connect') {
    body = (
      <div>
        {(shownNotice || entry.warning) && (
          <div className="mb-6 grid gap-3">
            {shownNotice && <ReturnLine notice={shownNotice} consentUrl={consentUrl ?? null} />}
            {entry.warning && <Notice tone="warning">{nb(entry.warning)}</Notice>}
          </div>
        )}
        <p className="text-[15px] leading-[1.55] text-muted">{t('connectIntro')}</p>
        <div className="mt-7">
          <h3 className={LABEL}>{t('whoWillSee')}</h3>
          <p className="text-[15px] font-medium">{who}</p>
          <p className="mt-1 text-[13px] leading-[1.5] text-muted">
            {nb(
              entry.memberAccess
                ? t('membersScope')
                : github
                  ? t('githubScope')
                  : `${entry.privateRaw ? t('privateTool') : t('sharedTool')} ${t('changeLater')}`,
            )}
          </p>
        </div>
        <div className="mt-6">
          {!canConnect ? (
            <PanelNote>{nb(t('connectorsUnavailable'))}</PanelNote>
          ) : mode === 'none' ? (
            <PanelNote>{nb(t('unconfiguredApp', { provider: entry.label }))}</PanelNote>
          ) : mode === 'key' ? (
            <KeyFields entry={entry} id="connect-key" state={connectKey} panel>
              <div className="mt-1">
                <BigButton pending={connectKey.pending} pendingLabel={t('testPending')}>
                  {t('testConnect')}
                </BigButton>
                <p className="mt-3 text-center text-[13px] text-muted">{t('keyNote')}</p>
              </div>
            </KeyFields>
          ) : (
            <div className="grid gap-6">
              <OAuthFields
                entry={entry}
                id="oauth-form"
                ref={oauthForm}
                returnTo={returnTo}
                onLeave={leave}
                panel
              >
                <div className="mt-3">
                  <BigButton
                    ref={continueRef}
                    logo={entry.id}
                    pending={leaving}
                    pendingLabel={t('opening', { provider: entry.label })}
                  >
                    {t('connectWith', { provider: entry.label })}
                  </BigButton>
                  <p className="mt-3 text-center text-[13px] text-muted">{t('passwordNote')}</p>
                </div>
              </OAuthFields>
              {mode === 'oauth+key' && (
                <PasteKey
                  entry={entry}
                  shared={oauthForm}
                  onAdded={() => setView('done')}
                  onPending={setTesting}
                  panel
                />
              )}
            </div>
          )}
        </div>
        {(canConnect && others) ||
        (canConnect && mode !== 'key' && entry.adminConsentUrl && !shownNotice?.adminConsent) ||
        !entry.triedForReal ? (
          <div className="mt-6 grid gap-2">
            {canConnect && others && (
              <p className={SMALL}>{nb(`${others} ${t('duplicateWarning')}`)}</p>
            )}
            {canConnect &&
              mode !== 'key' &&
              entry.adminConsentUrl &&
              !shownNotice?.adminConsent && <AdminConsentLine url={entry.adminConsentUrl} />}
            {!entry.triedForReal && <p className={SMALL}>{nb(t('notTested'))}</p>}
          </div>
        ) : null}
        {notNow}
      </div>
    );
  } else {
    const consent = entry.adminConsentUrl && (
      <div className="mt-6">
        <h3 className="mb-1 text-[13px] font-semibold">{t('adminConsentTitle')}</h3>
        <p className="mb-2.5 text-[13px] leading-[1.5] text-muted">
          {nb(locale === 'en' ? ADMIN_CONSENT_MESSAGE_EN : ADMIN_CONSENT_MESSAGE)}
        </p>
        <CopyField value={entry.adminConsentUrl} />
      </div>
    );
    const another = canConnect && (
      <button
        key="another"
        type="button"
        onClick={() => setView('connect')}
        className="col-span-2 h-11 rounded-xl border border-dashed border-line-strong text-[14px] font-medium text-muted transition-colors hover:border-ink hover:text-fg"
      >
        {t('another', { provider: entry.label })}
      </button>
    );
    body = (
      <div>
        {shownNotice && (
          <div className="mb-6">
            <ReturnLine notice={shownNotice} consentUrl={consentUrl ?? null} />
          </div>
        )}
        <div className="grid gap-10">
          {conns.map((c, i) => (
            <div key={c.id} className={cn(i > 0 && 'border-t border-line pt-8')}>
              <ConnectionBlock
                c={c}
                entry={entry}
                now={now}
                groups={groups}
                canConnect={canConnect}
                repair={c.id === repairTarget?.id}
                repairKey={repairKey}
                heading={conns.length > 1 ? blockHeading(c, conns) : undefined}
                returnTo={returnTo}
                mayChooseRepos={mayChooseRepos}
                leaving={leaving}
                onLeave={leave}
                onAskDelete={() => setAsking(c)}
                onPending={setTesting}
                // le tableau de la première prend le focus du panneau : pas « Synchroniser maintenant », qu'un Entrée
                // distrait lancerait (une connexion à réparer le prend, elle)
                focusMe={i === 0 && !repairTarget}
                consent={i === conns.length - 1 ? consent : undefined}
                another={i === conns.length - 1 ? another : undefined}
              />
            </div>
          ))}
        </div>
        {(entry.warning || !entry.triedForReal) && (
          <div className="mt-6 grid gap-3">
            {entry.warning && <Notice tone="warning">{nb(entry.warning)}</Notice>}
            {!entry.triedForReal && <p className={SMALL}>{nb(t('notTested'))}</p>}
          </div>
        )}
      </div>
    );
  }

  return (
    <SidePanel
      open={open}
      onOpenChange={onOpenChange}
      picture={
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-line bg-white">
          <ToolLogo kind={entry.id} size={28} />
        </span>
      }
      title={entry.label}
      sub={t(`family.${entry.family}`)}
      // Sans pied : tous les gestes sont dans le corps ; le pied ne revient que pour confirmer une suppression.
      className={cn(
        'w-[min(460px,calc(100vw-2*var(--inset)))] rounded-[22px]',
        !asking && '[&_.panel-foot]:hidden',
      )}
      locked={connectKey.pending || repairKey.pending || testing}
      confirm={
        asking
          ? {
              title: t('deleteTitle', { name: asking.label }),
              text: t('deleteConfirm', {
                provider: entry.label,
                credential: canReconnect(asking) ? t('tokens') : t('key'),
              }),
              yes: t('delete'),
              no: t('keepIt'),
              busy: deleting,
              busyLabel: t('deleting'),
              onYes: () => remove(asking),
              onNo: () => setAsking(null),
            }
          : null
      }
    >
      {body}
    </SidePanel>
  );
}

/** Le retour de l'éditeur pour cet outil, en tête du panneau ; le lien d'accord de l'administrateur quand il le faut. */
function ReturnLine({ notice, consentUrl }: { notice: OAuthNotice; consentUrl: string | null }) {
  const t = useTranslations('connections');
  return (
    <Notice
      tone={notice.tone === 'success' ? 'success' : 'error'}
      live={notice.tone === 'success' ? 'status' : 'alert'}
    >
      {nb(notice.text)}
      {notice.adminConsent && consentUrl && (
        <>
          {' '}
          <External href={consentUrl}>{t('adminConsent')}</External>
        </>
      )}
    </Notice>
  );
}
