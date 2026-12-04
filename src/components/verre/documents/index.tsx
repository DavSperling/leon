'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from '@/components/verre';
import { DotPattern } from '@/components/verre/motion';
import { nb } from '@/lib/verre';
import { cn } from '@/lib/verre/cn';
import { type AddMode, AddSheet } from './add-sheet';
import { readDropped } from './dropped-files';
import { EASE, Face, PageTitle, Primary, rise, Search } from './look';
import { FanOfFiles, FileMark, FolderIcon } from './marks';
import { type GroupOption, usePartageCaption } from './partage';
import { NOTHING_STAGED, type Staged, stage } from './plan';
import { DocSheet, type DocumentRow, docName, type FolderGroup, FolderSheet } from './sheets';

// Les documents seuls d'abord, puis un dossier par dossier. Le dossier se reconnaît à son identifiant ET à son auteur :
// un identifiant repris par un autre membre reste à part.
export function groupDocuments(documents: DocumentRow[]): {
  loose: DocumentRow[];
  folders: FolderGroup[];
} {
  const loose: DocumentRow[] = [];
  const folders = new Map<string, FolderGroup>();
  for (const document of documents) {
    if (!document.folderId) {
      loose.push(document);
      continue;
    }
    const key = `${document.ownerUserId}:${document.folderId}`;
    let folder = folders.get(key);
    if (!folder) {
      folder = { key, id: document.folderId, name: document.folderName ?? '', documents: [] };
      folders.set(key, folder);
    }
    folder.documents.push(document);
  }
  return { loose, folders: [...folders.values()] };
}

// « 28 nov. » : le jour d'ajout, à Paris.
const shortDay = (date: Date, locale: string) =>
  new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'fr-FR', {
    timeZone: 'Europe/Paris',
    day: 'numeric',
    month: 'short',
  }).format(date);

// Tant qu'un document est en lecture, la liste se relit ; pas plus de trois minutes d'affilée.
const READING_POLL_MS = 4000;
const READING_POLL_MAX_MS = 180_000;

type Open = { doc: string } | { folder: string } | null;

/**
 * Documents, au dessin de la maquette du 02/12 : la zone où déposer, les documents seuls, puis chaque dossier, replié
 * ou non ; une ligne ouvre son panneau. Un fichier ou un dossier déposé n'importe où sur la page attend dans « Ajouter
 * des documents », où l'on choisit qui le verra avant de l'envoyer.
 */
