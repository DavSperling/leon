'use client';

import {
  type Announcements,
  type CollisionDetection,
  closestCenter,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { EASE, Face, rise, SPRING } from '@/components/verre/documents/look';
import { DotPattern } from '@/components/verre/motion';
import { cn, nb } from '@/lib/verre';
import type { MemberRow } from '@/server/auth/members';

export type ChartMember = Pick<
  MemberRow,
  'id' | 'name' | 'managerId' | 'department' | 'job' | 'self'
> & { invited?: boolean };

// L'organigramme vu depuis une personne, comme Google et Microsoft : ses managers au-dessus (`chain`, du haut vers
// elle), sa rangée (elle et ses collègues, même manager), ses directs dans `children`. Sans manager, ou rattachée à
// quelqu'un qui n'est plus là, elle est dans la rangée des racines, celles qui ont une équipe d'abord.
export function orgView(members: ChartMember[], focusId: string | null) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const children = new Map<string, ChartMember[]>();
  for (const m of members)
    if (m.managerId && byId.has(m.managerId))
      children.set(m.managerId, [...(children.get(m.managerId) ?? []), m]);
  const byName = (a: ChartMember, b: ChartMember) => a.name.localeCompare(b.name, 'fr');
  for (const list of children.values()) list.sort(byName);
  const focus = byId.get(focusId ?? '') ?? members.find((m) => m.self) ?? members[0];
  const chain: ChartMember[] = [];
  for (
    let m = byId.get(focus?.managerId ?? '');
    m && m !== focus && !chain.includes(m);
    m = byId.get(m.managerId ?? '')
  )
    chain.unshift(m);
  const manager = chain.at(-1);
  const row = manager
    ? (children.get(manager.id) ?? [])
    : members
        .filter((m) => !m.managerId || !byId.has(m.managerId))
        .sort((a, b) => Number(children.has(b.id)) - Number(children.has(a.id)) || byName(a, b));
  return { focus, chain, row, children };
}

// L'arbre entier : en haut les racines qui ont une équipe ; à part, « Pas encore placés », ceux qui ne sont rattachés à
// personne et que personne n'a sous lui (le lecteur reste dans l'arbre si l'arbre serait vide). Une boucle écrite hors
// de Leon ne fait perdre personne : qui n'est pas atteint depuis une racine est aussi « pas encore placé ».
export function chartLayout(people: ChartMember[]) {
  const { children } = orgView(people, null);
  const ids = new Set(people.map((p) => p.id));
  const byName = (a: ChartMember, b: ChartMember) => a.name.localeCompare(b.name, 'fr');
  const roots = people.filter((p) => !p.managerId || !ids.has(p.managerId)).sort(byName);
  let top = roots.filter((p) => children.has(p.id));
  if (top.length === 0) {
    const first = roots.find((p) => p.self) ?? roots.find((p) => !p.invited);
    top = first ? [first] : [];
  }
  const reached = new Set<string>();
  const walk = (p: ChartMember) => {
    if (reached.has(p.id)) return;
    reached.add(p.id);
    for (const c of children.get(p.id) ?? []) walk(c);
  };
  for (const p of top) walk(p);
  const unplaced = people.filter((p) => !reached.has(p.id)).sort(byName);
  return { top, unplaced, children };
}

// L'arbre principal est celui du lecteur : la racine au-dessus de lui ; les autres racines vont dans « Rattachés à
// personne ». Le lecteur hors de l'arbre : la première racine.
export function splitRoots(
  top: ChartMember[],
  children: Map<string, ChartMember[]>,
): { main: ChartMember | undefined; others: ChartMember[] } {
  const holds = (p: ChartMember): boolean =>
    p.self || (children.get(p.id) ?? []).some((c) => holds(c));
  const main = top.find(holds) ?? top[0];
  return { main, others: top.filter((p) => p !== main) };
}

// Le premier mot d'un nom : « Ajouter sous Karim ».
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

