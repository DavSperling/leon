'use client';

import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import {
  buildFicheAction,
  correctFicheLineAction,
  retireFicheLineAction,
} from '@/app/(app)/settings/actions';
import { toast } from '@/components/verre';
import { TextShimmer } from '@/components/verre/motion';
import { FICHE_MAX, linesOf } from '@/lib/fiche-view';
import { cn } from '@/lib/verre';
import { nb } from '@/lib/verre/nb';
import type { FicheLine } from '@/server/portrait/fiche';
import type { FicheScreen, FicheSource } from '@/server/portrait/screen';
import { Btn, Card, inputCls, Line, LineEditor, rise } from './bits';
import { SourceThing } from './source-thing';

// L'onglet « Ma fiche » des réglages, dessin de la maquette du 02/12 : ce que Leon a compris du travail de la personne
// (portrait/) en trois cartes, son rôle, ses tâches répétées et les préférences d'écriture acceptées sur l'Accueil.
// Chaque ligne se corrige sur place et se retire ; une préférence se retire seulement. Les mesures calculées sur ses
// mails restent enregistrées, sans s'afficher. Le bouton du haut suit l'état de la construction (FicheEtat).

type Result = { ok: true } | { error: string };
type ErrorKey = 'errorNotFound' | 'errorInvalid' | 'errorFailed';

export const errorOf = (code: string): ErrorKey =>
  code === 'introuvable' ? 'errorNotFound' : code === 'invalide' ? 'errorInvalid' : 'errorFailed';

// Un appel qui échoue (réseau) est une erreur comme une autre.
const attempt = async (call: () => Promise<Result>): Promise<Result> => {
  try {
    return await call();
  } catch {
    return { error: 'echec' };
  }
};

// Le trait de surligneur des titres de la maquette : une demi-hauteur sous les mots, une couleur par carte.
const SECS = [
  { id: 'role', title: 'roleTitle', color: 'rgba(90,174,255,.45)' },
  { id: 'tache', title: 'tasksTitle', color: 'rgba(68,217,138,.45)' },
  { id: 'preference', title: 'preferencesTitle', color: 'rgba(255,111,176,.4)' },
] as const;

function useSettle() {
  const t = useTranslations('fiche');
  const router = useRouter();
  return (result: Result) => {
    if ('ok' in result) return true;
    const error = errorOf(result.error);
    toast.error(nb(t(error)));
    if (error === 'errorNotFound') router.refresh();
    return false;
  };
}

// Une tâche se corrige en deux champs (titre, détail) : le dessin de LineEditor, sur deux lignes.
function TaskEditor({
  draft,
  setDraft,
  onSave,
  onCancel,
  busy,
}: {
  draft: Record<string, string>;
  setDraft: (d: Record<string, string>) => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const t = useTranslations('fiche');
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onSave();
    }
    if (e.key === 'Escape') onCancel();
  };
  return (
    <div className="space-y-2">
      <input
        // biome-ignore lint/a11y/noAutofocus: la correction s'ouvre sur un clic, le curseur y va
        autoFocus
        aria-label={t('fieldTitle')}
        value={draft.titre ?? ''}
        maxLength={FICHE_MAX.titre}
        onChange={(e) => setDraft({ ...draft, titre: e.target.value })}
        onKeyDown={keys}
        className={inputCls}
      />
      <div className="flex items-center gap-2 max-sm:flex-wrap">
        <input
          aria-label={t('fieldDetail')}
          placeholder={t('fieldDetail')}
          value={draft.detail ?? ''}
          maxLength={FICHE_MAX.detail}
          onChange={(e) => setDraft({ ...draft, detail: e.target.value })}
          onKeyDown={keys}
          className={inputCls}
        />
        <Btn kind="primary" busy={busy} disabled={!(draft.titre ?? '').trim()} onClick={onSave}>
          {t('save')}
        </Btn>
        <Btn kind="quiet" onClick={onCancel}>
          {t('cancel')}
        </Btn>
      </div>
    </div>
  );
}

