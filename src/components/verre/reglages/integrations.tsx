'use client';

import { MessageSquare } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import { createTokenAction, revokeTokenAction } from '@/app/(app)/settings/actions';
import { toast } from '@/components/verre';
import { DotPattern } from '@/components/verre/motion';
import { Logo } from '@/components/verre/shell/brand';
import { cn, formatDate, formatRelative, nb } from '@/lib/verre';
import type { ApiTokenRow } from '@/server/auth/api-tokens';
import {
  AppLogo,
  Btn,
  Check,
  CopyField,
  Field,
  H,
  inputCls,
  KeyGlyph,
  LaptopGlyph,
  rise,
  Sheet,
  SPRING,
  Spinner,
} from './bits';

// Ce que l'écran dessine : ni la révocation ni l'échéance du renouvellement, que la page a déjà jugées.
export type Token = Omit<ApiTokenRow, 'revokedAt' | 'refreshExpiresAt'>;

type Add = 'ordinateur' | 'assistant' | 'jeton' | 'extension';
// Une ancre de Connexions ou de l'onboarding ouvre le panneau qui la sert.
const ANCHORS: Record<string, Add> = {
  '#ordinateurs': 'ordinateur',
  '#assistants': 'assistant',
  '#extension': 'extension',
  '#jetons': 'jeton',
};

// La sorte d'un jeton, dans les mots de la carte ; « Jeton » pour ceux créés à la main.
const KIND = {
  ordinateur: 'kindComputer',
  assistant: 'kindAssistant',
  extension: 'kindExtension',
  manuel: 'kindToken',
} as const;
// Les mots de la révocation selon la sorte : le message de succès.
const REVOKED = {
  manuel: 'tokenRevoked',
  ordinateur: 'computerRevoked',
  assistant: 'assistantRevoked',
  extension: 'extensionRevoked',
} as const;

// Les ancres des tuiles, visées par Connexions et l'onboarding.
const TILE_IDS: Record<Add, string> = {
  ordinateur: 'ordinateurs',
  assistant: 'assistants',
  jeton: 'jetons',
  extension: 'extension',
};

const DAY = 24 * 60 * 60 * 1000;

/**
 * La seconde ligne d'une carte : l'hôte d'un assistant, l'indice d'un jeton ou d'une extension (deux navigateurs se
 * distinguent), puis la dernière utilisation (« Utilisé il y a 2 h », « Utilisé le 28 nov. », « Jamais utilisé »).
 */
export function lastLine(token: Token, now: Date, locale: string) {
  const who =
    token.kind === 'assistant'
      ? token.clientHost
      : token.kind === 'ordinateur'
        ? null
        : `leon_…${token.hint}`;
  const feminine = token.kind === 'extension';
  const used = token.lastUsedAt;
  const when = !used
    ? null
    : now.getTime() - used.getTime() < 2 * DAY
      ? ({
          key: feminine ? 'usedAgoF' : 'usedAgo',
          when: formatRelative(used, now, locale),
        } as const)
      : ({ key: feminine ? 'usedOnF' : 'usedOn', when: formatDate(used, locale) } as const);
  return { who, when, never: feminine ? 'neverUsedF' : 'neverUsed' } as const;
}

/** Le logo d'un assistant, d'après le nom et l'hôte que son client a donnés ; null quand on ne le reconnaît pas. */
export function assistantLogo(token: Pick<Token, 'name' | 'clientName' | 'clientHost'>) {
  const text = `${token.name} ${token.clientName ?? ''} ${token.clientHost ?? ''}`.toLowerCase();
  if (text.includes('cursor')) return '/logos/cursor.svg';
  if (text.includes('codex')) return '/logos/codex.png';
  if (text.includes('claude')) return '/logos/claude-code.svg';
  return null;
}

