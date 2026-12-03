'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import {
  deleteDocumentAction,
  deleteFolderAction,
  readDocumentAction,
  shareDocumentAction,
} from '@/app/(app)/documents/actions';
import { toast } from '@/components/verre';
import { formatDate } from '@/lib/format';
import { nb } from '@/lib/verre';
import { DangerZone, Label, Rows, rise, Sheet } from './look';
import { FileMark, FolderIcon } from './marks';
import { type GroupOption, ShareChoice } from './partage';

export type DocumentRow = {
  id: string;
  title: string | null;
  createdAt: Date;
  ownerUserId: string;
  ownerName: string;
  folderId: string | null;
  folderName: string | null;
  ownerFormer: boolean;
  partage: string; // 'equipe', 'moi' ou l'id d'un groupe (listDocuments)
  reading: boolean; // son run d'indexation n'est pas fini (listDocuments)
};

// Les fichiers d'un même dossier et d'un même auteur, du plus récent au plus ancien.
export type FolderGroup = { key: string; id: string; name: string; documents: DocumentRow[] };

// Le nom d'un document à l'écran : sans l'extension (le logo dit déjà la sorte de fichier) ; dans un dossier, son
// chemin sous le dossier.
export const docName = (document: DocumentRow, untitled: string) => {
  const title = document.title || untitled;
  const prefix = document.folderName ? `${document.folderName}/` : '';
  const path = prefix && title.startsWith(prefix) ? title.slice(prefix.length) : title;
  return path.replace(/\.[a-z0-9]+$/i, '') || path;
};

// Enregistre un partage, et le dit (« Enregistré. » ou le refus).
function useShare() {
  const t = useTranslations('documents');
  return async (target: { id: string } | { folderId: string }, partage: string) => {
    const { ok } = await shareDocumentAction(target, partage).catch(() => ({ ok: false }));
    if (ok) toast(t('savedDot'));
    else toast.error(t('shareFailed'));
  };
}

/**
 * Un document : qui l'a ajouté, quand, son dossier, qui le voit (l'auteur le change ; un fichier d'un dossier se
 * partage avec son dossier), « Voir le texte » (le texte que Leon a lu, le fichier d'origine n'étant pas gardé),
 * « Supprimer » confirmé sur place : l'auteur, ou un administrateur pour le document d'un ancien membre (0042).
 */