// Les sources où on la voit faire une tâche, celles qu'elle voit encore.
type Source = FicheSource & { id: string };

function FicheRow({ line, sources }: { line: FicheLine; sources: Source[] }) {
  const t = useTranslations('fiche');
  const settle = useSettle();
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, startSaving] = useTransition();
  const [removing, startRemoving] = useTransition();
  const textId = `ligne-${line.id}`;
  const valeur = line.valeur as Record<string, unknown>;
  const editable = line.genre === 'role' || line.genre === 'tache';

  const startEditing = () =>
    setDraft(
      line.genre === 'tache'
        ? { titre: String(valeur.titre ?? ''), detail: String(valeur.detail ?? '') }
        : { texte: String(valeur.texte ?? '') },
    );
  const save = () =>
    startSaving(async () => {
      if (!draft) return;
      const result = await attempt(() => correctFicheLineAction({ id: line.id, champs: draft }));
      if (settle(result)) {
        toast.success(t('saved'));
        setDraft(null);
      }
    });
  const remove = () =>
    startRemoving(async () => {
      const result = await attempt(() => retireFicheLineAction(line.id));
      if (settle(result)) toast.success(t('removed'));
    });

  const editor =
    draft &&
    (line.genre === 'tache' ? (
      <TaskEditor
        draft={draft}
        setDraft={setDraft}
        onSave={save}
        onCancel={() => setDraft(null)}
        busy={saving}
      />
    ) : (
      <LineEditor
        label={t('fieldRole')}
        value={draft.texte ?? ''}
        onChange={(texte) => setDraft({ texte })}
        onSave={save}
        onCancel={() => setDraft(null)}
        busy={saving}
        maxLength={FICHE_MAX.role}
      />
    ));

  return (
    <Line
      textId={textId}
      editor={editor || undefined}
      actions={
        <>
          {sources.length > 0 && (
            <Btn
              kind="quiet"
              aria-expanded={open}
              aria-describedby={textId}
              onClick={() => setOpen(!open)}
            >
              {t('seenIn', { count: sources.length })}
            </Btn>
          )}
          {editable && (
            <Btn kind="quiet" aria-describedby={textId} onClick={startEditing}>
              {t('edit')}
            </Btn>
          )}
          <Btn kind="quiet" busy={removing} aria-describedby={textId} onClick={remove}>
            {t('remove')}
          </Btn>
        </>
      }
      below={
        <AnimatePresence initial={false}>
          {open && !draft && (
            <motion.ul
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              aria-label={t('seenIn', { count: sources.length })}
              className="grid gap-2 overflow-hidden pt-3"
            >
              {sources.map((source) => (
                <li key={source.id}>
                  <SourceThing source={source} />
                </li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>
      }
    >
      {line.genre === 'tache' ? (
        <>
          {String(valeur.titre ?? '')}
          {valeur.detail ? (
            <span className="block text-[13px] text-muted">{String(valeur.detail)}</span>
          ) : null}
        </>
      ) : (
        <span className="whitespace-pre-wrap">{String(valeur.texte ?? '')}</span>
      )}
    </Line>
  );
}

// Le bouton du haut, selon la construction : « Construire » ou « Compléter » la lancent, « en cours » attend (la page
// se relit seule), sans boîte branchée il mène aux connexions. Une fiche faite n'a pas de bouton : la reconstruire n'a
// pas d'action côté serveur.
function BuildButton({ etat }: { etat: FicheScreen['etat'] }) {
  const t = useTranslations('fiche');
  const router = useRouter();
  const [requesting, startRequesting] = useTransition();
  if (etat === 'faite') return null;
  if (etat === 'sans-boite')
    return (
      <Link
        href="/connections"
        className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-ink px-4 text-[14px] font-medium text-on-ink"
      >
        {t('openConnections')}
      </Link>
    );
  const request = () =>
    startRequesting(async () => {
      const ok = await buildFicheAction().then(
        (r) => r.ok,
        () => false,
      );
      if (!ok) toast.error(t('buildFailed'));
      router.refresh();
    });
  return (
    <Btn
      kind="primary"
      className="shrink-0"
      busy={requesting || etat === 'en-cours'}
      onClick={request}
    >
      {t(etat === 'a-completer' ? 'complete' : 'build')}
    </Btn>
  );
}

/** L'onglet « Ma fiche » : `data` est null quand la page n'a pas pu lire (une erreur, pas une fiche vide). */
export function FicheSection({ data }: { data: FicheScreen | null }) {
  const t = useTranslations('fiche');
  const r = useTranslations('reglages');
  const router = useRouter();
  const building = data?.etat === 'en-cours';

  // Pendant la construction, la page se relit d'elle-même jusqu'à la fiche faite.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [building, router]);

  if (!data) {
    return (
      <p role="alert" className="text-[14px] text-destructive">
        {nb(t('loadFailed'))}
      </p>
    );
  }
  const { lines, etat } = data;
  const hint =
    etat === 'sans-boite'
      ? 'noMailbox'
      : etat === 'sans-mail'
        ? 'noMail'
        : etat === 'a-completer'
          ? 'completeHint'
          : etat === 'a-construire'
            ? 'buildHint'
            : etat === 'en-cours'
              ? 'building'
              : null;
  const sourcesOf = (line: FicheLine): Source[] =>
    line.genre === 'tache'
      ? (line.valeur as { sources: string[] }).sources.flatMap((id) => {
          const source = data.sources[id];
          return source ? [{ id, ...source }] : [];
        })
      : [];

  return (
    <>
      <motion.div {...rise(0)} className="flex items-center justify-between gap-6">
        <p className="text-[15px] text-muted">{r('ficheLead')}</p>
        <BuildButton etat={etat} />
      </motion.div>
      {/* sous la phrase de la maquette : où en est la construction, sinon qui voit la fiche */}
      <motion.p {...rise(0)} className="mt-2 max-w-[640px] text-[13px] leading-[1.5] text-muted">
        {nb(hint ? t(hint) : r('fichePrivate'))}
      </motion.p>

      <AnimatePresence>
        {building && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div role="status" className="mt-5 rounded-2xl border border-line bg-sheet p-4">
              <TextShimmer className="text-[14px]">{r('ficheReading')}</TextShimmer>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-selected">
                {/* shortcut: la durée réelle n'est pas connue, la barre repart tant que la construction dure */}
                <motion.div
                  className="h-full rounded-full bg-f2"
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{
                    duration: 2.7,
                    ease: [0.4, 0, 0.2, 1],
                    repeat: Number.POSITIVE_INFINITY,
                  }}
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* une fiche pas encore construite n'a pas de cartes vides à montrer */}
      {(etat === 'faite' || lines.length > 0) && (
        <div className="mt-6 grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1">
          {SECS.map((s, i) => {
            const list = linesOf(lines, s.id);
            if (s.id === 'tache') list.sort((x, y) => Number(x.cle) - Number(y.cle));
            return (
              <Card
                key={s.id}
                i={1 + i}
                className={cn('p-0', s.id === 'role' && 'col-span-2 max-lg:col-span-1')}
              >
                <h2 id={`fiche-${s.id}`} className="px-5 pt-4 pb-1 text-[15px] font-semibold">
                  <span
                    className="px-[0.1em]"
                    style={{
                      background: `linear-gradient(transparent 55%, ${s.color} 55%, ${s.color} 92%, transparent 92%)`,
                    }}
                  >
                    {t(s.title)}
                  </span>
                </h2>
                <ul aria-labelledby={`fiche-${s.id}`}>
                  <AnimatePresence initial={false}>
                    {list.map((line) => (
                      <FicheRow key={line.id} line={line} sources={sourcesOf(line)} />
                    ))}
                  </AnimatePresence>
                  {list.length === 0 && (
                    <li className="px-5 py-5 text-[14px] text-muted">{r('nothingYet')}</li>
                  )}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
