import type { ReactNode } from 'react';
import { GlassCard } from '@/components/verre/ui/surfaces';

/** L'hôte d'un site en cours de saisie (`exemple.fr`, `https://exemple.fr/…`), ou null tant que ce n'en est pas un.
 *  Pour l'aperçu seulement : la vraie vérification est celle du serveur (website/address.ts). */
export const typedHost = (value: string): string | null =>
  /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/:?#]|$)/i
    .exec(value.trim())?.[1]
    ?.toLowerCase() ?? null;

/** Une feuille qui porte un titre : « Vos outils de code ». */
export function PreviewCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <GlassCard className="px-6 py-5">
      <h2 className="mb-4 text-title font-semibold text-fg">{title}</h2>
      {children}
    </GlassCard>
  );
}
