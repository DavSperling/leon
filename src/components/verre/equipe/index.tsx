'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { setManagerAction } from '@/app/(app)/settings/actions';
import { setInvitationManagerAction } from '@/app/(app)/team/actions';
import { toast } from '@/components/verre';
import {
  EASE,
  Face,
  PageTitle,
  Primary,
  rise,
  Search,
  Segmented,
} from '@/components/verre/documents/look';
import { departmentLabelKey, jobLabelKey } from '@/lib/onboarding';
import { nb } from '@/lib/verre';
import type { DirectoryState } from '@/server/auth/annuaire';
import type { Groupe } from '@/server/auth/groupes';
import type { MemberRow, PendingInvitation } from '@/server/auth/members';
import type { Report } from '@/server/auth/organisation';
import { type GroupOpen, GroupSheet } from './group-sheet';
import { ImportSheet } from './import-sheet';
import { InviteSheet } from './invite-sheet';
import { type ChartMember, firstName, OrgChart } from './org-chart';
import { type Activity, type Person, PersonSheet } from './person-sheet';

const MANAGER_REFUSAL = {
  boucle: 'managerLoop',
  proprietaire: 'managerOwner',
  refuse: 'memberFailed',
} as const;

/**
 * L'équipe, au dessin de la maquette du 02/12 : l'organigramme (et ceux qui ne sont pas encore placés), et, pour qui
 * peut inviter, les groupes. Une personne ouvre sa fiche (?personne=…). Qui peut inviter le fait d'ici : « Inviter »,
 * ou le « + » sous une personne ; un invité paraît tout de suite dans l'arbre.
 */
