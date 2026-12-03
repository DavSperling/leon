'use client';

import { AnimatePresence, motion, type Variant } from 'motion/react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { signOutAction } from '@/app/(app)/actions';
import { LanguageChoice, ThemeChoice } from '@/components/verre/auth/bar';
import { Button } from '@/components/verre/ui/button';
import { cn } from '@/lib/verre/cn';
import { ArrivalPreview } from './arrival-preview';
import { Check, EASE, Kbd, Logo, type RoleId, roleOfDepartment } from './arrival-ui';
import './onboarding.css';

/**
 * L'arrivée (maquette du 02/12) : la barre (le logo, le fil des étapes, et ce que l'appli doit garder : langue, thème,
 * déconnexion), puis l'écran. Elle tient dans le gabarit de (onboarding) et survit donc aux changements de page :
 * l'aperçu de droite reste à sa place et suit les réponses, que chaque étape lui passe par `useArrival()`.
 *
 * Les étapes de la maquette : 0 bienvenue, 1 entreprise, 2 vous, 3 outils, 4 équipe, puis la fin (préparation et
 * « Tout est prêt »). 0 à 2 vivent dans /welcome (un seul envoi au serveur, à la fin de 2) ; 3, 4 et la fin sont
 * /welcome/tools, /welcome/teammates et /welcome/ready.
 */

export type ArrivalPath = 'soleOwner' | 'ownerWithTeam' | 'member';
export type ArrivalTool = { id: string; name: string };
export type ArrivalPerson = { name: string; sub: string };
export type ArrivalState = {
  company: string;
  site: string;
  name: string;
  role: RoleId | '';
  tools: ArrivalTool[];
  people: ArrivalPerson[];
};
export type ArrivalInit = {
  path: ArrivalPath;
  company: string;
  site: string;
  name: string;
  department: string | null;
};
/** Le bas de la colonne de gauche : « Retour » (un lien ou une étape d'avant) et le bouton qui avance. */
export type ArrivalNav = {
  label: string;
  canNext: boolean;
  pending?: boolean;
  back?: string | (() => void);
  next: () => void;
};

// Les étapes que chacun parcourt : un propriétaire seul les quatre, un propriétaire qui a déjà une équipe les deux
// premières, un invité « Vous » et « Outils » (son entreprise existe déjà).
export const VISIBLE: Record<ArrivalPath, number[]> = {
  soleOwner: [1, 2, 3, 4],
  ownerWithTeam: [1, 2],
  member: [2, 3],
};
const STEP_KEYS = { 1: 'company', 2: 'you', 3: 'tools', 4: 'team' } as const;

export const panelVariants = {
  enter: (d: number) => ({ opacity: 0, y: d > 0 ? 28 : -28, filter: 'blur(8px)' }),
  center: { opacity: 1, y: 0, filter: 'blur(0px)' },
  exit: (d: number) => ({ opacity: 0, y: d > 0 ? -28 : 28, filter: 'blur(8px)' }),
} as unknown as { enter: Variant; center: Variant; exit: Variant };

type Ctx = {
  path: ArrivalPath;
  step: number;
  dir: number;
  /** Une étape de /welcome (0, 1 ou 2). */
  go: (to: number) => void;
  s: ArrivalState;
  set: (p: Partial<ArrivalState>) => void;
  setNav: (nav: ArrivalNav | null) => void;
};
const ArrivalContext = createContext<Ctx | null>(null);

export function useArrival(): Ctx {
  const ctx = useContext(ArrivalContext);
  if (!ctx) throw new Error('useArrival hors de ArrivalShell');
  return ctx;
}

/** Ce que l'étape affichée met en bas à gauche ; retiré quand elle part. */
export function useArrivalNav(nav: ArrivalNav | null) {
  const { setNav } = useArrival();
  const latest = useRef(nav);
  latest.current = nav;
  const back = nav?.back;
  const backKey = typeof back === 'string' ? back : back ? 'fn' : '';
  const shown = nav !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: les fonctions changent à chaque rendu, `latest` les suit
  useEffect(() => {
    if (!shown || !latest.current) return setNav(null);
    const { label, canNext, pending } = latest.current;
    setNav({
      label,
      canNext,
      pending,
      back:
        backKey === ''
          ? undefined
          : backKey === 'fn'
            ? () => {
                const back = latest.current?.back;
                if (typeof back === 'function') back();
              }
            : backKey,
      next: () => latest.current?.next(),
    });
  }, [shown, nav?.label, nav?.canNext, nav?.pending, backKey, setNav]);
  useEffect(() => () => setNav(null), [setNav]);
}