function LinkedIcon({ token, className }: { token: Token; className?: string }) {
  if (token.kind === 'ordinateur') return <LaptopGlyph className={className} />;
  if (token.kind === 'manuel') return <KeyGlyph className={className} />;
  if (token.kind === 'extension') return <Logo className={className} />;
  const logo = assistantLogo(token);
  return logo ? (
    <AppLogo src={logo} className={className} />
  ) : (
    <MessageSquare aria-hidden="true" strokeWidth={1.7} className={className} />
  );
}

// Un client par bouton : comment l'ajouter (messages `client<Id>Name` et `client<Id>How`), et ce qu'il faut copier.
const CLIENTS: {
  id: 'ClaudeAi' | 'Chatgpt' | 'ClaudeCode' | 'Codex' | 'Cursor';
  codes: (address: string) => string[];
}[] = [
  { id: 'ClaudeAi', codes: (address) => [address] },
  { id: 'Chatgpt', codes: (address) => [address] },
  { id: 'ClaudeCode', codes: (address) => [`claude mcp add --transport http leon ${address}`] },
  {
    id: 'Codex',
    codes: (address) => [`codex mcp add leon --url ${address}`, 'codex mcp login leon'],
  },
  { id: 'Cursor', codes: (address) => [`{ "leon": { "url": "${address}" } }`] },
];

export type IntegrationsProps = {
  computers: Token[];
  assistants: Token[];
  extensions: Token[];
  tokens: Token[];
  command: string | null;
  instructions: string | null;
  address: string;
  serverUrl: string;
  extensionPrompt: string;
};

/**
 * L'onglet Assistants, dessin de la maquette du 02/12 : ce qui est connecté (ordinateurs, assistants, extensions,
 * jetons) en cartes, chacune avec « Déconnecter » ou « Révoquer » confirmé sur place ; puis quatre tuiles pour en
 * ajouter, chacune ouvrant son panneau.
 */
