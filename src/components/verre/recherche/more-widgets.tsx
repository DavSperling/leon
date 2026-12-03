'use client';

import { ChevronRight } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { ToolLogo } from '@/components/verre';
import { FileMark } from '@/components/verre/documents/item-panel';
import type { ToolState } from '@/lib/home-tools';
import { PROVIDER_LABELS } from '@/lib/providers';
import { cn } from '@/lib/verre/cn';
import { rise } from './look';

// Les trois widgets que l'on ajoute depuis « Ajouter un widget » (la maquette du 02/12) : « Documents récents », « Vos
// agents », « Vos outils ». Tout vient de ce que les écrans Documents, Agents et Connexions lisent déjà (page.tsx) ;
// sans rien à montrer, une ligne calme.

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-ui text-muted">
      {children}
    </p>
  );
}

// Le nom d'un document sans son extension : le logo dit déjà la sorte de fichier (comme sur Documents).
const baseName = (title: string) => title.replace(/\.[a-z0-9]+$/i, '') || title;

/** « Documents récents » : les quatre derniers ajoutés ; un clic ouvre son panneau sur Documents. */
export function DocsWidget({ docs }: { docs: { id: string; title: string | null }[] }) {
  const t = useTranslations('welcome.more');
  if (docs.length === 0) return <Empty>{t('docsEmpty')}</Empty>;
  return (
    <ul className="-mx-2">
      {docs.map((doc) => (
        <li key={doc.id}>
          <Link
            href={`/documents?document=${doc.id}`}
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-desk"
          >
            <FileMark title={doc.title} size={20} />
            <span dir="auto" className="min-w-0 flex-1 truncate text-ui font-medium text-fg">
              {doc.title ? baseName(doc.title) : t('untitled')}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Ce qu'un agent a fait pour elle : un brouillon ou une relance prêts, dans sa boîte. */
export type AgentDone = { id: string; from: string | null; relance: boolean; kind: string };

/** « Vos agents » : ce que ses agents ont préparé pour elle, puis « Voir les agents ». */
export function AgentsWidget({ done }: { done: AgentDone[] }) {
  const t = useTranslations('welcome.more');
  return (
    <div>
      {done.length === 0 ? (
        <Empty>{t('agentsEmpty')}</Empty>
      ) : (
        <ul>
          {done.map((one, i) => (
            <motion.li key={one.id} {...rise(i)} className="flex items-center gap-3 py-2">
              <ToolLogo kind={one.kind} size={16} />
              <span className="min-w-0 flex-1 truncate text-ui text-fg">
                {t(one.relance ? 'relanceReady' : 'draftReady', {
                  name: one.from ?? '',
                  named: one.from ? 'yes' : 'no',
                })}
              </span>
            </motion.li>
          ))}
        </ul>
      )}
      <Link
        href="/agents"
        className="mt-2 inline-block text-label font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
      >
        {t('seeAgents')}
      </Link>
    </div>
  );
}

const DOT: Record<ToolState['state'], string> = {
  ok: 'bg-ok',
  paused: 'bg-line-strong',
  error: 'bg-destructive',
};

/** « Vos outils » : les outils branchés, chacun avec son état, puis ceux qu'elle doit reconnecter. */
export function ToolsWidget({ tools }: { tools: ToolState[] }) {
  const t = useTranslations('welcome.more');
  if (tools.length === 0) return <Empty>{t('toolsEmpty')}</Empty>;
  return (
    <div>
      <ul className="flex flex-wrap gap-2">
        {tools.map((tool) => (
          <li
            key={tool.id}
            title={PROVIDER_LABELS[tool.id]}
            className="relative flex size-10 items-center justify-center rounded-xl border border-line bg-sheet"
          >
            <ToolLogo kind={tool.id} size={20} />
            <span
              aria-hidden="true"
              className={cn(
                'absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-sheet',
                DOT[tool.state],
              )}
            />
            <span className="sr-only">
              {t(`toolState.${tool.state}`, { tool: PROVIDER_LABELS[tool.id] })}
            </span>
          </li>
        ))}
      </ul>
      {tools
        .filter((tool) => tool.reconnect)
        .map((tool) => (
          <Link
            key={tool.id}
            href={`/connections?outil=${tool.id}`}
            className="mt-3 flex w-full items-center gap-2.5 rounded-xl bg-destructive-soft px-3 py-2.5 text-left text-label font-medium text-destructive"
          >
            <ToolLogo kind={tool.id} size={16} />
            <span className="flex-1">{t('reconnect', { tool: PROVIDER_LABELS[tool.id] })}</span>
            <ChevronRight aria-hidden="true" className="size-3.5" strokeWidth={2} />
          </Link>
        ))}
    </div>
  );
}
