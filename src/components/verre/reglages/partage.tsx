'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { type RefObject, useId, useRef, useState, useTransition } from 'react';
import { closeShareAction, openShareAction } from '@/app/(app)/settings/actions';
import { Select, toast } from '@/components/verre';
import { usePartageLabel } from '@/components/verre/documents/partage';
import { DotPattern } from '@/components/verre/motion';
import { SOURCE_KIND_LABELS } from '@/lib/labels';
import { FAMILLES_PARTAGE, type FamillePartage } from '@/lib/partage';
import { formatDateTime } from '@/lib/verre';
import { nb } from '@/lib/verre/nb';
import type { Groupe } from '@/server/auth/groupes';
import type { MemberRow } from '@/server/auth/members';
import type { PartageRow, SharingData } from '@/server/memory/partages';
import type { Lecture } from '@/server/memory/read-log';
import { Btn, Card, Field, rise, Sheet } from './bits';

// L'onglet Partage des réglages (0109, docs/specs/2026-12-01-partage-memoire.md) : ce que la personne a ouvert de sa
// mémoire, à qui, « Refermer », et sous chaque destinataire ses dernières lectures ; « Ouvrir autre chose » choisit une
// famille, un dépôt pour le code, une personne ou un groupe. Dessin de la maquette du 02/12 (cartes, panneau de droite,
// boutons de bits.tsx), comme Mémoire et Assistants.

// Ce que l'auteur peut ouvrir : les familles dans leur ordre, le code seulement s'il a un dépôt GitHub (ses fils de
// code ne s'ouvrent que dépôt par dépôt). Teams et Teams Chat n'ont pas de famille (familleDe) : jamais proposés.
export const familyChoices = (repos: readonly string[]): FamillePartage[] =>
  FAMILLES_PARTAGE.filter((famille) => famille !== 'code' || repos.length > 0);

// À qui : les membres actifs, ni soi ni un ancien membre (la base les refuse aussi, destinataire_valide).
export const peopleChoices = (members: readonly MemberRow[]): MemberRow[] =>
  members.filter((m) => !m.self && !m.former);

type People = { members: MemberRow[]; groups: Groupe[] };

// Le libellé d'une famille ouverte (« Mes fils de code · github.com/… ») et le nom d'un destinataire : une personne,
// un groupe, ou un membre parti de l'organisation dont la ligne reste à refermer.
function useWords({ members, groups }: People) {
  const t = useTranslations('settings');
  const c = useTranslations('connections');
  const groupLabel = usePartageLabel(groups);
  return {
    what: (famille: FamillePartage, projet: string | null) =>
      famille === 'code'
        ? projet
          ? t('sharingCode', { repo: projet })
          : t('sharingCodeThreads')
        : famille === 'conversations'
          ? t('sharingConversations')
          : famille === 'documents'
            ? t('sharingDocuments')
            : t('sharingTools', { family: c(`family.${famille}`) }),
    isGroup: (id: string) => groups.some((g) => g.id === id),
    who: (id: string) =>
      members.find((m) => m.userId === id)?.name ??
      (groups.some((g) => g.id === id) ? groupLabel(id) : t('sharingFormer')),
  };
}