export function IntegrationsSettings({
  computers,
  assistants,
  extensions,
  tokens,
  command,
  instructions,
  address,
  extensionPrompt,
}: IntegrationsProps) {
  const t = useTranslations('settings');
  const r = useTranslations('reglages');
  const claude = useTranslations('claudeCode');
  const locale = useLocale();
  const router = useRouter();
  const [asking, setAsking] = useState<string | null>(null);
  const [revoking, startRevoking] = useTransition();
  const [sheet, setSheet] = useState<Add | null>(null);
  // une clé neuve à chaque ouverture : le jeton en clair disparaît avec le panneau
  const [session, setSession] = useState(0);
  const now = new Date();

  const list = [...computers, ...assistants, ...extensions, ...tokens];

  const open = (id: Add) => {
    setSession((n) => n + 1);
    setSheet(id);
  };

  useEffect(() => {
    const follow = () => {
      const what = ANCHORS[window.location.hash];
      if (!what || (what === 'ordinateur' && !command)) return;
      setSession((n) => n + 1);
      setSheet(what);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [command]);

  const remove = (token: Token) =>
    startRevoking(async () => {
      try {
        const { ok } = await revokeTokenAction(token.id);
        if (ok) toast.success(t(REVOKED[token.kind]));
        else toast.error(t('tokenAlreadyRevoked'));
        router.refresh();
      } catch {
        toast.error(t('revokeFailed'));
      }
      setAsking(null);
    });

  const tiles = [
    ...(command
      ? [
          {
            id: 'ordinateur' as const,
            title: t('kindComputer'),
            logos: ['/logos/claude-code.svg', '/logos/codex.png', '/logos/cursor.svg'],
          },
        ]
      : []),
    {
      id: 'assistant' as const,
      title: t('kindAssistant'),
      logos: ['/logos/claude-code.svg', '/logos/codex.png'],
    },
    { id: 'jeton' as const, title: r('personalToken'), logos: [] },
    { id: 'extension' as const, title: t('extensionTitle'), logos: [] },
  ];

  return (
    <>
      <H id="connectes-titre">{t('connectedTitle')}</H>
      <div className="mt-3">
        {list.length === 0 ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="relative flex h-[132px] items-center justify-center overflow-hidden rounded-2xl border border-dashed border-line-strong bg-selected"
          >
            <DotPattern
              width={18}
              height={18}
              className="text-line-strong/70 [mask-image:radial-gradient(260px_circle_at_50%_50%,white,transparent)]"
            />
            <span className="relative text-[15px] font-medium text-muted">
              {r('nothingLinked')}
            </span>
          </motion.div>
        ) : (
          <motion.ul
            layout
            aria-labelledby="connectes-titre"
            className="grid grid-cols-2 gap-3 max-md:grid-cols-1"
          >
            <AnimatePresence mode="popLayout">
              {list.map((l, i) => {
                const line = lastLine(l, now, locale);
                const name = l.kind === 'extension' ? `${l.name} ${line.who}` : l.name;
                const verb = l.kind === 'manuel' ? t('revoke') : t('disconnect');
                return (
                  <motion.li
                    key={l.id}
                    layout
                    {...rise(i)}
                    exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
                    className="flex items-center gap-4 rounded-2xl border border-line bg-sheet p-4"
                  >
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-sheet text-fg">
                      <LinkedIcon token={l} className="size-6" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[15px] font-semibold">
                        <span className="truncate">{l.name}</span>
                        <span className="shrink-0 rounded-full bg-selected px-2 py-0.5 text-[11px] font-medium text-muted">
                          {t(KIND[l.kind])}
                        </span>
                      </div>
                      <div className="truncate text-[13px] text-muted">
                        {line.who && `${line.who} · `}
                        {line.when ? r(line.when.key, { when: line.when.when }) : r(line.never)}
                      </div>
                    </div>
                    <AnimatePresence mode="wait" initial={false}>
                      {asking === l.id ? (
                        <motion.div
                          key="ask"
                          initial={{ opacity: 0, x: 8 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0 }}
                          className="flex gap-1"
                        >
                          <Btn kind="quiet" className="h-9" onClick={() => setAsking(null)}>
                            {t('cancel')}
                          </Btn>
                          <Btn
                            kind="danger"
                            className="h-9 px-3.5 text-[13px]"
                            busy={revoking}
                            aria-label={`${verb} · ${name}`}
                            onClick={() => remove(l)}
                          >
                            {verb}
                          </Btn>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="b"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                        >
                          <Btn aria-label={`${verb} · ${name}`} onClick={() => setAsking(l.id)}>
                            {verb}
                          </Btn>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </motion.ul>
        )}
      </div>

      <div className="mt-10">
        <H>{t('addTitle')}</H>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-3 max-lg:grid-cols-2">
        {tiles.map((a, i) => (
          <motion.button
            key={a.id}
            id={TILE_IDS[a.id]}
            type="button"
            {...rise(list.length + i)}
            whileHover={{ y: -3 }}
            onClick={() => open(a.id)}
            className="group flex flex-col rounded-2xl border border-line bg-sheet p-5 text-left transition-shadow hover:shadow-[0_18px_36px_-22px_rgba(15,15,13,0.35)]"
          >
            <span className="flex -space-x-2">
              {a.logos.length ? (
                a.logos.map((logo) => (
                  <span
                    key={logo}
                    className="flex size-10 items-center justify-center rounded-xl border border-line bg-white"
                  >
                    <AppLogo src={logo} />
                  </span>
                ))
              ) : (
                <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-selected text-fg">
                  {a.id === 'jeton' ? <KeyGlyph /> : <Logo className="size-5" />}
                </span>
              )}
            </span>
            <span className="mt-5 text-[16px] font-semibold">{a.title}</span>
            <span className="mt-3 text-[13px] font-medium text-muted transition-[transform,color] group-hover:translate-x-1 group-hover:text-fg">
              {r('addArrow')}
            </span>
          </motion.button>
        ))}
      </div>

      <AddSheet
        key={session}
        what={sheet}
        onClose={() => setSheet(null)}
        computers={computers}
        command={command}
        instructions={instructions}
        address={address}
        extensionPrompt={extensionPrompt}
        onToken={() => open('jeton')}
        copiedInstructions={claude('copied')}
        askClaude={claude('ask')}
      />
    </>
  );
}

function AddSheet({
  what,
  onClose,
  computers,
  command,
  instructions,
  address,
  extensionPrompt,
  onToken,
  copiedInstructions,
  askClaude,
}: {
  what: Add | null;
  onClose: () => void;
  computers: Token[];
  command: string | null;
  instructions: string | null;
  address: string;
  extensionPrompt: string;
  onToken: () => void;
  copiedInstructions: string;
  askClaude: string;
}) {
  const t = useTranslations('settings');
  const r = useTranslations('reglages');
  const router = useRouter();
  // le panneau garde sa sorte le temps de se fermer
  const [last] = useState(what);
  const [client, setClient] = useState(CLIENTS[0]?.id ?? 'ClaudeAi');
  const [tokName, setTokName] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [tokError, setTokError] = useState('');
  const [creating, startCreating] = useTransition();
  // les ordinateurs déjà là à l'ouverture : un nouveau venu est celui qu'on vient de connecter
  const known = useRef(new Set(computers.map((c) => c.id)));
  const found = last === 'ordinateur' ? computers.find((c) => !known.current.has(c.id)) : undefined;
  const c = CLIENTS.find((x) => x.id === client) ?? CLIENTS[0];

  // l'ordinateur « répond » quand `leon login` l'a connecté : la page se relit toutes les 3 s en attendant
  useEffect(() => {
    if (what !== 'ordinateur' || found) return;
    const id = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(id);
  }, [what, found, router]);

  const create = () =>
    startCreating(async () => {
      setTokError('');
      const result = await createTokenAction(tokName).catch(() => ({ error: t('revokeFailed') }));
      if ('error' in result) return setTokError(result.error);
      setToken(result.token);
    });

  const title =
    last === 'ordinateur'
      ? t('connectComputer')
      : last === 'extension'
        ? t('extensionTitle')
        : last === 'jeton'
          ? r('personalToken')
          : t('connectAssistant');

  return (
    <Sheet
      open={what !== null}
      onOpenChange={(next) => !next && onClose()}
      width={520}
      title={title}
      // le jeton en clair ne se montre qu'une fois : seul « Terminé » ferme
      locked={Boolean(token) || creating}
      busy={creating}
    >
      {last === 'assistant' && c && (
        <>
          <div className="mb-2 text-[13px] font-medium">{r('leonAddress')}</div>
          <CopyField value={address} />
          <div id="assistant-choix" className="mt-7 mb-2.5 text-[13px] font-semibold">
            {r('yourAssistant')}
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: un groupe de boutons bascule, pas un formulaire (fieldset) */}
          <div role="group" aria-labelledby="assistant-choix" className="grid grid-cols-2 gap-2">
            {CLIENTS.map((x) => (
              <button
                key={x.id}
                type="button"
                aria-pressed={client === x.id}
                onClick={() => setClient(x.id)}
                className={cn(
                  'relative h-11 rounded-xl border text-[13px] font-medium transition-colors',
                  client === x.id ? 'border-ink' : 'border-line hover:border-line-strong',
                )}
              >
                {client === x.id && (
                  <motion.span
                    layoutId="reglages-client-ring"
                    className="absolute inset-0 rounded-xl ring-1 ring-ink"
                    transition={SPRING}
                  />
                )}
                {t(`client${x.id}Name`)}
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.div
              key={c.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="mt-7"
            >
              <p className="text-[14px] leading-[1.55] text-muted">{t(`client${c.id}How`)}</p>
              {c.codes(address).map((code) => (
                <div key={code} className="mt-3">
                  <CopyField value={code} />
                </div>
              ))}
              <p className="mt-4 text-[13px] text-muted">{r('assistantNote')}</p>
            </motion.div>
          </AnimatePresence>
        </>
      )}
      {last === 'ordinateur' && command && (
        <>
          <p className="text-[14px] leading-[1.55] text-muted">{r('computerLead')}</p>
          <div className="mt-4">
            <CopyField value={command} />
          </div>
          {instructions && (
            <Btn
              kind="quiet"
              className="mt-2 -ml-2.5"
              onClick={() =>
                navigator.clipboard?.writeText(instructions).then(
                  () => toast.success(copiedInstructions),
                  () => {},
                )
              }
            >
              {askClaude}
            </Btn>
          )}
          <AnimatePresence mode="wait">
            {found ? (
              <motion.div
                key="ok"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-6"
              >
                <div
                  role="status"
                  className="flex items-center gap-2.5 rounded-xl bg-f2/15 p-3.5 text-[14px] font-medium text-success"
                >
                  <Check className="size-3.5" />
                  {r('computerFound', { name: found.name })}
                </div>
                <Btn kind="primary" className="mt-5 w-full" onClick={onClose}>
                  {t('done')}
                </Btn>
              </motion.div>
            ) : (
              <motion.div
                key="wait"
                exit={{ opacity: 0 }}
                className="mt-6 flex items-center gap-2.5 rounded-xl bg-selected p-3.5 text-[13px] text-muted"
              >
                <Spinner className="size-3 text-muted" />
                {r('computerWaiting')}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
      {last === 'jeton' && (
        <AnimatePresence mode="wait">
          {!token ? (
            <motion.form
              key="name"
              exit={{ opacity: 0, x: -16 }}
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (tokName.trim()) create();
              }}
            >
              <p className="text-[14px] leading-[1.55] text-muted">{r('tokenLead')}</p>
              <div className="mt-5">
                <Field label={r('tokenName')} hint={tokError || undefined} bad>
                  <input
                    // biome-ignore lint/a11y/noAutofocus: le seul champ du panneau
                    autoFocus
                    value={tokName}
                    onChange={(e) => setTokName(e.target.value)}
                    maxLength={80}
                    autoComplete="off"
                    placeholder={r('tokenPlaceholder')}
                    className={inputCls}
                  />
                </Field>
              </div>
              <Btn
                type="submit"
                kind="primary"
                className="mt-6 w-full"
                disabled={!tokName.trim()}
                busy={creating}
              >
                {t('createTokenSubmit')}
              </Btn>
            </motion.form>
          ) : (
            <motion.div key="tok" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }}>
              <div
                role="status"
                className="rounded-xl bg-mark-bg/40 p-3.5 text-[13px] leading-[1.5] text-warning"
              >
                {t('copyToken')}
              </div>
              <div className="mt-4">
                <CopyField value={token} />
              </div>
              <Btn kind="primary" className="mt-6 w-full" onClick={onClose}>
                {t('done')}
              </Btn>
            </motion.div>
          )}
        </AnimatePresence>
      )}
      {last === 'extension' && <ExtensionPanel prompt={extensionPrompt} onToken={onToken} />}
    </Sheet>
  );
}

/** Le corps du panneau de la tuile « Extension navigateur » ; à part pour que son test le lise tel qu'il s'affiche. */
export function ExtensionPanel({ prompt, onToken }: { prompt: string; onToken: () => void }) {
  const t = useTranslations('settings');
  const r = useTranslations('reglages');
  return (
    <>
      <p className="text-[14px] leading-[1.55] text-muted">{r('extensionLead')}</p>
      <div className="mt-4">
        <CopyField mono={false} value={prompt} />
      </div>
      <p className="mt-4 text-[13px] text-muted">
        {nb(r('extensionToken'))}{' '}
        <button
          type="button"
          onClick={onToken}
          className="font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
        >
          {t('tokenLink')}
        </button>
        .
      </p>
    </>
  );
}
