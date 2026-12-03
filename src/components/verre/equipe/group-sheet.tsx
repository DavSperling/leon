'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import { deleteGroupAction, saveGroupAction } from '@/app/(app)/settings/actions';
import { toast } from '@/components/verre';
import { DangerZone, Face, Label, Primary, Sheet, SPRING } from '@/components/verre/documents/look';
import { departmentLabelKey } from '@/lib/onboarding';
import { cn, nb } from '@/lib/verre';
import type { Groupe } from '@/server/auth/groupes';

type Member = { id: string; name: string };
// `group` nul : un nouveau groupe.
export type GroupOpen = { group: Groupe | null; session: number };

/**
 * Un groupe, au dessin de la maquette : son nom, ses membres (un clic les retire ou les ajoute, enregistré tout de
 * suite), « Supprimer le groupe ». Un service se lit seulement : le service de chacun le compose.
 */
export function GroupSheet({
  opened,
  onClose,
  members,
}: {
  opened: GroupOpen | null;
  onClose: () => void;
  members: Member[];
}) {
  const t = useTranslations('team');
  const s = useTranslations('settings');
  const o = useTranslations('onboarding');
  const last = useRef<GroupOpen | null>(null);
  if (opened) last.current = opened;
  const cur = last.current;
  const g = cur?.group ?? null;
  const title = g ? (g.nom ?? o(departmentLabelKey(g.service))) : s('groupNew');
  return (
    <Sheet
      open={opened !== null}
      onOpenChange={(next) => !next && onClose()}
      title={nb(title)}
      sub={g?.service ? t('groupDepartment') : t('groupKind')}
    >
      {cur && (
        <GroupBody key={cur.session} group={g} label={title} members={members} onClose={onClose} />
      )}
    </Sheet>
  );
}

function GroupBody({
  group,
  label,
  members,
  onClose,
}: {
  group: Groupe | null;
  label: string;
  members: Member[];
  onClose: () => void;
}) {
  const t = useTranslations('team');
  const s = useTranslations('settings');
  const [name, setName] = useState(group?.nom ?? '');
  const [chosen, setChosen] = useState<string[]>(group?.membres ?? []);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const readOnly = Boolean(group?.service);
  const inside = chosen
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is Member => !!m);
  const outside = members.filter((m) => !chosen.includes(m.id));

  // Un groupe existant s'enregistre à chaque geste ; un refus remet l'écran comme avant.
  const save = (nextName: string, nextChosen: string[]) => {
    if (!group) return;
    const before = { name, chosen };
    setName(nextName);
    setChosen(nextChosen);
    startTransition(async () => {
      const result = await saveGroupAction(group.id, nextName, nextChosen).catch(() => ({
        error: s('groupRefused'),
      }));
      if ('error' in result) {
        setError(result.error);
        setName(before.name);
        setChosen(before.chosen);
      } else {
        setError(null);
        toast(t('savedDot'));
      }
    });
  };
  const setMembers = (next: string[]) => (group ? save(name, next) : setChosen(next));
  const create = () =>
    startTransition(async () => {
      const nom = name.trim();
      const result = await saveGroupAction(null, nom, chosen).catch(() => ({
        error: s('groupRefused'),
      }));
      if ('error' in result) setError(result.error);
      else {
        toast(t('groupCreated', { name: nom }));
        onClose();
      }
    });
  const remove = () =>
    startTransition(async () => {
      const { ok } = await deleteGroupAction(group?.id ?? '').catch(() => ({ ok: false }));
      if (ok) {
        toast(s('groupDeleted', { name: label }));
        onClose();
      } else toast.error(s('groupRefused'));
    });

  return (
    <>
      <Label>
        <label htmlFor="nom-groupe">{s('groupName')}</label>
      </Label>
      <input
        id="nom-groupe"
        // biome-ignore lint/a11y/noAutofocus: un nouveau groupe commence par son nom
        autoFocus={!group}
        value={readOnly ? label : name}
        readOnly={readOnly}
        maxLength={80}
        placeholder={t('groupPlaceholder')}
        aria-invalid={error !== null || undefined}
        aria-describedby={error ? 'groupe-erreur' : undefined}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          if (!group || readOnly) return;
          const v = e.target.value.trim();
          if (v && v !== group.nom) save(v, chosen);
          else setName(group.nom ?? '');
        }}
        className="h-11 w-full rounded-xl border border-line bg-sheet px-3.5 text-[15px] font-medium outline-none placeholder:text-muted focus:border-fg read-only:text-muted aria-invalid:border-destructive"
      />
      {error && (
        <p id="groupe-erreur" role="alert" className="mt-2 text-[13px] text-destructive">
          {nb(error)}
        </p>
      )}

      <div className="mt-7">
        <Label>{t('groupMembers')}</Label>
        <div className="flex min-h-[44px] flex-wrap gap-1.5 rounded-2xl border border-line bg-sheet p-2">
          <AnimatePresence initial={false} mode="popLayout">
            {inside.map((m) => (
              <motion.span
                key={m.id}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={SPRING}
                className={cn(
                  'flex h-8 items-center gap-1.5 rounded-full bg-selected pl-1 text-[13px] font-medium',
                  readOnly ? 'pr-3' : 'pr-1',
                )}
              >
                <Face name={m.name} size={24} />
                {nb(m.name)}
                {!readOnly && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setMembers(chosen.filter((x) => x !== m.id))}
                    aria-label={t('removeFromGroup', { name: m.name })}
                    className="flex size-6 items-center justify-center rounded-full text-muted hover:bg-sheet hover:text-fg"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 16 16"
                      className="size-3"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    >
                      <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
                    </svg>
                  </button>
                )}
              </motion.span>
            ))}
          </AnimatePresence>
          {!inside.length && (
            <span className="px-2 py-1.5 text-[13px] text-muted">{t('nobodyYet')}</span>
          )}
        </div>
      </div>

      {!readOnly && outside.length > 0 && (
        <div className="mt-5">
          <Label>{t('addToGroup')}</Label>
          <div className="flex flex-wrap gap-1.5">
            <AnimatePresence initial={false} mode="popLayout">
              {outside.map((m) => (
                <motion.button
                  key={m.id}
                  type="button"
                  layout
                  disabled={pending}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={SPRING}
                  onClick={() => setMembers([...chosen, m.id])}
                  className="flex h-8 items-center gap-1.5 rounded-full border border-line bg-sheet pr-3 pl-2.5 text-[13px] font-medium text-muted hover:border-ink hover:text-fg"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    className="size-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path d="M8 3.5v9M3.5 8h9" />
                  </svg>
                  {nb(m.name)}
                </motion.button>
              ))}
            </AnimatePresence>
          </div>
        </div>
      )}

      {group ? (
        !readOnly && (
          <DangerZone
            label={t('deleteGroup')}
            text={nb(t('deleteGroupAsk', { name: label }))}
            yes={s('groupDelete')}
            busy={pending}
            onYes={remove}
          />
        )
      ) : (
        <Primary
          className="mt-8 h-12 w-full justify-center"
          loading={pending}
          disabled={!name.trim()}
          onClick={create}
        >
          {t('createGroup')}
        </Primary>
      )}
    </>
  );
}