type Ctx = {
  children: Map<string, ChartMember[]>;
  q: string;
  folded: boolean;
  dragging: string | null;
  admin: boolean;
  sub: (p: ChartMember) => string | null;
  open: (id: string) => void;
  add: (p: ChartMember) => void;
  accepts: (target: ChartMember | null) => boolean;
};

// La zone « rattaché à personne » ; les autres cibles portent l'identifiant d'une personne.
const NOBODY = 'nobody';

const hits = (p: ChartMember, q: string) =>
  !!q && p.name.toLocaleLowerCase().includes(q.toLocaleLowerCase());

function OrgNode({ p, depth, i, ctx }: { p: ChartMember; depth: number; i: number; ctx: Ctx }) {
  const t = useTranslations('team');
  const { setNodeRef, isOver } = useDroppable({ id: p.id, disabled: !ctx.accepts(p) });
  const drag = useDraggable({ id: p.id, disabled: !ctx.admin });
  const kids = ctx.children.get(p.id) ?? [];
  const hidden = ctx.folded && depth >= 1 && kids.length > 0;
  const hit = hits(p, ctx.q);
  return (
    <li>
      <motion.div
        ref={setNodeRef}
        initial={{ opacity: 0, y: 12, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 0.15 + depth * 0.18 + i * 0.05, ...SPRING }}
        className="group/node relative"
      >
        {hidden && (
          <span
            aria-hidden="true"
            className="absolute inset-x-2.5 -bottom-[7px] h-full rounded-2xl border border-line bg-sheet"
          />
        )}
        <motion.button
          type="button"
          ref={drag.setNodeRef}
          {...(ctx.admin ? { ...drag.attributes, ...drag.listeners } : {})}
          animate={{
            opacity: drag.isDragging ? 0.35 : ctx.q && !hit ? 0.35 : 1,
            scale: isOver ? 1.06 : hit ? 1.04 : 1,
          }}
          transition={SPRING}
          onClick={() => ctx.open(p.id)}
          className={cn(
            'relative inline-flex w-[188px] items-center gap-3 rounded-2xl border p-3 text-left shadow-[0_6px_18px_-12px_rgba(15,15,13,0.3)] transition-[border-color,box-shadow,background-color] hover:shadow-[0_14px_30px_-16px_rgba(15,15,13,0.35)]',
            isOver ? 'border-ink bg-mark-bg/40' : 'bg-sheet',
            !isOver &&
              (hit ? 'border-ink' : p.invited ? 'border-dashed border-line-strong' : 'border-line'),
            ctx.dragging && !isOver && 'border-line-strong',
          )}
        >
          <Face name={p.name} size={38} />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold">{nb(p.name)}</span>
            <span className="block truncate text-[12px] text-muted">{ctx.sub(p)}</span>
          </span>
        </motion.button>
        {ctx.admin && !p.invited && !ctx.dragging && (
          <button
            type="button"
            onClick={() => ctx.add(p)}
            aria-label={t('addUnder', { name: p.name })}
            className="group/plus absolute -bottom-3 left-1/2 z-10 flex h-6 -translate-x-1/2 items-center rounded-full border border-line bg-sheet px-[5px] text-muted opacity-0 shadow-[0_4px_10px_-6px_rgba(15,15,13,0.4)] transition-opacity group-hover/node:opacity-100 hover:border-ink hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="size-3 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M8 3.5v9M3.5 8h9" />
            </svg>
            <span className="max-w-0 overflow-hidden text-[12px] font-medium whitespace-nowrap transition-[max-width,margin] duration-300 group-hover/plus:mr-0.5 group-hover/plus:ml-1 group-hover/plus:max-w-[160px]">
              {t('addUnderShort', { name: firstName(p.name) })}
            </span>
          </button>
        )}
      </motion.div>
      {kids.length > 0 && !hidden && (
        <ul>
          {kids.map((k, ki) => (
            <OrgNode key={k.id} p={k} depth={depth + 1} i={ki} ctx={ctx} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ChipBody({ p, sub }: { p: ChartMember; sub: (p: ChartMember) => string | null }) {
  return (
    <>
      <Face name={p.name} size={32} />
      <div className="min-w-0">
        <div className="truncate text-[14px] font-medium">{nb(p.name)}</div>
        <div className="truncate text-[12px] text-muted">{sub(p)}</div>
      </div>
    </>
  );
}

function UnplacedChip({
  p,
  i,
  admin,
  sub,
  onOpen,
}: {
  p: ChartMember;
  i: number;
  admin: boolean;
  sub: (p: ChartMember) => string | null;
  onOpen: () => void;
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: p.id,
    disabled: !admin,
  });
  return (
    <motion.button
      type="button"
      ref={setNodeRef}
      {...(admin ? { ...attributes, ...listeners } : {})}
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: isDragging ? 0.35 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ delay: i * 0.04, ...SPRING }}
      onClick={onOpen}
      className={cn(
        'flex w-[220px] items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-sheet/60 p-3 text-left hover:bg-sheet',
        admin && 'cursor-grab touch-none active:cursor-grabbing',
      )}
    >
      <ChipBody p={p} sub={sub} />
    </motion.button>
  );
}

function NobodyZone() {
  const t = useTranslations('team');
  const { setNodeRef, isOver } = useDroppable({ id: NOBODY });
  return (
    <motion.div
      ref={setNodeRef}
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -8 }}
      transition={{ ease: EASE }}
      className={cn(
        'flex h-[60px] w-[260px] items-center justify-center rounded-2xl border-2 border-dashed text-[13px] font-medium transition-colors',
        isOver ? 'border-ink bg-mark-bg/40 text-fg' : 'border-line-strong text-muted',
      )}
    >
      {t('dropHere')}
    </motion.div>
  );
}

// Au pointeur, la cible est sous le pointeur (la maquette) ; au clavier, il n'y a pas de pointeur : la plus proche.
const detect: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);

/**
 * L'organigramme, au dessin de la maquette : l'arbre du lecteur sur un bureau à points, les autres racines sous
 * « Rattachés à personne », puis « Pas encore placés ». Un clic ouvre la fiche. Pour qui peut inviter : un « + » sous
 * chaque personne invite quelqu'un sous elle, et une personne glissée sur une autre passe sous elle (un invité aussi :
 * son manager s'applique à son arrivée ; la fiche le fait aussi, jamais le seul moyen). Pendant un glissement, « Déposer
 * ici : rattaché à personne » détache.
 */
export function OrgChart({
  people,
  sub,
  admin,
  q,
  onClearQ,
  importButton,
  onOpen,
  onAdd,
  onMove,
}: {
  people: ChartMember[];
  sub: (p: ChartMember) => string | null;
  admin: boolean;
  q: string;
  onClearQ: () => void;
  importButton: ReactNode;
  onOpen: (id: string) => void;
  onAdd: (p: ChartMember) => void;
  onMove: (memberId: string, managerId: string | null) => void;
}) {
  const t = useTranslations('team');
  const { top, unplaced, children } = chartLayout(people);
  const { main, others } = splitRoots(top, children);
  const [showAll, setShowAll] = useState(true);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Espace saisit ; Entrée reste le clic qui ouvre la fiche
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );
  const placed = people.filter((p) => !unplaced.includes(p));
  const noHit = !!q && !placed.some((p) => hits(p, q));
  const byId = (id: unknown) => people.find((p) => p.id === String(id));

  // Glisser une personne sous quelqu'un qui est déjà sous elle ferait une boucle : la cible ne s'allume pas (le
  // serveur le refuse de toute façon).
  const under = (id: string, root: string): boolean =>
    (children.get(root) ?? []).some((c) => c.id === id || under(id, c.id));
  const accepts = (target: ChartMember | null) =>
    dragging !== null &&
    (target === null
      ? byId(dragging)?.managerId != null
      : target.id !== dragging && !target.invited && !under(target.id, dragging));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const target = over.id === NOBODY ? null : byId(over.id);
    if (target === undefined || !accepts(target)) return;
    onMove(String(active.id), target?.id ?? null);
  };
  const name = (id: unknown) => byId(id)?.name ?? '';
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('dragStart', { name: name(active.id) }),
    onDragOver: ({ over }) =>
      over
        ? over.id === NOBODY
          ? t('dragOverNobody')
          : t('dragOver', { boss: name(over.id) })
        : undefined,
    onDragEnd: ({ active }) => t('dragEnd', { name: name(active.id) }),
    onDragCancel: ({ active }) => t('dragCancel', { name: name(active.id) }),
  };
  const ctx: Ctx = {
    children,
    q,
    folded: !showAll && !q,
    dragging,
    admin,
    sub,
    open: onOpen,
    add: onAdd,
    accepts,
  };
  const nobody = dragging !== null && accepts(null);
  const held = dragging ? byId(dragging) : undefined;

  return (
    <DndContext
      // un identifiant fixe : celui que dnd-kit tirerait diffère entre le serveur et le navigateur
      id="equipe-organigramme"
      sensors={sensors}
      collisionDetection={detect}
      onDragStart={({ active }) => setDragging(String(active.id))}
      onDragCancel={() => setDragging(null)}
      onDragEnd={onDragEnd}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t('dragHelp') } }}
    >
      <motion.div
        {...rise(1)}
        className="relative overflow-x-auto rounded-[22px] bg-selected px-6 pt-16 pb-12"
      >
        <DotPattern width={20} height={20} className="text-line-strong/60" />
        <div className="absolute top-4 right-4 left-4 z-10 flex items-center justify-between">
          <button
            type="button"
            aria-expanded={showAll}
            onClick={() => setShowAll(!showAll)}
            className="h-9 rounded-xl border border-line bg-sheet px-3.5 text-[13px] font-medium hover:border-line-strong"
          >
            {showAll ? t('hide') : t('showEveryone')}
          </button>
          {importButton}
        </div>
        <AnimatePresence>
          {noHit && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="relative mb-6 flex items-center justify-center gap-3 text-[14px] text-muted"
            >
              {nb(t('noHit', { q: q.trim() }))}
              <button
                type="button"
                onClick={onClearQ}
                className="font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
              >
                {t('clear')}
              </button>
            </motion.p>
          )}
        </AnimatePresence>
        {main && (
          <div className="org-tree relative mx-auto flex w-max min-w-full justify-center">
            <ul>
              <OrgNode p={main} depth={0} i={0} ctx={ctx} />
            </ul>
          </div>
        )}
        {others.length > 0 && (
          <div className="relative mt-10 flex flex-col items-center">
            <div className="mb-3 text-[13px] font-medium text-muted">{t('nobodyLinked')}</div>
            <div className="org-tree flex flex-wrap justify-center gap-y-4">
              {others.map((r, ri) => (
                <ul key={r.id}>
                  <OrgNode p={r} depth={0} i={ri} ctx={ctx} />
                </ul>
              ))}
            </div>
          </div>
        )}
      </motion.div>

      {(unplaced.length > 0 || nobody) && (
        <motion.aside {...rise(2)} aria-labelledby="pas-places" className="mt-6">
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span id="pas-places" className="text-[15px] font-semibold">
              {t('notPlaced')}
            </span>
            {admin && <span className="text-[13px] text-muted">{t('dragHint')}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AnimatePresence>
              {unplaced.map((p, i) => (
                <UnplacedChip
                  key={p.id}
                  p={p}
                  i={i}
                  admin={admin}
                  sub={sub}
                  onOpen={() => onOpen(p.id)}
                />
              ))}
              {nobody && <NobodyZone key="nobody" />}
            </AnimatePresence>
          </div>
        </motion.aside>
      )}

      {/* au-dessus de tout : un parent animé (transform, filter) décalerait la carte qui suit le pointeur */}
      {held &&
        createPortal(
          <DragOverlay dropAnimation={null}>
            <div className="flex w-[220px] rotate-[-2deg] cursor-grabbing items-center gap-3 rounded-2xl border border-ink bg-sheet p-3 text-fg shadow-[0_22px_40px_-16px_rgba(15,15,13,0.45)]">
              <ChipBody p={held} sub={sub} />
            </div>
          </DragOverlay>,
          document.body,
        )}
    </DndContext>
  );
}
