'use client';

import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  type FormEvent,
  type ReactNode,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from 'react';
import {
  removeMemberAction,
  setManagerAction,
  setMemberPlacementAction,
  setMemberRoleAction,
} from '@/app/(app)/settings/actions';
import {
  cancelInvitationAction,
  renewInvitationAction,
  setFollowedAction,
  setInvitationManagerAction,
  setSeeAllAction,
} from '@/app/(app)/team/actions';
import { Notice, ToolLogo, toast } from '@/components/verre';
import {
  Check,
  CopyField,
  DangerZone,
  EASE,
  Face,
  Label,
  rise,
  Secondary,
  Segmented,
  Sheet,
  Switch,
} from '@/components/verre/documents/look';
import { BorderBeam } from '@/components/verre/motion';
import { PlacementFields, usePlacementForm } from '@/components/verre/onboarding/placement-fields';
import { formatDate, formatRelative } from '@/lib/format';
import { departmentLabelKey, jobLabelKey } from '@/lib/onboarding';
import { FOLLOW_FAMILIES, type FollowFamily } from '@/lib/providers';
import { cn, nb } from '@/lib/verre';
import type { MemberRow } from '@/server/auth/members';
import type { Report } from '@/server/auth/organisation';
import type { SourceHit } from '@/server/search/types';
import { MailLink } from './mail-link';
import { firstName } from './org-chart';

/** Une personne de l'écran : un membre, ou un lien d'invitation pas encore servi (`invited`). */
export type Person = Omit<MemberRow, 'userId'> & { invited?: boolean; expiresAt?: Date };
export type Activity = { forId: string; hits: SourceHit[] };

const MANAGER_REFUSAL = {
  boucle: 'managerLoop',
  proprietaire: 'managerOwner',
  refuse: 'memberFailed',
} as const;

type Props = {
  people: Person[];
  admin: boolean;
  reports: Report[];
  seeAllAllowed: boolean;
  activity: Activity | null;
  onOpen: (id: string) => void;
};

/**
 * La fiche d'une personne, au dessin de la maquette : ses faits (adresse, poste, service, manager), son rôle, son
 * équipe ; pour une personne sous le lecteur, ce qu'il en suit, son privé (si l'organisation le permet) et son
 * activité ; pour une invitation, le lien à renvoyer. Les gestes réservés (rôle, manager, poste, retrait) ne s'offrent
 * qu'à qui peut inviter ; le serveur les revérifie.
 */
export function PersonSheet({
  person,
  onClose,
  ...props
}: Props & { person: Person | null; onClose: () => void }) {
  const t = useTranslations('team');
  const o = useTranslations('onboarding');
  const last = useRef<Person | null>(null);
  if (person) last.current = person;
  const p = person ?? last.current;
  const job = p?.job ? o(jobLabelKey(p.department, p.job)) : null;
  return (
    <Sheet
      open={person !== null}
      onOpenChange={(next) => !next && onClose()}
      picture={p && <Face name={p.name} size={48} />}
      title={p ? nb(p.name) : ''}
      sub={p && (p.invited ? t('invitedPending') : p.former ? t('former') : job)}
    >
      {p && (
        <motion.div
          key={p.id}
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.25, ease: EASE }}
        >
          <PersonBody {...props} p={p} onClose={onClose} />
        </motion.div>
      )}
    </Sheet>
  );
}

const INLINE =
  'flex h-9 w-full min-w-0 items-center justify-end rounded-lg border border-transparent px-2 text-right text-[14px] font-medium transition-colors hover:border-line';

