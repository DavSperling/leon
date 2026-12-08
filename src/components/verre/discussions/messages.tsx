'use client';

import { ChevronDown, Copy } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  Button,
  CitedMarkdown,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CopyButton,
  Thing,
  ThingGrid,
  ToolLogo,
} from '@/components/verre';
import { TextShimmer } from '@/components/verre/motion';
import { Logo } from '@/components/verre/shell/brand';
import { type CitationView, replyParts } from '@/lib/discussion-events';
import { SOURCE_KIND_LABELS } from '@/lib/labels';
import { markCited, stripMarks } from '@/lib/source-marks';
import { cn, nb } from '@/lib/verre';
import type { PanelSource } from './preview';
import './fil.css';

// Un message du fil (maquette du 02/12) : la question de la personne, à droite, sur le papier ; la réponse de Leon, à
// gauche, derrière son logo, en grand, avec ses renvois. Seuls les mots qui viennent d'une source passent sous le
// surligneur, dans sa couleur (lib/source-marks.ts). Un renvoi ouvre la colonne des sources ; pointé, il y appuie sa
// source, et inversement. Le texte vient du modèle : jamais lu comme du HTML.

export type OpenSource = (source: PanelSource) => void;

export const EASE = [0.16, 1, 0.3, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

const titleOf = (citation: CitationView, fallback: string): string =>
  citation.title?.trim() || fallback;

const toolOf = (kind: string | undefined): string | null =>
  kind && Object.hasOwn(SOURCE_KIND_LABELS, kind)
    ? SOURCE_KIND_LABELS[kind as keyof typeof SOURCE_KIND_LABELS]
    : null;

export const panelSource = (citation: CitationView): PanelSource => ({
  n: citation.n,
  passageId: citation.passageId,
  title: citation.title,
  url: citation.url,
  kind: citation.kind,
  visibility: citation.visibility,
  passage: citation.passage,
});

/** Le logo de Leon sur sa petite tuile d'encre : avec son nom, il signe une réponse, au-dessus d'elle. */
export function LeonMark({ className, pop }: { className?: string; pop?: boolean }) {
  return (
    <motion.span
      aria-hidden="true"
      initial={pop ? { scale: 0.6, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ delay: 0.1, ...SPRING }}
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-ink',
        className,
      )}
    >
      <Logo className="size-3.5" />
    </motion.span>
  );
}

/** Les résultats d'où part une discussion : une tuile par source, aux deux colonnes du fil. */
function SourceTiles({
  citations,
  onOpen,
  className,
}: {
  citations: CitationView[];
  onOpen: OpenSource;
  className?: string;
}) {
  const t = useTranslations('discussionView');
  return (
    <ThingGrid cols={3} className={cn('grid-cols-2 max-sm:grid-cols-1', className)}>
      {citations.map((c) => (
        <Thing
          key={c.n}
          num={c.n}
          // l'outil et « Vous et vos managers » seulement quand le serveur les connaît (citationDetails, sous les droits du lecteur)
          picture={c.kind ? <ToolLogo kind={c.kind} size={28} /> : undefined}
          name={titleOf(c, t('untitled'))}
          caption={c.visibility === 'moi' ? t('visibility.moi') : undefined}
          label={nb(t('sourceLabel', { number: c.n, title: titleOf(c, t('untitled')) }))}
          onClick={() => onOpen(panelSource(c))}
        />
      ))}
    </ThingGrid>
  );
}

