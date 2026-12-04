'use client';

import Link from 'next/link';
import { useLocale } from 'next-intl';
import { EXAMPLES, EXAMPLES_EN } from '@/components/search/examples';
import { searchHref } from '@/components/search/url-state';
import { cn } from '@/lib/verre/cn';

/** Requête en code : la clé des filtres atténuée (`outil:`), la valeur et les phrases exactes en clair. */
export function QueryCode({ q, className }: { q: string; className?: string }) {
  return (
    <code
      className={cn(
        'inline-block max-w-full rounded-chip border border-line bg-glass-3 px-2 py-[3px] font-mono text-label whitespace-pre text-fg',
        className,
      )}
    >
      {(q.match(/"[^"]*"?|\s+|[^\s"]+/g) ?? []).map((part, i) => {
        const m = /^(\p{L}+:)(.+)$/u.exec(part);
        return m ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: morceaux d'une requête figée, dans l'ordre
          <span key={i}>
            <span className="text-muted">{m[1]}</span>
            {m[2]}
          </span>
        ) : (
          part
        );
      })}
    </code>
  );
}

/**
 * Une recherche sans résultat ne laisse pas dans une impasse : quatre recherches d'exemple, en code, qui montrent la
 * syntaxe des filtres. Un clic lance la recherche ; ce qu'elle cherche se lit au survol et au lecteur d'écran.
 */
export function SearchExamples() {
  const en = useLocale() === 'en';
  return (
    <ul className="flex flex-wrap gap-2">
      {(en ? EXAMPLES_EN : EXAMPLES).map((ex) => (
        <li key={ex.q}>
          <Link
            href={searchHref({ q: ex.q })}
            title={ex.hint}
            className="group/ex block rounded-chip transition-transform duration-150 active:translate-y-px"
          >
            <QueryCode
              q={ex.q}
              className="bg-sheet px-2.5 py-1.5 shadow-sheet transition-[border-color,box-shadow] duration-150 group-hover/ex:border-line-strong group-hover/ex:shadow-lift"
            />
            <span className="sr-only">{ex.hint}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
