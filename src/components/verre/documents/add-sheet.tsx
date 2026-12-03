'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ChangeEvent, useRef, useState } from 'react';
import { addFileAction } from '@/app/(app)/documents/actions';
import { DotPattern } from '@/components/verre/motion';
import { DOCUMENT_ACCEPT, type DocumentErrorCode, FOLDER_MAX_FILES } from '@/lib/documents';
import { nb } from '@/lib/verre';
import { cn } from '@/lib/verre/cn';
import { readPicked } from './dropped-files';
import { Check, EASE, Label, Primary, rise, Secondary, Segmented, Sheet, Spinner } from './look';
import { FanOfFiles, FileMark, FolderIcon } from './marks';
import { type GroupOption, ShareChoice } from './partage';
import { NOTHING_STAGED, planOf, type Staged, stage } from './plan';

export type AddMode = 'files' | 'folder';
// Une ligne du compte rendu : ajouté, en partie, laissé de côté avant l'envoi (et pourquoi), ou refusé.
type Outcome = { key: string; name: string; res: 'ok' | 'part' | 'skip' | 'fail'; note?: string };

/**
 * « Ajouter des documents », au dessin de la maquette : des fichiers ou un dossier, choisis ici ou déposés n'importe où
 * sur la page ; qui les verra se choisit AVANT l'envoi (un fichier privé n'est jamais indexé pour l'équipe d'abord).
 * Puis l'envoi, un fichier à la fois (une requête est limitée à 12 Mo ; une erreur n'arrête pas les suivants), et le
 * compte rendu : ajoutés, en partie, ignorés, refusés. La liste se rafraîchit une fois à la fin.
 */