export function UserBubble({
  content,
  seeds,
  onOpen,
  fresh,
}: {
  content: string;
  // Les résultats de la recherche d'où part la discussion (sur sa première question seulement).
  seeds: CitationView[];
  onOpen: OpenSource;
  fresh?: boolean;
}) {
  const t = useTranslations('discussionView');
  return (
    <div className="grid justify-items-end gap-2">
      <motion.div
        initial={fresh ? { opacity: 0, y: 10 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE }}
        className="w-fit max-w-[75%] rounded-[20px] rounded-br-md bg-bubble px-4 py-2.5"
      >
        <p className="sr-only">{t('you')}</p>
        <p className="text-[16px] leading-[1.5] break-words whitespace-pre-wrap text-fg">
          {content}
        </p>
      </motion.div>
      {seeds.length > 0 && (
        // les résultats d'origine sont secondaires : repliés, ouverts à la demande
        <Collapsible className="w-full">
          <div className="flex justify-end">
            <CollapsibleTrigger className="group -mr-2 inline-flex min-h-8 items-center gap-1 rounded-xl px-2 text-[13px] font-medium text-muted transition-colors hover:bg-selected hover:text-fg max-shell:min-h-11">
              {t('searchSeeds')}
              <ChevronDown
                aria-hidden="true"
                className="size-3.5 transition-[rotate] duration-150 group-data-[state=open]:rotate-180"
                strokeWidth={1.8}
              />
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <SourceTiles citations={seeds} onOpen={onOpen} className="mt-2" />
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

/** Réponse en cours : ce que Leon fait (avant son premier mot), puis le texte reçu. */
export type Live = { activity: string | null; text: string };

type LeonCardProps = {
  content: string;
  citations: CitationView[];
  /** Réponse en cours. */
  live?: Live;
  /** Réponse qui vient d'arriver : ses traits sont tracés une fois. */
  fresh?: boolean;
  /** La source pointée (son renvoi, ou sa carte dans la colonne des sources). */
  lit?: number | null;
  onLit?: (n: number | null) => void;
  /** Un renvoi cliqué : la colonne des sources s'ouvre sur lui. */
  onCite?: (c: CitationView, used: string[] | undefined) => void;
  /** Sous la réponse : ses actions proposées. */
  children?: React.ReactNode;
};

/** Le texte copié : la réponse avec ses renvois, puis la liste des sources (« [1] Notion · Titre · adresse »). */
function copyText(main: string, citations: CitationView[], untitled: string): string {
  const sources = citations.map((c) =>
    [`[${c.n}]`, [toolOf(c.kind), titleOf(c, untitled), c.url].filter(Boolean).join(' · ')].join(
      ' ',
    ),
  );
  return [main.trim(), sources.join('\n')].filter(Boolean).join('\n\n');
}

// Le texte d'une réponse, à la taille d'une lecture (maquette du 08/12) : 17 px, 16 px sur un téléphone.
const ANSWER =
  'fil-answer text-[17px] leading-[1.65] break-words text-pretty max-shell:text-[16px] max-shell:leading-[1.6]';

/** Un renvoi [n] : un petit numéro cerclé, à peine levé, d'encre quand sa source est pointée. */
export function Cite({
  n,
  active,
  label,
  ...props
}: {
  n: number;
  active?: boolean;
  label: string;
} & Omit<React.ComponentProps<'button'>, 'children'>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-cite={n}
      {...props}
      className={cn(
        'relative mr-px ml-[3px] inline-flex size-[18px] -translate-y-[0.15em] items-center justify-center rounded-[5px] align-middle text-[10.5px] leading-none font-semibold tabular-nums transition-[background-color,color,box-shadow] after:absolute after:-inset-2 after:content-[""]',
        active ? 'bg-ink text-on-ink' : 'text-muted shadow-[inset_0_0_0_1px_var(--line-strong)]',
      )}
    >
      {n}
    </button>
  );
}

export function LeonCard({
  content,
  citations,
  live,
  fresh,
  lit = null,
  onLit,
  onCite,
  children,
}: LeonCardProps) {
  const t = useTranslations('discussionView');
  const byN = new Map(citations.map((c) => [c.n, c]));
  // Une phrase fixe (refus, rien trouvé) s'affiche traduite ; une limite atteinte, à part, en note.
  const reply = replyParts(content);
  const main = reply.fixed ? t(reply.fixed) : reply.main;

  let body: React.ReactNode;
  if (live)
    body =
      live.text === '' ? (
        // avant le premier évènement, rien d'inventé : seulement ce que Leon fait
        <TextShimmer as="p" className="text-[15px]">
          {live.activity ?? t('activity.autre')}
        </TextShimmer>
      ) : (
        <div className={cn(ANSWER, 'text-fg')}>
          {/* Les renvois [n] restent du texte jusqu'à la fin : leurs sources arrivent avec elle. */}
          <CitedMarkdown
            text={live.text}
            renderCite={(n) => `[${n}]`}
            tail={<span className="caret" aria-hidden="true" />}
          />
        </div>
      );
  else
    body = (
      <>
        <div className={cn(ANSWER, reply.fixed ? 'text-muted' : 'text-fg', fresh && 'hl-arrive')}>
          {main && (
            <CitedMarkdown
              text={main}
              keep={(n) => byN.has(n)}
              lit={lit}
              // seuls les mots qui viennent de la source, dans sa couleur ; rien de partagé : le numéro seul
              mark={
                reply.fixed
                  ? undefined
                  : (text) =>
                      markCited(
                        text,
                        (n) => byN.get(n)?.passage,
                        (n) => byN.has(n),
                      )
              }
              renderCite={(n) => {
                const c = byN.get(n) as CitationView;
                return (
                  <Cite
                    n={n}
                    active={lit === n}
                    label={nb(t('sourceLabel', { number: n, title: titleOf(c, t('untitled')) }))}
                    onClick={() => onCite?.(c, undefined)}
                    onPointerEnter={() => onLit?.(n)}
                    onPointerLeave={() => onLit?.(null)}
                    onFocus={() => onLit?.(n)}
                    onBlur={() => onLit?.(null)}
                  />
                );
              }}
            />
          )}
        </div>
        {reply.fixed === 'empty' && citations.length === 0 && (
          <Button asChild variant="link" className="mt-2 text-ui">
            <Link href="/connections">{t('connectTool')}</Link>
          </Button>
        )}
        {reply.limit && <p className="mt-4 text-ui text-muted">{nb(t('limitNote'))}</p>}
        {main && !reply.fixed && (
          <CopyButton
            value={copyText(stripMarks(main), citations, t('untitled'))}
            icon={Copy}
            variant="quiet"
            size="xs"
            className="mt-3 -ml-3"
          />
        )}
        {children}
      </>
    );

  // Leon signe en petit au-dessus de sa réponse, qui prend toute la largeur du fil.
  return (
    <div className="grid gap-3" aria-busy={live ? true : undefined}>
      <div className="flex items-center gap-2.5">
        <LeonMark pop={!!live || fresh} />
        <p className="text-[14px] font-semibold text-fg">Leon</p>
      </div>
      <div className="min-w-0">{body}</div>
    </div>
  );
}

/**
 * La colonne des sources (340 px), qui s'ouvre et se ferme en glissant : une carte par source de la réponse, son numéro,
 * son outil, son titre et le passage cité. Pointée, une carte appuie son renvoi dans la réponse ; cliquée, elle ouvre
 * l'original dans le panneau.
 */
export function SourcesAside({
  open,
  citations,
  lit,
  onLit,
  onOpen,
}: {
  open: boolean;
  citations: CitationView[];
  lit: number | null;
  onLit: (n: number | null) => void;
  onOpen: (c: CitationView) => void;
}) {
  const t = useTranslations('discussionView');
  const d = useTranslations('discussions');
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          aria-labelledby="sources-titre"
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: 340, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={{ duration: 0.35, ease: EASE }}
          className="shrink-0 overflow-hidden border-l border-line bg-desk/50 max-shell:hidden"
        >
          <div className="h-full w-[340px] overflow-y-auto px-6 pt-8 pb-6">
            <motion.h2
              id="sources-titre"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.3 }}
              className="mb-4 text-[13px] font-semibold text-fg"
            >
              {d('sources')}
            </motion.h2>
            {citations.length === 0 ? (
              <p className="text-[14px] text-muted">{t('noSources')}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {citations.map((c, i) => {
                  const on = lit === c.n;
                  const title = titleOf(c, t('untitled'));
                  return (
                    <motion.li
                      key={c.n}
                      initial={{ opacity: 0, x: 16 }}
                      animate={{ opacity: 1, x: 0, scale: on ? 1.02 : 1 }}
                      transition={{ delay: lit === null ? 0.5 + i * 0.12 : 0, ...SPRING }}
                    >
                      <button
                        type="button"
                        data-source={c.n}
                        aria-label={nb(t('sourceLabel', { number: c.n, title }))}
                        onClick={() => onOpen(c)}
                        onPointerEnter={() => onLit(c.n)}
                        onPointerLeave={() => onLit(null)}
                        onFocus={() => onLit(c.n)}
                        onBlur={() => onLit(null)}
                        // une fiche légère, sans cadre ; pointée, elle se pose sur une feuille
                        className={cn(
                          'w-full rounded-[14px] border p-3 text-left transition-[background-color,border-color,box-shadow]',
                          on
                            ? 'border-line bg-sheet shadow-[var(--sh-2)]'
                            : 'border-transparent hover:border-line hover:bg-sheet hover:shadow-[var(--sh-1)]',
                        )}
                      >
                        <span className="flex items-center gap-2.5">
                          <span
                            className={cn(
                              'flex size-[18px] shrink-0 items-center justify-center rounded-[5px] text-[10.5px] font-semibold tabular-nums transition-[background-color,color,box-shadow]',
                              on
                                ? 'bg-ink text-on-ink'
                                : 'text-muted shadow-[inset_0_0_0_1px_var(--line-strong)]',
                            )}
                          >
                            {c.n}
                          </span>
                          {c.kind && <ToolLogo kind={c.kind} size={16} />}
                          <span className="min-w-0 truncate text-[13px] font-medium text-fg">
                            {title}
                          </span>
                        </span>
                        {c.passage && (
                          <span className="mt-1.5 line-clamp-3 text-[13.5px] leading-[1.5] text-muted">
                            <span className={cn('fil-mark', on && 'is-on')}>
                              « {stripMarks(c.passage).trim()} »
                            </span>
                          </span>
                        )}
                        {c.visibility === 'moi' && (
                          <span className="mt-2 block text-[12px] text-icon">
                            {t('visibility.moi')}
                          </span>
                        )}
                      </button>
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
