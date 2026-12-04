'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { type ChangeEvent, useId, useRef, useState, useTransition } from 'react';
import {
  setLocaleAction,
  updateAboutAction,
  updateProfileAction,
  updateProfileImageAction,
} from '@/app/(app)/settings/actions';
import { Avatar, toast } from '@/components/verre';
import { PROFILE_AVATARS } from '@/lib/profile-avatars';
import { cn, nb, useTheme } from '@/lib/verre';
import { Btn, Card, Field, inputCls, Segmented, SPRING, Spinner } from './bits';

// Better Auth peut ranger plusieurs rôles séparés par des virgules.
export const roleLabel = (role: string, labels: Record<string, string>) =>
  role
    .split(',')
    .map((r) => labels[r] ?? r)
    .join(', ');

// setLocaleAction lit un formulaire : le pied du site public s'en sert sans JavaScript.
const localeForm = (locale: string) => {
  const data = new FormData();
  data.set('locale', locale);
  return data;
};

// L'approche de la limite : le compteur ne se montre qu'à 50 caractères d'elle.
const NEAR = 50;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

async function compactPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  if (bitmap.width > 12_000 || bitmap.height > 12_000) {
    bitmap.close();
    throw new Error('image dimensions');
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('image canvas');
  }
  const crop = Math.min(bitmap.width, bitmap.height);
  context.drawImage(
    bitmap,
    (bitmap.width - crop) / 2,
    (bitmap.height - crop) / 2,
    crop,
    crop,
    0,
    0,
    128,
    128,
  );
  bitmap.close();
  for (const quality of [0.78, 0.66, 0.54]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', quality),
    );
    if (!blob) throw new Error('image encoding');
    if (blob.size <= 24_000) {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') resolve(reader.result);
          else reject(new Error('image read'));
        };
        reader.onerror = () => reject(new Error('image read'));
        reader.readAsDataURL(blob);
      });
    }
  }
  throw new Error('image too large');
}

/** Le visage : la photo ou l'avatar pixelisé choisi, sinon les initiales. */
function Face({ src, name, size }: { src: string | null; name: string; size: 76 | 38 }) {
  return (
    <Avatar
      name={name}
      src={src}
      className={size === 76 ? 'size-[76px] text-[26px]' : 'size-[38px] text-[13px]'}
    />
  );
}

/**
 * L'onglet Profil, dessin de la maquette du 02/12 : à gauche le nom, l'adresse, « À propos de vous », la langue et le
 * thème, avec « Enregistrer » au pied (le nom et « À propos » ; la langue et le thème s'appliquent dès qu'on les
 * choisit) ; à droite la photo et les avatars à choisir, enregistrés tout de suite.
 */