function PersonBody({
  p,
  people,
  admin,
  reports,
  seeAllAllowed,
  activity,
  onOpen,
  onClose,
}: Props & { p: Person; onClose: () => void }) {
  const t = useTranslations('team');
  const s = useTranslations('settings');
  const o = useTranslations('onboarding');
  const locale = useLocale();
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [roleErr, setRoleErr] = useState<string | null>(null);
  const [manager, setManager] = useOptimistic(p.managerId);
  const [, startManager] = useTransition();
  const roles = p.role.split(',');
  const owner = roles.includes('owner');
  const [role, setRole] = useOptimistic(
    owner ? 'owner' : roles.includes('admin') ? 'admin' : 'member',
  );
  const [, startRole] = useTransition();
  const [removing, startRemove] = useTransition();

  const active = people.filter((x) => !x.former && !x.invited);
  const boss = people.find((x) => x.id === manager);
  const team = active.filter((x) => x.managerId === p.id);
  const ownerName = people.find((x) => x.role.split(',').includes('owner'))?.name;
  const report = reports.find((r) => r.memberId === p.id);
  const job = p.job ? o(jobLabelKey(p.department, p.job)) : null;
  const mayChangeRole = admin && !owner && !p.self && !p.former && !p.invited;
  const mayMove = admin && !p.former;
  const mayPlace = admin && !p.former && !p.invited;

  const pickManager = (id: string | null) => {
    if (id === p.id) return setErr(t('ownManager', { name: firstName(p.name) }));
    setErr(null);
    setPicking(false);
    if (id === manager) return;
    startManager(async () => {
      setManager(id);
      try {
        if (p.invited) {
          const { ok } = await setInvitationManagerAction(p.id, id);
          if (!ok) setErr(s('memberFailed'));
        } else {
          const { result } = await setManagerAction(p.id, id);
          if (result !== 'ok') setErr(s(MANAGER_REFUSAL[result]));
          else toast(t('savedDot'));
        }
      } catch {
        setErr(s('memberFailed'));
      }
    });
  };
  const changeRole = (next: string) => {
    if (next === 'owner') return setRoleErr(t('oneOwner', { name: ownerName ?? s('owner') }));
    setRoleErr(null);
    startRole(async () => {
      setRole(next);
      try {
        const { ok } = await setMemberRoleAction(p.id, next);
        if (ok) toast(t('savedDot'));
        else toast.error(s('memberFailed'));
      } catch {
        toast.error(s('memberFailed'));
      }
    });
  };
  const remove = () =>
    startRemove(async () => {
      try {
        const { ok } = await removeMemberAction(p.id);
        if (ok) {
          toast(s('memberRemoved', { name: p.name }));
          onClose();
        } else toast.error(s('memberFailed'));
      } catch {
        toast.error(s('memberFailed'));
      }
    });

  const row = (label: string, value: ReactNode, onClick?: () => void) => (
    <div className="flex h-12 items-center justify-between gap-4 pr-2 pl-4 text-[14px]">
      <span className="shrink-0 text-muted">{label}</span>
      {onClick ? (
        <button type="button" onClick={onClick} aria-expanded={editing} className={INLINE}>
          <span className="truncate">{value}</span>
        </button>
      ) : (
        <span className="truncate px-2 font-medium">{value}</span>
      )}
    </div>
  );
  const toggleEdit = mayPlace ? () => setEditing(!editing) : undefined;

  return (
    <>
      <div className="divide-y divide-line rounded-2xl border border-line bg-sheet">
        {!p.invited && !p.former && row(t('email'), p.email)}
        {row(t('position'), job ?? t('positionNotSet'), toggleEdit)}
        {row(
          t('service'),
          p.department ? o(departmentLabelKey(p.department)) : t('noService'),
          toggleEdit,
        )}
        {!p.former && (
          <div>
            {mayMove ? (
              <button
                type="button"
                aria-expanded={picking}
                onClick={() => {
                  setPicking(!picking);
                  setErr(null);
                }}
                className="flex h-12 w-full items-center justify-between gap-4 pr-3 pl-4 text-[14px]"
              >
                <span className="shrink-0 text-muted">{s('manager')}</span>
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  {boss && <Face name={boss.name} size={22} />}
                  <span className="truncate">{boss ? nb(boss.name) : t('nobody')}</span>
                  <motion.svg
                    aria-hidden="true"
                    animate={{ rotate: picking ? 180 : 0 }}
                    viewBox="0 0 16 16"
                    className="size-3.5 shrink-0 text-muted"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="m4 6 4 4 4-4" />
                  </motion.svg>
                </span>
              </button>
            ) : (
              row(s('manager'), boss ? nb(boss.name) : t('nobody'))
            )}
            <AnimatePresence initial={false}>
              {(picking || err) && (
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: 'auto' }}
                  exit={{ height: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                  className="overflow-hidden"
                >
                  <div className="border-t border-line p-1.5">
                    <AnimatePresence>
                      {err && (
                        <motion.p
                          role="alert"
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden px-2.5 text-[13px] leading-[1.45] text-destructive"
                        >
                          <span className="block pt-1 pb-2">{nb(err)}</span>
                        </motion.p>
                      )}
                    </AnimatePresence>
                    {picking && (
                      <div className="max-h-[220px] overflow-y-auto">
                        {[null, ...active.filter((x) => x.id !== p.id)].map((m) => {
                          const on = (m?.id ?? null) === manager;
                          return (
                            <button
                              key={m?.id ?? 'personne'}
                              type="button"
                              aria-pressed={on}
                              onClick={() => pickManager(m?.id ?? null)}
                              className={cn(
                                'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[14px] hover:bg-selected',
                                on && 'bg-selected',
                              )}
                            >
                              {m ? (
                                <Face name={m.name} size={24} />
                              ) : (
                                <span className="size-6 rounded-full border border-dashed border-line-strong" />
                              )}
                              <span className="flex-1 truncate">
                                {m ? nb(m.name) : t('nobody')}
                              </span>
                              {on && <Check className="size-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {editing && <PlacementForm person={p} onDone={() => setEditing(false)} />}

      {!p.invited && (
        <div className="mt-6">
          <Label>{t('role')}</Label>
          <Segmented
            id="person-role"
            label={s('roleOf', { name: p.name })}
            value={role}
            disabled={!mayChangeRole}
            onChange={changeRole}
            options={[
              { v: 'owner', label: s('owner') },
              { v: 'admin', label: s('admin') },
              { v: 'member', label: s('member') },
            ]}
          />
          <AnimatePresence>
            {roleErr && (
              <motion.p
                role="alert"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden text-[13px] text-destructive"
              >
                <span className="block pt-2">{nb(roleErr)}</span>
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      )}

      {team.length > 0 && (
        <div className="mt-7">
          <Label>{t('theirTeam')}</Label>
          <div className="overflow-hidden rounded-2xl border border-line bg-sheet">
            {team.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onOpen(r.id)}
                className="group flex w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left last:border-b-0 hover:bg-selected/60"
              >
                <Face name={r.name} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{nb(r.name)}</span>
                  <span className="block truncate text-[12px] text-muted">
                    {r.job ? o(jobLabelKey(r.department, r.job)) : ''}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="text-[13px] text-muted transition-transform group-hover:translate-x-0.5"
                >
                  →
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {report && (
        <Following
          key={report.memberId}
          report={report}
          seeAllAllowed={seeAllAllowed}
          activity={activity?.forId === report.memberId ? activity : null}
        />
      )}

      {p.invited ? (
        <Invitation p={p} locale={locale} onCancelled={onClose} />
      ) : (
        mayChangeRole && (
          <DangerZone
            label={t('remove')}
            text={nb(t('removeAsk', { name: p.name }))}
            yes={t('removeShort')}
            busy={removing}
            onYes={remove}
          />
        )
      )}
    </>
  );
}

// Service, poste et niveau d'un membre, les trois ensemble (l'action refuse un poste incomplet).
function PlacementForm({ person, onDone }: { person: Person; onDone: () => void }) {
  const t = useTranslations('team');
  const form = usePlacementForm({
    department: person.department ?? '',
    job: person.job ?? '',
    seniority: person.seniority === null ? '' : String(person.seniority),
  });
  const [pending, startTransition] = useTransition();
  const { department, job, seniority } = form.placement;
  const ready = Boolean(department && job && seniority);
  const formError = form.text('form');
  // Pas de `action={…}` : React remet le formulaire à zéro après une action, et les listes (Radix Select) avec lui.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ready) return;
    startTransition(async () => {
      try {
        const result = await setMemberPlacementAction(person.id, form.placement);
        if ('errors' in result) form.reject(result.errors);
        else {
          toast(t('savedDot'));
          onDone();
        }
      } catch {
        form.reject({ form: 'form' });
      }
    });
  };
  return (
    <form ref={form.formRef} noValidate onSubmit={submit} className="mt-4 grid gap-4">
      <PlacementFields {...form.fields} />
      {formError && (
        <Notice tone="error" live="alert">
          {formError}
        </Notice>
      )}
      <div className="flex gap-2">
        <Secondary type="submit" loading={pending} disabled={!ready}>
          {pending ? t('saving') : t('save')}
        </Secondary>
        <button
          type="button"
          disabled={pending}
          onClick={onDone}
          className="h-10 rounded-xl px-3 text-[14px] font-medium text-muted hover:text-fg"
        >
          {t('cancel')}
        </button>
      </div>
    </form>
  );
}

// Ce que le lecteur suit d'une personne sous lui, son privé, son activité récente.
function Following({
  report,
  seeAllAllowed,
  activity,
}: {
  report: Report;
  seeAllAllowed: boolean;
  activity: Activity | null;
}) {
  const t = useTranslations('team');
  const family = useTranslations('connections.family');
  const locale = useLocale();
  const [families, setFamilies] = useOptimistic(report.families);
  const [seeAll, setSeeAll] = useOptimistic(report.voitTout);
  const [, startTransition] = useTransition();

  const toggleSeeAll = () =>
    startTransition(async () => {
      setSeeAll(!seeAll);
      try {
        const { ok } = await setSeeAllAction(report.memberId, !seeAll);
        if (!ok) toast.error(t('followFailed'));
      } catch {
        toast.error(t('followFailed'));
      }
    });
  const toggle = (picked: FollowFamily) =>
    startTransition(async () => {
      const next = families.includes(picked)
        ? families.filter((f) => f !== picked)
        : FOLLOW_FAMILIES.filter((f) => f === picked || families.includes(f));
      setFamilies(next);
      try {
        const { ok } = await setFollowedAction(report.memberId, next);
        if (!ok) toast.error(t('followFailed'));
      } catch {
        toast.error(t('followFailed'));
      }
    });

  return (
    <>
      <div className="mt-7">
        <Label>{t('following')}</Label>
        <div className="flex flex-wrap gap-1.5">
          {FOLLOW_FAMILIES.map((f) => {
            const on = families.includes(f);
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(f)}
                className={cn(
                  'flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors',
                  on
                    ? 'border-ink bg-ink text-on-ink'
                    : 'border-line bg-sheet text-muted hover:border-line-strong',
                )}
              >
                <AnimatePresence initial={false}>
                  {on && (
                    <motion.span
                      initial={{ width: 0, opacity: 0 }}
                      animate={{ width: 'auto', opacity: 1 }}
                      exit={{ width: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <Check className="size-3" />
                    </motion.span>
                  )}
                </AnimatePresence>
                {f === 'documents' ? t('documents') : family(f)}
              </button>
            );
          })}
        </div>
      </div>
      {seeAllAllowed && (
        <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-line bg-sheet p-4">
          <div>
            <div className="text-[14px] font-medium">{t('seeAll')}</div>
            {/* une phrase que la loi demande : qui lit quoi */}
            <div id="voir-tout-aide" className="mt-0.5 text-[13px] text-muted">
              {nb(t('seeAllHelp', { name: report.name }))}
            </div>
          </div>
          <Switch
            on={seeAll}
            onChange={toggleSeeAll}
            label={t('seeAll')}
            describedBy="voir-tout-aide"
          />
        </div>
      )}
      <div className="mt-7">
        <Label>{t('activity')}</Label>
        {families.length === 0 ? (
          <p className="px-1 text-[14px] text-muted">{t('nothingFollowed')}</p>
        ) : activity === null ? (
          <p className="px-1 text-[14px] text-muted">{t('loadingActivity')}</p>
        ) : activity.hits.length === 0 ? (
          <p className="px-1 text-[14px] text-muted">{t('nothingRecent')}</p>
        ) : (
          <div className="space-y-1.5">
            {activity.hits.map((hit, i) => {
              const body = (
                <>
                  <ToolLogo kind={hit.kind} size={16} />
                  <span className="flex-1 truncate text-[14px]">
                    {hit.title?.trim() || t('untitled')}
                  </span>
                  <span className="text-[12px] text-muted">
                    {formatRelative(hit.lastTs, new Date(), locale)}
                  </span>
                </>
              );
              return (
                <motion.div key={hit.sourceId} {...rise(i)}>
                  {hit.url ? (
                    <a
                      href={hit.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 rounded-xl px-1 py-2 hover:bg-selected/60"
                    >
                      {body}
                    </a>
                  ) : (
                    <div className="flex items-center gap-3 rounded-xl px-1 py-2">{body}</div>
                  )}
                </motion.div>
              );
            })}
          </div>
        )}
        <Link
          href={`/?q=${encodeURIComponent(`de:${report.email}`)}`}
          className="group mt-2 flex items-center gap-1.5 px-1 text-[14px] font-medium underline decoration-line-strong underline-offset-4 hover:decoration-fg"
        >
          {t('searchAll', { name: firstName(report.name) })}
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
            →
          </span>
        </Link>
      </div>
    </>
  );
}

// Une invitation pas encore servie : quand elle expire, « Renvoyer le lien » (un nouveau, l'ancien ne marche plus,
// montré ici et à envoyer par e-mail), « Annuler l'invitation ».
function Invitation({
  p,
  locale,
  onCancelled,
}: {
  p: Person;
  locale: string;
  onCancelled: () => void;
}) {
  const t = useTranslations('team');
  const [link, setLink] = useState<{ url: string; expiresAt: Date } | null>(null);
  const [busy, startRenew] = useTransition();
  const [cancelling, startCancel] = useTransition();
  const expiresAt = link?.expiresAt ?? p.expiresAt;
  const renew = () =>
    startRenew(async () => {
      try {
        const next = await renewInvitationAction(p.id);
        if (next) {
          setLink(next);
          toast(t('newLinkFor', { name: firstName(p.name) }));
        } else toast.error(t('renewFailed'));
      } catch {
        toast.error(t('renewFailed'));
      }
    });
  const cancel = () =>
    startCancel(async () => {
      try {
        const { ok } = await cancelInvitationAction(p.id);
        if (ok) {
          toast(t('invitationCancelled', { name: p.name }));
          onCancelled();
        } else toast.error(t('cancelFailed'));
      } catch {
        toast.error(t('cancelFailed'));
      }
    });
  return (
    <div className="mt-7">
      <Label>{t('invitation')}</Label>
      <div className="rounded-2xl border border-line bg-sheet p-4">
        <AnimatePresence mode="wait" initial={false}>
          {link ? (
            <motion.div key="link" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <div className="relative rounded-xl">
                <BorderBeam size={60} duration={3} colorFrom="#44d98a" colorTo="#5aaeff" />
                <CopyField value={link.url} label={t('newLink')} />
              </div>
              <p className="mt-2.5 text-[13px] leading-[1.5] text-muted">{nb(t('linkValid'))}</p>
              <MailLink url={link.url} className="mt-5" />
            </motion.div>
          ) : (
            <motion.p key="sent" exit={{ opacity: 0 }} className="text-[14px] text-muted">
              {expiresAt ? nb(t('expiresOn', { date: formatDate(expiresAt, locale) })) : null}
            </motion.p>
          )}
        </AnimatePresence>
        <Secondary className="mt-4 h-10 w-full" loading={busy} onClick={renew}>
          {busy ? t('creating') : t('renewLink')}
        </Secondary>
      </div>
      <DangerZone
        label={t('cancelInvitation')}
        text={nb(t('cancelInvitationAsk', { name: p.name }))}
        yes={t('cancelInvitation')}
        busy={cancelling}
        onYes={cancel}
      />
    </div>
  );
}