export function Documents({
  documents,
  viewerId,
  admin,
  groups,
}: {
  documents: DocumentRow[];
  viewerId: string;
  admin: boolean;
  groups: GroupOption[];
}) {
  const t = useTranslations('documents');
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const caption = usePartageCaption(groups);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const [closed, setClosed] = useState<string[]>([]);
  const [add, setAdd] = useState<{ mode: AddMode; session: number; open: boolean }>({
    mode: 'files',
    session: 0,
    open: false,
  });
  const [staged, setStaged] = useState<Staged>(NOTHING_STAGED);
  const [sending, setSending] = useState(false);
  const [holding, setHolding] = useState(false);
  // « Tout neuf » : ce qui n'était pas là à l'arrivée sur la page
  const [known] = useState(() => new Set(documents.map((d) => d.id)));
  const startAdd = (mode: AddMode) =>
    setAdd((a) => (a.open ? a : { mode, session: a.session + 1, open: true }));

  // ?document=<id> (la palette, une source) ouvre son panneau : un document, ou un dossier par son identifiant. Une
  // fois par lien : la liste qui se relit ne le rouvre pas.
  const wanted = params.get('document');
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted || handled.current === wanted) return;
    handled.current = wanted;
    const doc = documents.find((d) => d.id === wanted);
    const folder = doc
      ? undefined
      : documents.find((d) => d.folderId === wanted && d.folderId !== null);
    if (doc) setOpen({ doc: doc.id });
    else if (folder) setOpen({ folder: `${folder.ownerUserId}:${folder.folderId}` });
  }, [wanted, documents]);

  const close = () => {
    setOpen(null);
    if (wanted) {
      handled.current = null;
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  // Un document en lecture : la page se relit jusqu'à ce que Leon l'ait lu (borné).
  const anyReading = documents.some((d) => d.reading);
  useEffect(() => {
    if (!anyReading) return;
    const start = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - start > READING_POLL_MAX_MS) clearInterval(timer);
      else router.refresh();
    }, READING_POLL_MS);
    return () => clearInterval(timer);
  }, [anyReading, router]);

  // Un fichier ou un dossier déposé n'importe où sur la page : il attend dans « Ajouter des documents ». Ses entrées se
  // prennent pendant l'événement (elles ne valent qu'alors).
  useEffect(() => {
    const held = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'));
    const over = (e: DragEvent) => {
      if (!held(e)) return;
      e.preventDefault(); // sinon le navigateur ouvre le fichier déposé
      if (e.dataTransfer) e.dataTransfer.dropEffect = sending ? 'none' : 'copy';
      if (!sending) setHolding(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setHolding(false);
    };
    const drop = (e: DragEvent) => {
      if (!held(e) || !e.dataTransfer) return;
      e.preventDefault();
      setHolding(false);
      if (sending) return;
      const entries = [...e.dataTransfer.items].flatMap((item) =>
        item.kind === 'file' ? (item.webkitGetAsEntry() ?? item.getAsFile() ?? []) : [],
      );
      void readDropped(entries).then((dropped) => {
        setStaged((current) => stage(current, dropped));
        setOpen(null);
        const mode: AddMode = dropped.folders.length > 0 ? 'folder' : 'files';
        setAdd((a) => (a.open ? a : { mode, session: a.session + 1, open: true }));
      });
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [sending]);

  const needle = q.trim().toLocaleLowerCase();
  const shown = documents.filter(
    (d) =>
      !needle ||
      (d.title ?? '').toLocaleLowerCase().includes(needle) ||
      (d.folderName ?? '').toLocaleLowerCase().includes(needle),
  );
  const { loose, folders } = groupDocuments(shown);
  const all = groupDocuments(documents).folders;

  // Ce qui est ouvert se relit dans la liste du moment : parti (supprimé ailleurs), son panneau se ferme.
  const openDoc = (open && 'doc' in open && documents.find((d) => d.id === open.doc)) || null;
  const openFolder = (open && 'folder' in open && all.find((f) => f.key === open.folder)) || null;

  const deleted = (name: string) => {
    close();
    toast(t('deleted', { title: name }));
  };

  const row = (d: DocumentRow, i: number) => (
    <motion.button
      layout
      key={d.id}
      type="button"
      {...rise(i)}
      exit={{ opacity: 0, height: 0 }}
      onClick={() => setOpen({ doc: d.id })}
      className="group flex w-full items-center gap-4 border-b border-line px-4 py-3 text-left last:border-b-0 hover:bg-selected/60"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sheet">
        <FileMark title={d.title} size={20} />
      </span>
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
        {nb(docName(d, t('untitled')))}
      </span>
      {d.reading ? (
        <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-[12px] font-medium text-warning">
          {t('reading')}
        </span>
      ) : (
        !known.has(d.id) && (
          <span className="rounded-full bg-f2/20 px-2.5 py-0.5 text-[12px] font-medium text-success">
            {t('fresh')}
          </span>
        )
      )}
      <span className="w-[170px] truncate text-[13px] text-muted max-md:hidden">
        {caption(d.partage)}
      </span>
      <span className="flex w-[150px] items-center gap-2 text-[13px] text-muted max-md:hidden">
        <Face name={d.ownerName} size={22} />
        <span className="truncate">{nb(d.ownerName)}</span>
      </span>
      <span className="w-[80px] text-right text-[13px] text-muted max-sm:hidden">
        {shortDay(d.createdAt, locale)}
      </span>
    </motion.button>
  );

  return (
    <>
      <PageTitle title={t('title')}>
        {documents.length > 0 && (
          <div className="flex items-center gap-2 max-sm:w-full">
            <Search label={t('search')} value={q} onChange={setQ} />
            <Primary onClick={() => startAdd('files')}>{t('add')}</Primary>
          </div>
        )}
      </PageTitle>

      {documents.length === 0 ? (
        <EmptyLibrary holding={holding} onAdd={() => startAdd('files')} />
      ) : (
        <>
          <motion.div
            {...rise(1)}
            className={cn(
              'group relative mt-8 flex h-[150px] items-center justify-center gap-8 overflow-hidden rounded-[22px] border-2 border-dashed transition-colors',
              holding ? 'border-ink bg-mark-bg/25' : 'border-line-strong/70 bg-selected',
            )}
          >
            <DotPattern
              width={20}
              height={20}
              className="text-line-strong/60 [mask-image:radial-gradient(360px_circle_at_50%_50%,white,transparent)]"
            />
            <span className="max-sm:hidden">
              <FanOfFiles spread={holding} />
            </span>
            <div className="relative">
              <div className="text-[17px] font-semibold">
                {holding ? nb(t('dropHere')) : nb(t('dropZone'))}
              </div>
              <div className="mt-1 text-[14px] text-muted">{nb(t('formats'))}</div>
              <button
                type="button"
                onClick={() => startAdd('files')}
                className="mt-3 text-[14px] font-medium underline decoration-line-strong underline-offset-4 hover:decoration-fg"
              >
                {t('chooseFiles')}
              </button>
            </div>
          </motion.div>

          <div className="mt-8 space-y-4">
            {loose.length > 0 && (
              <motion.section
                {...rise(2)}
                className="overflow-hidden rounded-2xl border border-line bg-sheet"
              >
                <AnimatePresence initial={false}>{loose.map(row)}</AnimatePresence>
              </motion.section>
            )}
            {folders.map((f, fi) => {
              const isOpen = !closed.includes(f.key);
              const toggle = () =>
                setClosed((c) => (isOpen ? [...c, f.key] : c.filter((x) => x !== f.key)));
              return (
                <motion.section
                  key={f.key}
                  {...rise(3 + fi)}
                  className="overflow-hidden rounded-2xl border border-line bg-sheet"
                >
                  {/* biome-ignore lint/a11y/noStaticElementInteractions: la bande entière replie, au clavier c'est la flèche */}
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: la flèche est le bouton du clavier */}
                  <div
                    onClick={toggle}
                    className="flex w-full cursor-pointer items-center gap-3 bg-selected/50 px-4 py-2.5"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={
                        isOpen ? t('fold', { name: f.name }) : t('unfold', { name: f.name })
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle();
                      }}
                      className="-m-1 flex p-1"
                    >
                      <motion.svg
                        aria-hidden="true"
                        animate={{ rotate: isOpen ? 90 : 0 }}
                        viewBox="0 0 16 16"
                        className="size-3.5 text-muted"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="m6 4 4 4-4 4" />
                      </motion.svg>
                    </button>
                    <FolderIcon />
                    <span className="min-w-0 flex-1 truncate">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen({ folder: f.key });
                        }}
                        className="text-[15px] font-semibold decoration-line-strong underline-offset-4 hover:underline"
                      >
                        {nb(f.name)}
                      </button>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen({ folder: f.key });
                      }}
                      aria-label={t('folderOf', { name: f.name })}
                      className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-sheet hover:text-fg"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        className="size-4"
                        fill="currentColor"
                      >
                        <circle cx="3.5" cy="8" r="1.3" />
                        <circle cx="8" cy="8" r="1.3" />
                        <circle cx="12.5" cy="8" r="1.3" />
                      </svg>
                    </button>
                  </div>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: 'auto' }}
                        exit={{ height: 0 }}
                        transition={{ duration: 0.3, ease: EASE }}
                        className="overflow-hidden border-t border-line"
                      >
                        {f.documents.map(row)}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.section>
              );
            })}
            {shown.length === 0 && (
              <p className="flex items-center gap-3 text-[15px] text-muted">
                {nb(t('noMatchDot', { q: q.trim() }))}
                <button
                  type="button"
                  onClick={() => setQ('')}
                  className="font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
                >
                  {t('clear')}
                </button>
              </p>
            )}
          </div>
        </>
      )}

      <DocSheet
        document={openDoc}
        viewerId={viewerId}
        admin={admin}
        groups={groups}
        onClose={close}
        onDeleted={deleted}
      />
      <FolderSheet
        folder={openFolder}
        viewerId={viewerId}
        groups={groups}
        onClose={close}
        onOpenDoc={(id) => {
          setOpen(null);
          setTimeout(() => setOpen({ doc: id }), 250);
        }}
        onDeleted={deleted}
      />
      <AddSheet
        key={add.session}
        open={add.open}
        startMode={add.mode}
        onClose={() => {
          setAdd((a) => ({ ...a, open: false }));
          setStaged(NOTHING_STAGED);
        }}
        staged={staged}
        onStage={setStaged}
        sending={sending}
        onSending={setSending}
        holding={holding}
        groups={groups}
        onAdded={(count) =>
          count > 0 && toast(count > 1 ? t('addedMany', { count }) : t('addedOne'))
        }
      />
    </>
  );
}

/** La bibliothèque vide : l'éventail, une phrase, « Ajouter un document ». */
function EmptyLibrary({ holding, onAdd }: { holding: boolean; onAdd: () => void }) {
  const t = useTranslations('documents');
  return (
    <motion.div
      {...rise(1)}
      className="relative mt-8 flex flex-col items-center overflow-hidden rounded-[22px] border border-line bg-sheet px-8 pt-16 pb-14 text-center"
    >
      <DotPattern
        width={20}
        height={20}
        className="text-line-strong/50 [mask-image:radial-gradient(300px_circle_at_50%_30%,white,transparent)]"
      />
      <FanOfFiles spread={holding} />
      <div className="relative mt-7 text-[20px] font-semibold tracking-[-0.01em]">
        {nb(holding ? t('dropHere') : t('emptyLibrary'))}
      </div>
      <p className="relative mt-2 max-w-[27rem] text-[15px] leading-[1.55] text-muted">
        {nb(t('emptyLead'))}
      </p>
      <Primary className="relative mt-7" onClick={onAdd}>
        {t('add')}
      </Primary>
    </motion.div>
  );
}