export function DocSheet({
  document: live,
  viewerId,
  admin,
  groups,
  onClose,
  onDeleted,
}: {
  document: DocumentRow | null;
  viewerId: string;
  admin: boolean;
  groups: GroupOption[];
  onClose: () => void;
  onDeleted: (title: string) => void;
}) {
  const t = useTranslations('documents');
  const locale = useLocale();
  // le panneau qui se ferme garde son contenu le temps de glisser
  const last = useRef<DocumentRow | null>(null);
  if (live) last.current = live;
  const d = last.current;
  const [text, setText] = useState<{ id: string; text: string; cut: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();
  const [opening, startOpen] = useTransition();
  const share = useShare();
  if (!d) return null;
  const mine = d.ownerUserId === viewerId;
  const canDelete = mine || (admin && d.ownerFormer);
  const name = docName(d, t('untitled'));
  const shown = text?.id === d.id ? text : null;

  const close = () => {
    setText(null);
    setError(null);
    onClose();
  };
  const remove = () =>
    startDelete(async () => {
      const body = new FormData();
      body.set('id', d.id);
      const { ok } = await deleteDocumentAction(body).catch(() => ({ ok: false }));
      if (ok) onDeleted(name);
      else setError(t('deleteFailed'));
    });
  const open = () =>
    startOpen(async () => {
      setError(null);
      const read = await readDocumentAction(d.id).catch(() => null);
      if (read) setText({ id: d.id, ...read });
      else setError(t('readFailed'));
    });

  return (
    <Sheet
      open={live !== null}
      onOpenChange={(next) => !next && close()}
      picture={
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-line bg-sheet">
          <FileMark title={d.title} size={28} />
        </span>
      }
      title={nb(name)}
      sub={d.folderName ? t('folderOf', { name: d.folderName }) : t('document')}
      busy={deleting}
    >
      <AnimatePresence mode="wait" initial={false}>
        {shown ? (
          <motion.div
            key="t"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
          >
            <button
              type="button"
              onClick={() => setText(null)}
              className="mb-4 text-[14px] font-medium text-muted hover:text-fg"
            >
              ← {t('back')}
            </button>
            <div className="grid gap-3 rounded-2xl border border-line bg-sheet p-5 font-[Georgia,serif] text-[15px] leading-[1.7]">
              {shown.text
                .split(/\n{2,}/)
                .filter((part) => part.trim())
                .map((part, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: des paragraphes figés, lus une fois
                  <p key={i} className="whitespace-pre-wrap">
                    {part}
                  </p>
                ))}
            </div>
            {shown.cut && <p className="mt-3 text-[13px] text-muted">{t('textCut')}</p>}
          </motion.div>
        ) : (
          <motion.div
            key={`d-${d.id}`}
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
          >
            <Rows
              rows={[
                [
                  t('addedByLabel'),
                  mine
                    ? t('you')
                    : d.ownerFormer
                      ? t('formerOwner', { name: d.ownerName })
                      : nb(d.ownerName),
                ],
                [t('addedOn'), formatDate(d.createdAt, locale)],
                [t('folder'), d.folderName ? nb(d.folderName) : t('noFolder')],
              ]}
            />
            <div className="mt-6">
              <Label>{t('shareWith')}</Label>
              <ShareChoice
                key={d.partage}
                id="doc-share"
                value={d.partage}
                groups={groups}
                // un fichier d'un dossier se partage avec son dossier, d'un bloc
                disabled={!mine || d.folderId !== null}
                onChange={(partage) => void share({ id: d.id }, partage)}
              />
            </div>
            <button
              type="button"
              aria-busy={opening || undefined}
              onClick={opening ? undefined : open}
              className="mt-6 flex h-11 w-full items-center justify-center rounded-xl border border-line bg-sheet text-[14px] font-medium hover:border-line-strong aria-busy:cursor-progress aria-busy:text-muted"
            >
              {opening ? t('reading') : t('open')}
            </button>
            {error && (
              <p role="alert" className="mt-3 text-[13px] text-destructive">
                {error}
              </p>
            )}
            {canDelete && (
              <DangerZone
                key={d.id}
                label={t('delete')}
                text={nb(t('deleteAsk', { title: name }))}
                yes={t('delete')}
                busy={deleting}
                onYes={remove}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}

/**
 * Un dossier : ses fichiers (chacun ouvre son propre panneau : c'est là qu'un administrateur retire, un par un, ceux
 * d'un ancien membre), qui le voit (l'auteur le change d'un bloc), « Supprimer le dossier » pour l'auteur seul.
 */
export function FolderSheet({
  folder: live,
  viewerId,
  groups,
  onClose,
  onOpenDoc,
  onDeleted,
}: {
  folder: FolderGroup | null;
  viewerId: string;
  groups: GroupOption[];
  onClose: () => void;
  onOpenDoc: (id: string) => void;
  onDeleted: (name: string) => void;
}) {
  const t = useTranslations('documents');
  const locale = useLocale();
  const last = useRef<FolderGroup | null>(null);
  if (live) last.current = live;
  const f = last.current;
  const [deleting, startDelete] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const share = useShare();
  const latest = f?.documents[0];
  if (!f || !latest) return null;
  const mine = latest.ownerUserId === viewerId;
  const files = f.documents
    .map((d) => ({ d, name: docName(d, t('untitled')) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const remove = () =>
    startDelete(async () => {
      const body = new FormData();
      body.set('id', f.id);
      const { ok } = await deleteFolderAction(body).catch(() => ({ ok: false }));
      if (ok) onDeleted(f.name);
      else setError(t('deleteFailed'));
    });

  return (
    <Sheet
      open={live !== null}
      onOpenChange={(next) => {
        if (!next) {
          setError(null);
          onClose();
        }
      }}
      picture={
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-line bg-sheet">
          <FolderIcon className="size-7" />
        </span>
      }
      title={nb(f.name)}
      sub={t('folder')}
      busy={deleting}
    >
      <div key={f.key}>
        <Label>{t('files')}</Label>
        <div className="overflow-hidden rounded-2xl border border-line bg-sheet">
          {files.map(({ d, name }, i) => (
            <motion.button
              key={d.id}
              type="button"
              {...rise(i)}
              onClick={() => onOpenDoc(d.id)}
              className="flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left last:border-b-0 hover:bg-selected/60"
            >
              <FileMark title={d.title} size={20} />
              <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{nb(name)}</span>
              <span className="text-[13px] text-muted">
                {d.reading ? t('reading') : nb(d.ownerName)}
              </span>
            </motion.button>
          ))}
        </div>
        <div className="mt-6">
          <Label>{t('shareWith')}</Label>
          <ShareChoice
            key={latest.partage}
            id="folder-share"
            value={latest.partage}
            groups={groups}
            disabled={!mine}
            onChange={(partage) => void share({ folderId: f.id }, partage)}
          />
        </div>
        {error && (
          <p role="alert" className="mt-3 text-[13px] text-destructive">
            {error}
          </p>
        )}
        {mine && (
          <DangerZone
            label={t('deleteFolder')}
            text={nb(t('deleteFolderAsk', { name: f.name }))}
            yes={t('deleteFolder')}
            busy={deleting}
            onYes={remove}
          />
        )}
      </div>
    </Sheet>
  );
}