export function ProfileSettings({
  name,
  email,
  image,
  about,
  aboutMax,
}: {
  name: string;
  email: string;
  image?: string | null;
  about: string;
  aboutMax: number;
}) {
  const t = useTranslations('security');
  const a = useTranslations('about');
  const p = useTranslations('preferences');
  const r = useTranslations('reglages');
  const locale = useLocale();
  const { theme, setTheme } = useTheme();
  const ids = useId();
  const file = useRef<HTMLInputElement>(null);
  // ce que le serveur tient, et ce qui est tapé
  const [saved, setSaved] = useState({ name, about });
  const [draft, setDraft] = useState({ name, about });
  const [errors, setErrors] = useState<{ name?: string; about?: string }>({});
  const [pic, setPic] = useState(image ?? null);
  const [photoError, setPhotoError] = useState<string>();
  const [lang, setLang] = useState(locale === 'en' ? 'en' : 'fr');
  const [saving, startSaving] = useTransition();
  const [loading, startLoading] = useTransition();
  const [, startLocale] = useTransition();
  const dirty = draft.name !== saved.name || draft.about !== saved.about;

  const savePhoto = (next: string | null, work?: () => Promise<string>) => {
    if (loading) return;
    setPhotoError(undefined);
    startLoading(async () => {
      try {
        const value = work ? await work() : next;
        const result = await updateProfileImageAction(value);
        if ('error' in result) return setPhotoError(result.error);
        setPic(value);
      } catch {
        setPhotoError(work ? t('photoInvalid') : t('photoFailed'));
      }
    });
  };

  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > MAX_PHOTO_BYTES)
      return setPhotoError(t('photoInvalid'));
    savePhoto(null, () => compactPhoto(f));
  };

  const save = () => {
    if (saving) return;
    // rien de changé : déjà enregistré
    if (!dirty) return toast.success(r('saved'));
    const next = draft;
    const trimmed = next.name.trim();
    if (!trimmed || trimmed.length > 100) return setErrors({ name: t('nameInvalid') });
    setErrors({});
    startSaving(async () => {
      const [named, told] = await Promise.all([
        next.name === saved.name
          ? null
          : updateProfileAction(next.name).catch(() => ({ error: t('profileFailed') })),
        next.about === saved.about
          ? null
          : updateAboutAction(next.about).catch(() => ({ error: a('failed') })),
      ]);
      const failed = {
        name: named && 'error' in named ? named.error : undefined,
        about: told && 'error' in told ? told.error : undefined,
      };
      setErrors(failed);
      setSaved((was) => ({
        name: named && !failed.name ? next.name : was.name,
        about: told && !failed.about ? next.about : was.about,
      }));
      if (!failed.name && !failed.about) toast.success(r('saved'));
    });
  };

  const near = draft.about.length >= aboutMax - NEAR;
  const choices: (string | null)[] = [null, ...PROFILE_AVATARS];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-4 max-lg:grid-cols-1">
      <Card i={0} className="p-6">
        <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
          <Field label={t('name')} hint={errors.name && nb(errors.name)} bad={Boolean(errors.name)}>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              autoComplete="name"
              maxLength={100}
              aria-invalid={errors.name ? true : undefined}
              className={inputCls}
            />
          </Field>
          <Field label={r('email')}>
            <input value={email} disabled className={inputCls} />
          </Field>
        </div>
        <div className="mt-4">
          <Field
            label={a('title')}
            hint={
              errors.about
                ? nb(errors.about)
                : near
                  ? `${draft.about.length} / ${aboutMax}`
                  : r('aboutHint')
            }
            bad={Boolean(errors.about)}
          >
            <textarea
              value={draft.about}
              onChange={(e) => setDraft({ ...draft, about: e.target.value })}
              maxLength={aboutMax}
              rows={3}
              placeholder={nb(a('placeholder'))}
              aria-invalid={errors.about ? true : undefined}
              className={cn(inputCls, 'h-auto resize-none py-2.5 leading-[1.5]')}
            />
          </Field>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
          <div>
            <div className="mb-1.5 text-[13px] font-medium">{r('language')}</div>
            <Segmented
              id="profil-lang"
              label={r('language')}
              value={lang}
              onChange={(value) => {
                setLang(value);
                startLocale(() => setLocaleAction(localeForm(value)));
              }}
              options={[
                { v: 'fr', label: p('french') },
                { v: 'en', label: p('english') },
              ]}
            />
          </div>
          <div>
            <div className="mb-1.5 text-[13px] font-medium">{p('theme')}</div>
            <Segmented
              id="profil-theme"
              label={p('theme')}
              value={theme === 'dark' ? 'sombre' : 'clair'}
              onChange={(value) => setTheme(value === 'sombre' ? 'dark' : 'light')}
              options={[
                { v: 'clair', label: p('light') },
                { v: 'sombre', label: p('dark') },
              ]}
            />
          </div>
        </div>
        <div className="mt-6 flex justify-end border-t border-line pt-5">
          <Btn kind="primary" busy={saving} onClick={save}>
            {t('save')}
          </Btn>
        </div>
      </Card>

      <Card i={1} className="p-6">
        <div className="flex items-center gap-4">
          <div className="relative">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={pic ?? 'initiales'}
                initial={{ opacity: 0, scale: 0.7, rotate: -8 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.7 }}
                transition={SPRING}
              >
                <Face src={pic} name={saved.name} size={76} />
              </motion.div>
            </AnimatePresence>
            {loading && (
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-sheet/70">
                <Spinner className="size-5 text-fg" />
              </span>
            )}
          </div>
          <div className="flex flex-col items-start gap-1.5">
            <Btn onClick={() => file.current?.click()} disabled={loading}>
              {r('changePhoto')}
            </Btn>
            {pic && (
              <Btn kind="quiet" disabled={loading} onClick={() => savePhoto(null)}>
                {r('removePhoto')}
              </Btn>
            )}
          </div>
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            aria-label={r('changePhoto')}
            onChange={upload}
          />
        </div>
        {photoError && (
          <p role="alert" className="mt-3 text-[12px] text-destructive">
            {nb(photoError)}
          </p>
        )}
        <div id={`${ids}-pick`} className="mt-6 text-[13px] font-medium">
          {r('orChoose')}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: un groupe de boutons bascule, pas un formulaire (fieldset) */}
        <div role="group" aria-labelledby={`${ids}-pick`} className="mt-2.5 flex flex-wrap gap-1.5">
          {choices.map((choice, i) => (
            <motion.button
              key={choice ?? 'initiales'}
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.94 }}
              disabled={loading}
              aria-pressed={pic === choice}
              aria-label={choice ? t('pixelAvatar', { number: i }) : t('useInitials')}
              onClick={() => pic !== choice && savePhoto(choice)}
              className="relative rounded-full p-1"
            >
              {pic === choice && (
                <motion.span
                  layoutId="pic-ring"
                  className="absolute inset-0 rounded-full ring-2 ring-ink"
                  transition={SPRING}
                />
              )}
              <Face src={choice} name={saved.name} size={38} />
            </motion.button>
          ))}
        </div>
      </Card>
    </div>
  );
}