export function SharingSection({
  data,
  members,
  groups,
}: {
  data: SharingData | null;
  members: MemberRow[];
  groups: Groupe[];
}) {
  const t = useTranslations('settings');
  const words = useWords({ members, groups });
  const [open, setOpen] = useState(false);
  // un panneau neuf à chaque ouverture : ni choix ni erreur de la fois d'avant
  const [session, setSession] = useState(0);
  // la ligne refermée emporte le bouton qui avait le focus : il passe à « Ouvrir autre chose »
  const opener = useRef<HTMLButtonElement>(null);
  if (!data) {
    return (
      <p role="alert" className="text-[14px] text-destructive">
        {nb(t('sharingUnavailable'))}
      </p>
    );
  }
  // une ligne par destinataire, dans l'ordre où la liste les rencontre (par famille)
  const byRecipient = new Map<string, PartageRow[]>();
  for (const partage of data.partages)
    byRecipient.set(partage.destinataire, [
      ...(byRecipient.get(partage.destinataire) ?? []),
      partage,
    ]);

  return (
    <div className="grid gap-4">
      <motion.p {...rise(0)} className="max-w-[70ch] text-[15px] leading-[1.55] text-muted">
        {nb(t('sharingIntro'))}
      </motion.p>
      {byRecipient.size > 0 ? (
        <Card i={1} className="p-0">
          <div
            aria-hidden="true"
            className="grid grid-cols-[minmax(0,1fr)_10rem_6.5rem] gap-x-4 border-b border-line px-5 pt-4 pb-2.5 text-[12px] font-medium text-muted max-sm:hidden"
          >
            <span>{t('sharingWhat')}</span>
            <span>{t('sharingWho')}</span>
          </div>
          <ul aria-label={t('sharingWhat')} className="divide-y divide-line">
            <AnimatePresence initial={false}>
              {[...byRecipient].map(([destinataire, rows]) => (
                <motion.li
                  key={destinataire}
                  layout="position"
                  exit={{ opacity: 0, x: 24, transition: { duration: 0.2 } }}
                >
                  <ul>
                    {rows.map((partage) => (
                      <SharedRow
                        key={partage.cleId}
                        partage={partage}
                        words={words}
                        opener={opener}
                      />
                    ))}
                  </ul>
                  <Reads
                    name={words.who(destinataire)}
                    group={words.isGroup(destinataire)}
                    reads={data.lectures[destinataire] ?? []}
                    members={members}
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </Card>
      ) : (
        <motion.div
          {...rise(1)}
          className="relative flex min-h-[132px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-line-strong bg-selected px-6 py-6 text-center"
        >
          <DotPattern
            width={18}
            height={18}
            className="text-line-strong/70 [mask-image:radial-gradient(260px_circle_at_50%_50%,white,transparent)]"
          />
          <h3 className="relative text-[15px] font-semibold">{t('sharingEmptyTitle')}</h3>
          <p className="relative mt-1 max-w-[52ch] text-[13px] leading-[1.5] text-muted">
            {nb(t('sharingEmpty'))}
          </p>
        </motion.div>
      )}
      <motion.div {...rise(2)}>
        <Btn
          ref={opener}
          kind="primary"
          className="w-fit"
          onClick={() => {
            setSession((n) => n + 1);
            setOpen(true);
          }}
        >
          {t('sharingOpen')}
        </Btn>
      </motion.div>
      <OpenPanel
        key={session}
        open={open}
        onOpenChange={setOpen}
        repos={data.repos}
        members={members}
        groups={groups}
        words={words}
      />
    </div>
  );
}

type Words = ReturnType<typeof useWords>;

// Une famille ouverte à un destinataire, et « Refermer » : coupé à la requête suivante du destinataire. Déjà refermée
// (un autre onglet), la ligne disparaît aussi, et l'écran le dit.
function SharedRow({
  partage,
  words,
  opener,
}: {
  partage: PartageRow;
  words: Words;
  opener: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations('settings');
  const [pending, startClosing] = useTransition();
  const what = words.what(partage.famille, partage.projet);
  const who = words.who(partage.destinataire);
  const close = () =>
    startClosing(async () => {
      try {
        const { ok } = await closeShareAction({
          cleId: partage.cleId,
          destinataire: partage.destinataire,
        });
        if (!ok) toast(t('sharingAlreadyClosed'));
        requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
      } catch {
        toast.error(t('sharingFailed'));
      }
    });
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_6.5rem]">
      <span className="col-span-2 text-[14px] font-medium [overflow-wrap:anywhere] sm:col-span-1">
        {what}
      </span>
      <span className="min-w-0 truncate text-[14px] text-muted">
        <span className="sr-only">{t('sharingWho')} </span>
        {who}
      </span>
      <Btn
        className="justify-self-end"
        busy={pending}
        aria-label={`${t('sharingClose')} · ${what} · ${who}`}
        onClick={close}
      >
        {pending ? t('sharingClosing') : t('sharingClose')}
      </Btn>
    </li>
  );
}

// Les dernières lectures d'un destinataire : une trace de ce qu'il a lu, pas un accès en cours. Pour un groupe, celles
// de ses membres, tous partages confondus, chacune avec le nom de son lecteur.
function Reads({
  name,
  group,
  reads,
  members,
}: {
  name: string;
  group: boolean;
  reads: Lecture[];
  members: MemberRow[];
}) {
  const t = useTranslations('settings');
  const locale = useLocale();
  const id = useId();
  return (
    <div className="px-5 pt-0.5 pb-4">
      <p id={id} className="text-[12px] font-medium text-muted">
        {group ? t('sharingReadGroup', { name }) : t('sharingRead', { name })}
      </p>
      {reads.length > 0 ? (
        <ol
          aria-labelledby={id}
          className="mt-2 grid gap-1 border-l border-line pl-3 text-[13px] leading-[1.5]"
        >
          {reads.map((read, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: une liste figée du journal, dans son ordre
            <li key={i} className="[overflow-wrap:anywhere]">
              <time dateTime={read.at.toISOString()} className="text-muted">
                {formatDateTime(read.at, locale)}
              </time>
              {' · '}
              {group &&
                `${members.find((m) => m.userId === read.lecteur)?.name ?? t('sharingFormer')} · `}
              {read.titre ?? SOURCE_KIND_LABELS[read.kind]}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-1 text-[13px] text-muted">{t('sharingReadEmpty')}</p>
      )}
    </div>
  );
}

// « Ouvrir autre chose » : quoi, le dépôt pour le code, à qui. Rien n'est envoyé deux fois : le bouton se tait pendant
// l'envoi, et le panneau se fige.
function OpenPanel({
  open,
  onOpenChange,
  repos,
  members,
  groups,
  words,
}: People & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  repos: string[];
  words: Words;
}) {
  const t = useTranslations('settings');
  const groupLabel = usePartageLabel(groups);
  const families = familyChoices(repos);
  const [famille, setFamille] = useState<string>(families[0] ?? '');
  const [repo, setRepo] = useState(repos[0] ?? '');
  const [destinataire, setDestinataire] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startOpening] = useTransition();

  const submit = () =>
    startOpening(async () => {
      setError(null);
      const result = await openShareAction({
        famille,
        projet: famille === 'code' ? repo : null,
        destinataire,
      }).catch(() => ({ error: t('sharingFailed') }));
      if ('error' in result) setError(result.error);
      else onOpenChange(false);
    });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('sharingOpen')}
      busy={pending}
      locked={pending}
    >
      <div className="grid gap-5">
        <AnimatePresence>
          {error && (
            <motion.p
              role="alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="rounded-xl bg-destructive/5 p-3 text-[13px] leading-[1.5] text-destructive"
            >
              {nb(error)}
            </motion.p>
          )}
        </AnimatePresence>
        <div>
          <Field label={t('sharingFamily')}>
            <Select
              className="h-10 w-full rounded-xl"
              value={famille}
              onValueChange={setFamille}
              options={families.map((f) => ({ value: f, label: words.what(f, null) }))}
            />
          </Field>
          <p className="mt-1.5 text-[12px] leading-[1.5] text-muted">{nb(t('sharingTeams'))}</p>
        </div>
        {famille === 'code' && (
          <Field label={t('sharingRepo')}>
            <Select
              className="h-10 w-full rounded-xl"
              value={repo}
              onValueChange={setRepo}
              options={repos.map((r) => ({ value: r, label: r }))}
            />
          </Field>
        )}
        <Field label={t('sharingRecipient')}>
          <Select
            className="h-10 w-full rounded-xl"
            value={destinataire}
            onValueChange={setDestinataire}
            placeholder={t('sharingChoose')}
            options={[
              ...peopleChoices(members).map((m) => ({ value: m.userId, label: m.name })),
              ...groups.map((g) => ({ value: g.id, label: groupLabel(g.id) })),
            ]}
          />
        </Field>
        <p className="rounded-xl bg-selected p-3.5 text-[13px] leading-[1.55] text-muted">
          {nb(t('sharingIntro'))}
        </p>
        <div className="flex gap-2">
          <Btn kind="primary" busy={pending} disabled={destinataire === ''} onClick={submit}>
            {pending ? t('sending') : t('sharingSubmit')}
          </Btn>
          <Btn kind="quiet" className="ml-auto" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Btn>
        </div>
      </div>
    </Sheet>
  );
}