export function AddSheet({
  open,
  onClose,
  startMode,
  staged,
  onStage,
  sending,
  onSending,
  holding,
  groups,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  startMode: AddMode;
  staged: Staged;
  onStage: (next: Staged) => void;
  sending: boolean;
  onSending: (sending: boolean) => void;
  holding: boolean;
  groups: GroupOption[];
  onAdded: (count: number) => void;
}) {
  const t = useTranslations('documents');
  const router = useRouter();
  const [mode, setMode] = useState<AddMode>(startMode);
  const [partage, setPartage] = useState('equipe');
  const [phase, setPhase] = useState<'choose' | 'send' | 'report'>('choose');
  const [sent, setSent] = useState(0);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const plan = planOf(staged);
  const picked = staged.folders.length + staged.singles.length > 0;
  const tooMany = plan.uploads.length > FOLDER_MAX_FILES;
  const noneReadable = picked && plan.uploads.length === 0;

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = ''; // pour pouvoir choisir deux fois le même dossier
    onStage(stage(staged, readPicked(files)));
  };

  async function send() {
    if (sending || tooMany || plan.uploads.length === 0) return;
    const { uploads, skipped } = plan;
    const ids = plan.folders.map(() => crypto.randomUUID());
    const done: Outcome[] = [];
    onSending(true);
    setPhase('send');
    setSent(0);
    for (const [index, { file, path, folder }] of uploads.entries()) {
      const body = new FormData();
      body.set('file', file);
      body.set('partage', partage);
      if (folder) {
        body.set('folderId', ids[folder.index] as string);
        body.set('folderName', folder.name);
        body.set('path', folder.path);
      }
      // Une erreur réseau n'arrête pas les fichiers suivants.
      const state = await addFileAction(body).catch(() => null);
      const key = `u${index}`;
      if (!state || state.error) {
        const code: DocumentErrorCode = state?.error ?? 'failed';
        done.push({ key, name: path, res: 'fail', note: t(`errors.${code}`) });
      } else
        done.push({
          key,
          name: path,
          res: state.partial ? 'part' : 'ok',
          note: state.partial ? t('partialNote') : undefined,
        });
      setSent(index + 1);
    }
    skipped.forEach(({ path, why }, i) => {
      done.push({
        key: `s${i}`,
        name: path,
        res: 'skip',
        note: t(`skipNote.${why}`, { name: path }),
      });
    });
    setOutcomes(done);
    setPhase('report');
    onStage(NOTHING_STAGED);
    onSending(false);
    onAdded(done.filter((o) => o.res === 'ok' || o.res === 'part').length);
    router.refresh();
  }

  const section = (title: string, res: Outcome['res'], tone: string) => {
    const list = outcomes.filter((o) => o.res === res);
    if (!list.length) return null;
    return (
      <div className="mt-5 first:mt-0">
        <div className={cn('mb-2 text-[13px] font-semibold', tone)}>{title}</div>
        <div className="overflow-hidden rounded-2xl border border-line bg-sheet">
          {list.map((o, i) => (
            <motion.div
              key={o.key}
              {...rise(i)}
              className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0"
            >
              <FileMark title={o.name} size={20} />
              <div className="min-w-0 flex-1">
                {/* ignoré : la note dit déjà le nom */}
                <div className="truncate text-[14px] font-medium">
                  {nb(res === 'skip' ? (o.note ?? o.name) : o.name)}
                </div>
                {o.note && res !== 'skip' && (
                  <div className="text-[13px] text-muted">{nb(o.note)}</div>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    );
  };

  // Ce qui est choisi, par dossier puis les fichiers seuls : un titre, et « Changer » sur le premier.
  const groupsPicked = [
    ...staged.folders.map((f) => ({ name: f.name, folder: true, files: f.files })),
    ...(staged.singles.length
      ? [{ name: t('pickedFiles'), folder: false, files: staged.singles }]
      : []),
  ];

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      width={500}
      locked={sending}
      busy={sending}
      title={phase === 'report' ? t('addedTitle') : t('addTitle')}
    >
      <input
        ref={filesInput}
        type="file"
        multiple
        hidden
        accept={DOCUMENT_ACCEPT}
        onChange={pick}
      />
      {/* `webkitdirectory` n'existe pas dans les types de React : posé par un objet d'attributs. */}
      <input
        ref={folderInput}
        type="file"
        multiple
        hidden
        onChange={pick}
        {...{ webkitdirectory: '' }}
      />
      <AnimatePresence mode="wait" initial={false}>
        {phase === 'choose' && (
          <motion.div
            key="choose"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.25, ease: EASE }}
          >
            <Segmented<AddMode>
              id="add-mode"
              label={t('addTitle')}
              value={mode}
              onChange={(v) => {
                setMode(v);
                onStage(NOTHING_STAGED);
              }}
              options={[
                { v: 'files', label: t('modeFiles') },
                { v: 'folder', label: t('modeFolder') },
              ]}
            />
            <AnimatePresence mode="wait" initial={false}>
              {!picked ? (
                <motion.div
                  key="drop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className={cn(
                    'relative mt-5 flex flex-col items-center overflow-hidden rounded-[20px] border-2 border-dashed px-6 pt-9 pb-8 text-center transition-colors',
                    holding ? 'border-ink bg-mark-bg/25' : 'border-line-strong/70 bg-selected',
                  )}
                >
                  <DotPattern
                    width={20}
                    height={20}
                    className="text-line-strong/60 [mask-image:radial-gradient(220px_circle_at_50%_40%,white,transparent)]"
                  />
                  <FanOfFiles spread={holding} />
                  <div className="relative mt-5 text-[16px] font-semibold">
                    {mode === 'files' ? t('dropFiles') : t('dropFolder')}
                  </div>
                  <div id="formats-documents" className="relative mt-1 text-[13px] text-muted">
                    {nb(t('formats'))}
                  </div>
                  <Secondary
                    className="relative mt-5"
                    aria-describedby="formats-documents"
                    onClick={() => (mode === 'files' ? filesInput : folderInput).current?.click()}
                  >
                    {mode === 'files' ? t('chooseFiles') : t('chooseFolder')}
                  </Secondary>
                </motion.div>
              ) : (
                <motion.div
                  key="list"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mt-5"
                >
                  {groupsPicked.map((g, gi) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: deux dossiers du même nom peuvent être déposés
                    <div key={`${g.name}-${gi}`} className="mt-4 first:mt-0">
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
                          {g.folder && <FolderIcon className="size-4" />}
                          <span className="truncate">{nb(g.name)}</span>
                        </span>
                        {gi === 0 && (
                          <button
                            type="button"
                            onClick={() => onStage(NOTHING_STAGED)}
                            className="text-[13px] font-medium text-muted hover:text-fg"
                          >
                            {t('change')}
                          </button>
                        )}
                      </div>
                      <div className="overflow-hidden rounded-2xl border border-line bg-sheet">
                        {g.files.map((p, i) => (
                          <motion.div
                            // biome-ignore lint/suspicious/noArrayIndexKey: deux fichiers du même nom peuvent venir de deux dossiers
                            key={`${p.path}-${i}`}
                            {...rise(Math.min(i, 12))}
                            className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0"
                          >
                            <FileMark title={p.path} size={20} />
                            <span className="truncate text-[14px] font-medium">{nb(p.path)}</span>
                          </motion.div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {(tooMany || noneReadable) && (
                    <p role="alert" className="mt-3 text-[13px] leading-[1.5] text-destructive">
                      {nb(
                        tooMany
                          ? t('tooManyFiles', { count: plan.uploads.length, max: FOLDER_MAX_FILES })
                          : t('noReadableFiles'),
                      )}
                    </p>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
            <div className="mt-6">
              <Label>{t('shareWith')}</Label>
              <ShareChoice id="add-share" value={partage} groups={groups} onChange={setPartage} />
            </div>
            <Primary
              className="mt-7 h-12 w-full justify-center"
              disabled={plan.uploads.length === 0 || tooMany}
              onClick={() => void send()}
            >
              {t('send')}
            </Primary>
          </motion.div>
        )}

        {phase === 'send' && (
          <motion.div
            key="send"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.25, ease: EASE }}
          >
            <div className="flex items-baseline justify-between">
              <span className="text-[15px] font-semibold" aria-live="polite">
                {t('sending', { done: sent, total: plan.uploads.length })}
              </span>
              <span className="flex items-center gap-2 text-[13px] text-muted">
                <Spinner className="size-3" /> {t('reading')}
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-selected">
              <motion.div
                className="h-full rounded-full bg-ink"
                initial={{ width: '4%' }}
                animate={{ width: `${Math.max(4, (sent / plan.uploads.length) * 100)}%` }}
                transition={{ duration: 0.5, ease: EASE }}
              />
            </div>
            <div className="mt-6 overflow-hidden rounded-2xl border border-line bg-sheet">
              {plan.uploads.map((p, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: l'ordre de l'envoi, figé pendant l'envoi
                  key={i}
                  className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0"
                >
                  <FileMark title={p.path} size={20} />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-[14px] font-medium transition-colors',
                      i < sent ? 'text-fg' : 'text-muted',
                    )}
                  >
                    {nb(p.path)}
                  </span>
                  <span className="flex w-5 justify-end">
                    {i < sent ? (
                      <Check className="text-success" />
                    ) : i === sent ? (
                      <Spinner className="size-3 text-muted" />
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {phase === 'report' && (
          <motion.div
            key="report"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
          >
            {section(t('sectionAdded'), 'ok', 'text-success')}
            {section(t('sectionPartial'), 'part', 'text-warning')}
            {section(t('sectionSkipped'), 'skip', 'text-muted')}
            {section(t('sectionFailed'), 'fail', 'text-destructive')}
            <Primary data-autofocus className="mt-8 h-12 w-full justify-center" onClick={onClose}>
              {t('close')}
            </Primary>
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}
