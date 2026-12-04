'use client';

import { ArrowLeft } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { resultAnchorId } from '@/components/search/answer-text';
import { searchHref } from '@/components/search/url-state';
import type { ResultView } from '@/components/search/view-model';
import { Button, EmptyState, Highlighted, Notice, ToolLogo } from '@/components/verre';
import { useSourcePanel } from '@/components/verre/discussions/preview';
import { cn, nb } from '@/lib/verre';
import { scrollToTop } from '@/lib/verre/scroll';
import { AnswerCard } from './answer';
import { SearchExamples } from './welcome';

/**
 * Sous le champ et les filtres : la réponse de Leon à gauche, les résultats à droite (une ligne chacun : l'outil, le
 * titre, le passage trouvé) et leurs pages. La page (serveur) a tout calculé ; ici ne vit que le panneau de l'original :
 * une ligne, ou un numéro de la réponse, l'ouvre
 * sur le premier passage trouvé du résultat, avec ses autres passages trouvés dessous.
 */
export function SearchResults({
  q,
  page,
  pages,
  results,
  terms,
  count,
  unknownPeople,
  failed,
  answer,
}: {
  q: string;
  page: number;
  pages: number;
  results: ResultView[];
  /** les mots cherchés, repérés dans le texte de l'original */
  terms: string[];
  /** « 12 sources », « Environ 140 sources » : pour le lecteur d'écran */
  count: string;
  unknownPeople: string | null;
  /** la recherche a échoué */
  failed: boolean;
  /** la réponse en tête : première page, des résultats, un modèle branché */
  answer: boolean;
}) {
  const t = useTranslations('searchResults');
  const sources = useSourcePanel({ terms });

  const open = (n: number) => {
    const r = results[n - 1];
    const [first] = r?.passages ?? [];
    if (!r || !first) return;
    sources.open({
      n,
      passageId: first.passageId,
      title: r.title,
      url: r.url,
      kind: r.kind,
      others: r.passages,
    });
  };

  const notices = (
    <>
      {unknownPeople && (
        <Notice tone="warning" live="status">
          {unknownPeople}
        </Notice>
      )}
      {failed && (
        <Notice tone="error" live="alert">
          {nb(t('failed'))}
        </Notice>
      )}
      {!failed &&
        results.length === 0 &&
        (page === 1 ? (
          <EmptyState
            title={t('none')}
            description={t('noneDescription')}
            action={<SearchExamples />}
          />
        ) : (
          <EmptyState
            title={t('shortPage')}
            description={t('shortPageDescription')}
            action={
              <Button asChild size="sm" icon={ArrowLeft}>
                <Link href={searchHref({ q })}>{t('firstPage')}</Link>
              </Button>
            }
          />
        ))}
    </>
  );

  const list = results.length > 0 && (
    // pas de compte à l'écran (règle 2 du fondateur) : « Environ 140 sources » se lit au lecteur d'écran seulement
    <section aria-labelledby="resultats" className="min-w-0">
      <h2 id="resultats" className="mb-2 px-1 text-[13px] font-medium text-icon">
        {t('results')}
      </h2>
      {/* où la pagination pose le focus après un changement de page */}
      <span id="resultats-page" tabIndex={-1} className="sr-only">
        {count}
      </span>
      <ol className="space-y-2">
        {results.map((r, i) => {
          const [first] = r.passages;
          return (
            <motion.li
              key={r.sourceId}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 + i * 0.06, type: 'spring', stiffness: 420, damping: 34 }}
            >
              <button
                type="button"
                id={resultAnchorId(r.sourceId)}
                onClick={() => open(i + 1)}
                className="group flex w-full gap-3.5 rounded-2xl border border-line bg-sheet p-4 text-left transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-[0_14px_30px_-20px_rgba(15,15,13,0.35)]"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-selected text-[12px] font-semibold text-muted">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <ToolLogo kind={r.kind} size={16} />
                    <span className="truncate text-[14px] font-semibold text-fg">
                      {r.title?.trim() || t('untitled')}
                    </span>
                  </span>
                  {first && (
                    <span className="mt-1.5 line-clamp-2 text-[14px] leading-[1.5] text-muted">
                      <Highlighted text={first.snippet} />
                    </span>
                  )}
                </span>
              </button>
            </motion.li>
          );
        })}
      </ol>
      {pages > 1 && <Pages q={q} page={page} pages={pages} />}
    </section>
  );

  return (
    <>
      {answer ? (
        // la réponse à gauche, les résultats à droite ; l'une sous l'autre quand la page est étroite
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-start gap-8 max-[1000px]:grid-cols-[minmax(0,1fr)]">
          <AnswerCard key={q} q={q} results={results} onCite={open} />
          <div className="grid min-w-0 gap-6">
            {notices}
            {list}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          {notices}
          {list}
        </div>
      )}
      {sources.panel}
    </>
  );
}

/** Les pages, en numéros (cinq au plus autour de la page lue) ; une page changée remonte en haut et pose le focus sur les résultats. */
function Pages({ q, page, pages }: { q: string; page: number; pages: number }) {
  const common = useTranslations('common');
  const moved = useRef(false);
  // après le rendu de la nouvelle page (le lien cliqué a pu disparaître)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `page` déclenche le report du focus
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    document.getElementById('resultats-page')?.focus({ preventScroll: true });
  }, [page]);
  const from = Math.max(1, Math.min(page - 2, pages - 4));
  const shown = Array.from({ length: Math.min(5, pages) }, (_, i) => from + i);
  return (
    <nav aria-label={common('pagination')} className="mt-4 flex justify-center gap-1 text-[13px]">
      {shown.map((p) => (
        <Link
          key={p}
          href={searchHref({ q, page: p })}
          aria-label={common('pageOf', { page: p, pages })}
          aria-current={p === page ? 'page' : undefined}
          onClick={() => {
            moved.current = true;
            scrollToTop();
          }}
          className={cn(
            'flex size-8 items-center justify-center rounded-lg font-medium tabular-nums transition-colors max-shell:size-11',
            p === page ? 'bg-ink text-on-ink' : 'text-muted hover:bg-selected hover:text-fg',
          )}
        >
          {p}
        </Link>
      ))}
    </nav>
  );
}
