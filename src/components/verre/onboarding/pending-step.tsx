import { getTranslations } from 'next-intl/server';
import { nb } from '@/lib/verre/nb';

/** Pendant les essais : le compte existe, l'espace attend l'accord de l'équipe Leon (auth/access.ts). */
export async function PendingStep({ email }: { email: string }) {
  const t = await getTranslations('onboarding.pending');
  return (
    <div className="mx-auto mt-[max(3vh,calc(50dvh-320px))] grid w-full max-w-[560px] justify-items-start gap-4 rounded-card border border-line bg-sheet p-8 shadow-lift max-[599px]:px-5 max-[599px]:py-6">
      <h1 className="text-h1 font-semibold tracking-[-0.02em] text-fg">{t('title')}</h1>
      <p className="text-title text-pretty text-muted">{nb(t('lead', { email }))}</p>
    </div>
  );
}
