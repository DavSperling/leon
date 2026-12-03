'use client';

import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { toast as sonner } from 'sonner';
import { cn } from '@/lib/verre/cn';
import { nb } from '@/lib/verre/nb';
import { Btn, EASE, rise, Sheet, SPRING } from './look';

// La grille de l'Accueil (la maquette du 02/12) : des widgets en trois colonnes, chacun petit, moyen ou large.
// « Personnaliser » passe en mode édition : on les déplace (à la souris, au doigt, ou au clavier par la poignée), on
// change leur taille, on les retire, on en ajoute, « Par défaut » remet la disposition d'origine.

export type WidgetId = 'mails' | 'agenda' | 'point' | 'apropos' | 'docs' | 'agents' | 'outils';
export type Span = 1 | 2 | 3;
type Widget = { id: WidgetId; span: Span };

const DOT: Record<WidgetId, string> = {
  mails: 'bg-f1',
  agenda: 'bg-f3',
  point: 'bg-f4',
  apropos: 'bg-f2',
  docs: 'bg-f3',
  agents: 'bg-f2',
  outils: 'bg-f4',
};
// Tous les widgets, dans l'ordre du catalogue « Ajouter un widget » ; les trois derniers ne sont pas dans la disposition
// d'origine, et arrivent petits.
const ALL = Object.keys(DOT) as WidgetId[];
const DEFAULT: Widget[] = [
  { id: 'mails', span: 2 },
  { id: 'agenda', span: 1 },
  { id: 'point', span: 2 },
  { id: 'apropos', span: 1 },
];
const SPAN_OF: Record<WidgetId, Span> = {
  ...(Object.fromEntries(ALL.map((id) => [id, 1])) as Record<WidgetId, Span>),
  ...Object.fromEntries(DEFAULT.map((w) => [w.id, w.span])),
};
// Une taille ne vaut que sur trois colonnes : plus étroit, chaque widget prend toute la largeur.
const COLS: Record<Span, string> = {
  1: '',
  2: '@[56rem]:col-span-2',
  3: '@[56rem]:col-span-3',
};

// shortcut: la disposition est gardée dans ce navigateur (localStorage), pas avec le compte ; une colonne en base le
// jour où elle doit la suivre d'un appareil à l'autre.
const KEY = 'leon-accueil-widgets';
function readLayout(): Widget[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '');
    if (!Array.isArray(saved)) return DEFAULT;
    const seen = new Set<string>();
    const kept = saved.filter(
      (w): w is Widget =>
        typeof w?.id === 'string' &&
        w.id in DOT &&
        [1, 2, 3].includes(w.span) &&
        !seen.has(w.id) &&
        Boolean(seen.add(w.id)),
    );
    return kept.length > 0 ? kept : DEFAULT;
  } catch {
    return DEFAULT;
  }
}
function saveLayout(widgets: Widget[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(widgets));
  } catch {
    // stockage refusé (navigation privée) : la disposition vaut pour cette visite
  }
}

const SpanContext = createContext<Span>(2);
/** La taille du widget où l'on est dessiné : un widget petit se dessine plus serré. */
export const useSpan = () => useContext(SpanContext);

