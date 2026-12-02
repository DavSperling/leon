import { isCodeSessionKind, type SourceKind } from '@/capture/turn';
import { PROVIDER_FAMILIES, PROVIDER_FAMILIES_ORDER } from './providers';

// Ce qu'une personne ouvre de sa mémoire à un coéquipier (0108, docs/specs/2026-12-01-partage-memoire.md) : une
// famille, dépôt par dépôt pour le code. famille_de (0108) dit la même chose en base ; le test 0108 compare.
export const FAMILLES_PARTAGE = [
  'code',
  'conversations',
  'documents',
  ...PROVIDER_FAMILIES_ORDER,
] as const;
export type FamillePartage = (typeof FAMILLES_PARTAGE)[number];

// Teams et Teams Chat n'ont pas de famille : un lieu Teams garde les droits de ses membres (0097), il ne s'ouvre pas.
export function familleDe(kind: SourceKind): FamillePartage | null {
  if (isCodeSessionKind(kind)) return 'code';
  switch (kind) {
    case 'leon_fil':
    case 'mcp_remember':
      return 'code';
    case 'claude_ai':
    case 'chatgpt':
      return 'conversations';
    case 'document':
      return 'documents';
    case 'teams':
    case 'teamschats':
      return null;
    default:
      return PROVIDER_FAMILIES[kind];
  }
}