export function Team({
  members,
  invitations,
  reports,
  activity,
  seeAllAllowed,
  admin,
  groups,
  directory,
  workspace,
  personne,
}: {
  members: MemberRow[];
  invitations: PendingInvitation[];
  reports: Report[];
  activity: Activity | null;
  seeAllAllowed: boolean;
  admin: boolean;
  groups: Groupe[];
  directory: DirectoryState | null;
  workspace: string;
  personne: string | null;
}) {
  const t = useTranslations('team');
  const s = useTranslations('settings');
  const o = useTranslations('onboarding');
  const router = useRouter();
  const [tab, setTab] = useState<'org' | 'groupes'>('org');
  const [q, setQ] = useState('');
  const jobOf = (p: Pick<Person, 'department' | 'job'>) =>
    p.job ? o(jobLabelKey(p.department, p.job)) : null;

  const invited: Person[] = invitations.map((inv) => ({
    id: inv.id,
    name: inv.name ?? jobOf(inv) ?? t('invitedSomeone'),
    email: '',
    role: 'member',
    former: false,
    department: inv.department,
    job: inv.job,
    seniority: inv.seniority,
    self: false,
    managerId: inv.managerId,
    invited: true,
    expiresAt: inv.expiresAt,
  }));
  const people: Person[] = [...members.map(({ userId: _, ...m }) => m), ...invited];
  const active = members.filter((m) => !m.former).map(({ id, name }) => ({ id, name }));
  const sub = (p: ChartMember) => {
    if (p.invited) return t('invitedPending');
    const job = jobOf(p);
    return p.self ? (job ? t('jobYou', { job }) : t('you')) : job;
  };

  // La fiche ouverte se lit dans l'adresse : un lien, un rechargement, la palette y mènent. Pour une personne sous le
  // lecteur, la page recharge aussi son activité (le serveur la lit) ; sinon l'adresse change sans aller-retour.
  const [openId, setOpenId] = useState<string | null>(personne);
  const openPerson = (id: string) => {
    setOpenId(id);
    const url = `/team?personne=${id}`;
    if (reports.some((r) => r.memberId === id)) router.replace(url, { scroll: false });
    else window.history.replaceState(null, '', url);
  };
  const closePerson = () => {
    setOpenId(null);
    window.history.replaceState(null, '', '/team');
  };
  const opened = people.find((p) => p.id === openId) ?? null;

  const [invite, setInvite] = useState<{
    under: { id: string; name: string } | null;
    session: number;
    open: boolean;
  }>({ under: null, session: 0, open: false });
  const startInvite = (under: { id: string; name: string } | null) =>
    setInvite((i) => ({ under, session: i.session + 1, open: true }));

  const [, startMove] = useTransition();
  const move = (memberId: string, managerId: string | null) =>
    startMove(async () => {
      const who = people.find((p) => p.id === memberId);
      const boss = people.find((p) => p.id === managerId);
      try {
        let ok: boolean;
        if (who?.invited) {
          ok = (await setInvitationManagerAction(memberId, managerId)).ok;
          if (!ok) toast.error(s('memberFailed'));
        } else {
          const { result } = await setManagerAction(memberId, managerId);
          ok = result === 'ok';
          if (!ok) toast.error(nb(s(MANAGER_REFUSAL[result === 'ok' ? 'refuse' : result])));
        }
        if (ok && who)
          toast(
            boss
              ? t('movedUnder', { who: firstName(who.name), boss: firstName(boss.name) })
              : t('movedNobody', { who: firstName(who.name) }),
          );
      } catch {
        toast.error(s('memberFailed'));
      }
    });

  const [importing, setImporting] = useState(
    Boolean(directory && (directory.plan || directory.error)),
  );
  const closeImport = () => {
    setImporting(false);
    // l'aperçu ne se rouvre pas au rechargement
    if (directory?.plan || directory?.error) router.replace('/team', { scroll: false });
  };

  const [group, setGroup] = useState<GroupOpen | null>(null);
  const [groupSession, setGroupSession] = useState(0);
  const openGroup = (g: Groupe | null) => {
    setGroupSession((n) => n + 1);
    setGroup({ group: g, session: groupSession + 1 });
  };
  const groupName = (g: Groupe) => g.nom ?? o(departmentLabelKey(g.service));

  return (
    <>
      <PageTitle title={t('title')}>
        <div className="flex flex-wrap items-center gap-2">
          {admin && (
            <div className="w-[260px]">
              <Segmented
                id="team-tab"
                label={t('title')}
                value={tab}
                onChange={setTab}
                options={[
                  { v: 'org', label: t('chartTitle') },
                  { v: 'groupes', label: t('groupsTitle') },
                ]}
              />
            </div>
          )}
          {tab === 'org' ? (
            <>
              <Search label={t('searchPeople')} value={q} onChange={setQ} />
              {admin && <Primary onClick={() => startInvite(null)}>{t('invite')}</Primary>}
            </>
          ) : (
            <Primary onClick={() => openGroup(null)}>{s('groupNew')}</Primary>
          )}
        </div>
      </PageTitle>

      <AnimatePresence mode="wait" initial={false}>
        {tab === 'org' ? (
          <motion.div
            key="org"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="mt-8"
          >
            <OrgChart
              people={people.filter((p) => !p.former)}
              sub={sub}
              admin={admin}
              q={q.trim()}
              onClearQ={() => setQ('')}
              importButton={
                admin && directory && directory.providers.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setImporting(true)}
                    className="h-9 rounded-xl border border-line bg-sheet px-3.5 text-[13px] font-medium hover:border-line-strong"
                  >
                    {s('directoryTitle')}
                  </button>
                ) : null
              }
              onOpen={openPerson}
              onAdd={(p) => startInvite({ id: p.id, name: p.name })}
              onMove={move}
            />
          </motion.div>
        ) : (
          <motion.div
            key="groupes"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 16 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="mt-9 space-y-10"
          >
            {(
              [
                [t('servicesTitle'), true],
                [t('groupsTitle'), false],
              ] as const
            ).map(([title, svc]) => {
              const list = groups.filter((g) => Boolean(g.service) === svc);
              if (svc && list.length === 0) return null;
              return (
                <section key={title}>
                  <h2 className="text-[17px] font-semibold">{title}</h2>
                  <div className="mt-4 grid grid-cols-3 gap-3 max-lg:grid-cols-2 max-sm:grid-cols-1">
                    <AnimatePresence mode="popLayout">
                      {list.map((g, i) => (
                        <motion.button
                          key={g.id}
                          type="button"
                          layout
                          {...rise(i)}
                          exit={{ opacity: 0, scale: 0.96 }}
                          whileHover={{ y: -3 }}
                          onClick={() => openGroup(g)}
                          className="flex h-[76px] items-center gap-4 rounded-2xl border border-line bg-sheet px-5 text-left transition-shadow hover:shadow-[0_18px_36px_-22px_rgba(15,15,13,0.35)]"
                        >
                          <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">
                            {nb(groupName(g))}
                          </span>
                          <AvatarStack ids={g.membres} people={active} />
                        </motion.button>
                      ))}
                    </AnimatePresence>
                    {!svc && !list.length && (
                      <motion.button
                        type="button"
                        layout
                        {...rise(list.length)}
                        onClick={() => openGroup(null)}
                        className="flex h-[76px] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong/70 text-[14px] font-medium text-muted hover:border-ink hover:text-fg"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 16 16"
                          className="size-3.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        >
                          <path d="M8 3.5v9M3.5 8h9" />
                        </svg>
                        {s('groupNew')}
                      </motion.button>
                    )}
                  </div>
                </section>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      <PersonSheet
        person={opened}
        onClose={closePerson}
        people={people}
        admin={admin}
        reports={reports}
        seeAllAllowed={seeAllAllowed}
        activity={activity}
        onOpen={openPerson}
      />
      <InviteSheet
        key={invite.session}
        open={invite.open}
        under={invite.under}
        workspace={workspace}
        onClose={() => setInvite((i) => ({ ...i, open: false }))}
      />
      {directory && <ImportSheet state={directory} open={importing} onClose={closeImport} />}
      {admin && <GroupSheet opened={group} onClose={() => setGroup(null)} members={active} />}
    </>
  );
}

function AvatarStack({ ids, people }: { ids: string[]; people: { id: string; name: string }[] }) {
  const ms = ids
    .map((id) => people.find((m) => m.id === id))
    .filter((m): m is { id: string; name: string } => !!m);
  return (
    <span className="flex -space-x-2">
      {ms.slice(0, 5).map((m) => (
        <span key={m.id} className="rounded-full ring-2 ring-sheet">
          <Face name={m.name} size={30} />
        </span>
      ))}
    </span>
  );
}