function Tile({
  widget,
  index,
  edit,
  title,
  onSpan,
  onRemove,
  children,
}: {
  widget: Widget;
  index: number;
  edit: boolean;
  title: string;
  onSpan: (span: Span) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('welcome.widgets');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.id,
    disabled: !edit,
  });
  return (
    <motion.section
      ref={setNodeRef}
      aria-labelledby={`widget-${widget.id}`}
      layout={!isDragging}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0, scale: isDragging ? 1.02 : 1 }}
      exit={{ opacity: 0, scale: 0.95, filter: 'blur(4px)', transition: { duration: 0.2 } }}
      transition={{ delay: edit ? 0 : 0.15 + index * 0.06, duration: 0.45, ease: EASE }}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        zIndex: isDragging ? 20 : undefined,
      }}
      className={cn(
        'relative flex min-w-0 flex-col rounded-2xl border bg-sheet p-5',
        COLS[widget.span],
        edit ? 'border-dashed border-line-strong' : 'border-line',
        isDragging && 'shadow-[0_30px_60px_-24px_rgba(15,15,13,0.45)]',
      )}
    >
      <div className="mb-4 flex h-8 items-center gap-2.5">
        <span aria-hidden="true" className={cn('size-2 rounded-full', DOT[widget.id])} />
        <h2
          id={`widget-${widget.id}`}
          className="flex-1 truncate text-[16px] font-semibold text-fg"
        >
          {title}
        </h2>
        <AnimatePresence>
          {edit && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.95 }}
              className="absolute -top-4 right-3 z-10 flex items-center gap-0.5 rounded-xl border border-line bg-sheet p-1 shadow-[0_10px_24px_-12px_rgba(15,15,13,0.35)]"
            >
              {/* biome-ignore lint/a11y/useSemanticElements: trois boutons dont un seul est enfoncé, nommés ensemble */}
              <div
                role="group"
                aria-label={t('size', { title })}
                className="flex rounded-lg bg-desk p-0.5"
              >
                {([1, 2, 3] as Span[]).map((span) => (
                  <button
                    key={span}
                    type="button"
                    aria-pressed={widget.span === span}
                    title={t(`spans.${span}`)}
                    onClick={() => onSpan(span)}
                    className={cn(
                      'relative h-7 w-8 rounded-md text-[12px] font-semibold',
                      widget.span === span ? 'text-fg' : 'text-muted hover:text-fg',
                    )}
                  >
                    {widget.span === span && (
                      <motion.span
                        layoutId={`taille-${widget.id}`}
                        className="absolute inset-0 rounded-md bg-sheet shadow-sm"
                        transition={SPRING}
                      />
                    )}
                    <span aria-hidden="true" className="relative">
                      {t(`letters.${span}`)}
                    </span>
                    <span className="sr-only">{t(`spans.${span}`)}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label={t('move', { title })}
                title={t('moveShort')}
                className="flex size-8 cursor-grab items-center justify-center rounded-lg text-muted hover:bg-desk hover:text-fg active:cursor-grabbing"
              >
                <GripVertical aria-hidden="true" className="size-4" />
              </button>
              <button
                type="button"
                aria-label={t('remove', { title })}
                title={t('removeShort')}
                onClick={onRemove}
                className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-destructive-soft hover:text-destructive"
              >
                <X aria-hidden="true" className="size-3.5" strokeWidth={1.8} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <SpanContext.Provider value={widget.span}>
        {/* en édition, le contenu ne répond plus : on déplace la carte, on ne l'utilise pas */}
        <div inert={edit || undefined} className={cn('min-w-0 flex-1', edit && 'select-none')}>
          {children}
        </div>
      </SpanContext.Provider>
    </motion.section>
  );
}

/**
 * L'Accueil en widgets : le bonjour et « Personnaliser » en haut, le champ et ses questions dessous (`head`), puis la
 * grille. `widgets` : le contenu de chaque widget que l'Accueil peut montrer ; un widget sans contenu (rien à en dire
 * pour cette personne) n'est ni montré ni proposé.
 */
export function HomeGrid({
  title,
  head,
  widgets,
}: {
  title: ReactNode;
  head: ReactNode;
  widgets: Partial<Record<WidgetId, ReactNode>>;
}) {
  const t = useTranslations('welcome.widgets');
  const [layout, setLayout] = useState<Widget[]>(DEFAULT);
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  // la disposition gardée par ce navigateur, une fois sur la page (le serveur ne la connaît pas)
  useEffect(() => setLayout(readLayout()), []);
  const save = (next: Widget[]) => {
    saveLayout(next);
    setLayout(next);
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const shown = layout.filter((w) => widgets[w.id] != null);
  const hidden = ALL.filter((id) => widgets[id] != null && !layout.some((w) => w.id === id));
  const name = (id: unknown) => t(`list.${id as WidgetId}.title`);
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('drag.start', { title: name(active.id) }),
    onDragOver: ({ active, over }) =>
      over ? t('drag.over', { title: name(active.id), place: name(over.id) }) : undefined,
    onDragEnd: ({ active }) => t('drag.end', { title: name(active.id) }),
    onDragCancel: ({ active }) => t('drag.cancel', { title: name(active.id) }),
  };
  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = layout.findIndex((w) => w.id === active.id);
    const to = layout.findIndex((w) => w.id === over.id);
    save(arrayMove(layout, from, to));
  };
  const remove = (id: WidgetId) => {
    const before = layout;
    save(layout.filter((w) => w.id !== id));
    sonner(nb(t('removed', { title: name(id) })), {
      action: { label: t('undo'), onClick: () => save(before) },
      classNames: {
        actionButton: 'ml-1 shrink-0 font-semibold underline underline-offset-4',
      },
    });
  };

  return (
    <div className="w-full">
      <div className="flex items-end gap-4">
        <div className="min-w-0 flex-1">{title}</div>
        <AnimatePresence mode="wait" initial={false}>
          {edit ? (
            <motion.div
              key="edition"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="flex flex-wrap items-center justify-end gap-2"
            >
              <Btn tone="quiet" className="px-3.5" onClick={() => save(DEFAULT)}>
                {t('reset')}
              </Btn>
              <Btn aria-haspopup="dialog" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" className="size-3.5" strokeWidth={2} />
                {t('add')}
              </Btn>
              <Btn tone="ink" onClick={() => setEdit(false)}>
                {t('done')}
              </Btn>
            </motion.div>
          ) : (
            <motion.div
              key="personnaliser"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
            >
              <Btn tone="quiet" className="px-3.5" onClick={() => setEdit(true)}>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-[17px]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                >
                  <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
                  <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
                  <rect x="3.5" y="13.5" width="17" height="7" rx="2" />
                </svg>
                {t('customize')}
              </Btn>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {head}

      <DndContext
        // un identifiant fixe : celui que dnd-kit tirerait diffère entre le serveur et le navigateur
        id="accueil-widgets"
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={{
          announcements,
          screenReaderInstructions: { draggable: t('drag.help') },
        }}
      >
        <SortableContext items={shown.map((w) => w.id)} strategy={rectSortingStrategy}>
          <div className="@container mt-9">
            <div className="grid grid-cols-1 gap-5 @[56rem]:grid-cols-3">
              <AnimatePresence mode="popLayout">
                {shown.map((widget, index) => (
                  <Tile
                    key={widget.id}
                    widget={widget}
                    index={index}
                    edit={edit}
                    title={name(widget.id)}
                    onSpan={(span) =>
                      save(layout.map((w) => (w.id === widget.id ? { ...w, span } : w)))
                    }
                    onRemove={() => remove(widget.id)}
                  >
                    {widgets[widget.id]}
                  </Tile>
                ))}
                {edit && (
                  <motion.button
                    key="ajouter"
                    type="button"
                    aria-haspopup="dialog"
                    layout
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    onClick={() => setAdding(true)}
                    className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong text-ui font-medium text-muted hover:border-fg hover:text-fg"
                  >
                    <span className="flex size-9 items-center justify-center rounded-full bg-desk">
                      <Plus aria-hidden="true" className="size-3.5" strokeWidth={2} />
                    </span>
                    {t('add')}
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </div>
        </SortableContext>
      </DndContext>

      <Sheet open={adding} onOpenChange={setAdding} title={t('add')} big>
        {hidden.length === 0 ? (
          <p className="text-lead text-muted">{t('allAdded')}</p>
        ) : (
          <ul className="space-y-2.5">
            {hidden.map((id, i) => (
              <motion.li key={id} {...rise(i)}>
                <button
                  type="button"
                  onClick={() => {
                    save([...layout, { id, span: SPAN_OF[id] }]);
                    setAdding(false);
                    setEdit(true);
                  }}
                  className="group flex w-full items-center gap-4 rounded-2xl border border-line bg-sheet p-4 text-left hover:border-line-strong"
                >
                  <span
                    aria-hidden="true"
                    className={cn('size-2.5 shrink-0 rounded-full', DOT[id])}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-lead font-semibold text-fg">{name(id)}</span>
                    <span className="block text-label text-muted">{t(`list.${id}.desc`)}</span>
                  </span>
                  <span className="flex h-8 items-center rounded-lg bg-desk px-3 text-label font-medium text-fg transition-colors group-hover:bg-ink group-hover:text-on-ink">
                    {t('addOne')}
                  </span>
                </button>
              </motion.li>
            ))}
          </ul>
        )}
      </Sheet>
    </div>
  );
}