const stepOf = (pathname: string, local: number) =>
  pathname === '/welcome/tools'
    ? 3
    : pathname === '/welcome/teammates'
      ? 4
      : pathname === '/welcome/ready'
        ? 6
        : local;

export function ArrivalShell({
  init,
  children,
}: {
  /** null : un écran hors du parcours (l'attente de l'accord, une redirection en cours) : la barre seule. */
  init: ArrivalInit | null;
  children: ReactNode;
}) {
  const t = useTranslations('onboarding.arrival');
  const tOnboarding = useTranslations('onboarding');
  const pathname = usePathname();
  const router = useRouter();
  const path = init?.path ?? 'soleOwner';
  const visible = VISIBLE[path];
  const [local, setLocal] = useState(0);
  const [dir, setDir] = useState(1);
  const [s, setS] = useState<ArrivalState>(() => ({
    company: init?.company ?? '',
    site: init?.site ?? '',
    name: init?.name ?? '',
    role: roleOfDepartment(init?.department ?? null),
    tools: [],
    people: [],
  }));
  const [nav, setNav] = useState<ArrivalNav | null>(null);
  const step = stepOf(pathname, local);
  const mode = !init ? 'plain' : step === 6 ? 'end' : step === 0 ? 'welcome' : 'split';

  const set = useCallback((p: Partial<ArrivalState>) => setS((prev) => ({ ...prev, ...p })), []);
  // Le sens du passage suit le numéro d'étape, qu'elle change dans /welcome ou d'une page à l'autre.
  const [seenStep, setSeenStep] = useState(step);
  if (seenStep !== step) {
    setSeenStep(step);
    setDir(step > seenStep ? 1 : -1);
  }
  const go = useCallback((to: number) => setLocal(to), []);
  const ctx = useMemo(
    () => ({ path, step, dir, go, s, set, setNav }),
    [path, step, dir, go, s, set],
  );

  // Une étape faite où l'on peut revenir : celles de /welcome tant qu'on y est, Outils depuis Équipe.
  const backTo = (n: number) =>
    pathname === '/welcome' && n >= 1
      ? () => go(n)
      : pathname === '/welcome/teammates' && n === 3
        ? () => router.push('/welcome/tools')
        : null;

  // Entrée avance, comme dans la maquette ; jamais depuis un bouton, un lien, une liste ou une fenêtre ouverte.
  const navRef = useRef(nav);
  navRef.current = nav;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const startRef = useRef(() => go(visible[0] ?? 1));
  startRef.current = () => go(visible[0] ?? 1);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('button, a, textarea, select, [role="dialog"], [role="combobox"]'))
        return;
      if (modeRef.current === 'welcome') return startRef.current();
      const current = navRef.current;
      if (modeRef.current === 'split' && current?.canNext && !current.pending) {
        e.preventDefault();
        current.next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // La colonne de gauche entre à chaque nouvelle page (la première, non : l'écran entre déjà en entier).
  const firstPath = useRef(pathname);

  return (
    <ArrivalContext.Provider value={ctx}>
      <div className="flex h-dvh flex-col overflow-hidden bg-paper text-ink max-lg:h-auto max-lg:min-h-dvh max-lg:overflow-visible">
        <header className="relative z-20 flex h-16 shrink-0 items-center px-8 max-lg:px-4">
          <div className="flex items-center gap-2.5">
            <Logo className="size-7" />
            <span className="text-[19px] font-semibold tracking-[-0.02em]">Leon</span>
          </div>
          <AnimatePresence>
            {mode === 'split' && (
              <motion.ol
                aria-label={t('steps.label')}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="absolute left-1/2 flex -translate-x-1/2 items-center gap-2 max-lg:hidden"
              >
                {visible.map((n, i) => {
                  const st = n < step ? 'done' : n === step ? 'now' : 'next';
                  const back = st === 'done' ? backTo(n) : null;
                  const name = t(`steps.${STEP_KEYS[n as keyof typeof STEP_KEYS]}`);
                  return (
                    <li key={n} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={back ?? undefined}
                        disabled={!back}
                        aria-current={st === 'now' ? 'step' : undefined}
                        className={cn(
                          'relative flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium transition-colors disabled:cursor-default',
                          st === 'now'
                            ? 'text-paper'
                            : st === 'done'
                              ? 'text-ink enabled:hover:bg-paper-2'
                              : 'text-faint',
                        )}
                      >
                        {st === 'now' && (
                          <motion.span
                            layoutId="step-pill"
                            className="absolute inset-0 rounded-full bg-ink"
                            transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                          />
                        )}
                        <span className="relative flex size-4 items-center justify-center">
                          {st === 'done' ? (
                            <Check className="size-3.5 text-[#1c8a52]" />
                          ) : (
                            <span className="text-[12px]">{i + 1}</span>
                          )}
                        </span>
                        <span className="relative">
                          {name}
                          {st === 'done' && <span className="sr-only">, {t('steps.done')}</span>}
                        </span>
                      </button>
                      {i < visible.length - 1 && <span className="h-px w-6 bg-line-strong" />}
                    </li>
                  );
                })}
              </motion.ol>
            )}
          </AnimatePresence>
          <div className="ml-auto flex items-center gap-1">
            <LanguageChoice />
            <ThemeChoice />
            <form action={signOutAction}>
              <Button type="submit" variant="quiet" size="sm">
                {tOnboarding('signOut')}
              </Button>
            </form>
          </div>
        </header>

        <main id="contenu" tabIndex={-1} className="relative min-h-0 flex-1 outline-none">
          <AnimatePresence mode="wait">
            <motion.div
              key={mode}
              initial={{ opacity: 0, filter: 'blur(10px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, filter: 'blur(10px)', scale: 0.99 }}
              transition={{ duration: 0.5, ease: EASE }}
              className="absolute inset-0 max-lg:relative max-lg:inset-auto"
            >
              {mode === 'plain' && (
                <div className="mx-auto w-full max-w-[1180px] px-8 pt-4 pb-12 max-[899px]:px-4">
                  {children}
                </div>
              )}

              {mode === 'welcome' && <div className="-mt-16 h-full pt-16">{children}</div>}

              {mode === 'split' && (
                <div className="grid h-full grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-4 p-4 pt-0 max-lg:grid-cols-1">
                  <div className="flex min-h-0 flex-col pr-10 pl-16 max-lg:px-2">
                    <div className="-mx-2 flex min-h-0 flex-1 overflow-y-auto px-2">
                      <div className="relative my-auto w-full max-w-[560px] py-2">
                        <motion.div
                          key={pathname}
                          custom={dir}
                          variants={panelVariants}
                          initial={pathname === firstPath.current ? false : 'enter'}
                          animate="center"
                          transition={{ duration: 0.5, ease: EASE }}
                        >
                          {children}
                        </motion.div>
                      </div>
                    </div>
                    <div className="flex h-24 shrink-0 items-center gap-3 pb-6">
                      {nav?.back &&
                        (typeof nav.back === 'string' ? (
                          <Link
                            href={nav.back}
                            className="flex h-12 items-center rounded-full px-5 text-[15px] font-medium text-muted hover:bg-paper-2 hover:text-ink"
                          >
                            {t('back')}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={nav.back}
                            className="h-12 rounded-full px-5 text-[15px] font-medium text-muted hover:bg-paper-2 hover:text-ink"
                          >
                            {t('back')}
                          </button>
                        ))}
                      {nav && (
                        <motion.button
                          type="button"
                          onClick={() => nav.canNext && !nav.pending && nav.next()}
                          disabled={!nav.canNext}
                          aria-busy={nav.pending || undefined}
                          whileTap={nav.canNext ? { scale: 0.97 } : undefined}
                          className="ml-auto flex h-12 items-center gap-3 rounded-full bg-ink pr-3 pl-6 text-[15px] font-medium text-paper transition-opacity disabled:opacity-30 aria-busy:opacity-60"
                        >
                          <AnimatePresence mode="wait" initial={false}>
                            <motion.span
                              key={nav.label}
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -6 }}
                              transition={{ duration: 0.2 }}
                            >
                              {nav.label}
                            </motion.span>
                          </AnimatePresence>
                          <Kbd dark>↵</Kbd>
                        </motion.button>
                      )}
                    </div>
                  </div>
                  <ArrivalPreview step={step} s={s} />
                </div>
              )}

              {mode === 'end' && children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </ArrivalContext.Provider>
  );
}
