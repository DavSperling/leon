import { PROVIDER_IDS, type ProviderId, type SourceKind } from '@/capture/turn';

// Libellés et familles des 46 outils branchables. Données pures : lues par l'interface et les libellés.

export const PROVIDER_FAMILIES_ORDER = [
  'dev',
  'reunions',
  'projet',
  'crm',
  'support',
  'mails',
] as const;
export type ProviderFamily = (typeof PROVIDER_FAMILIES_ORDER)[number];

export const FAMILY_LABELS: Record<ProviderFamily, string> = {
  dev: 'Dev',
  reunions: 'Réunions',
  projet: 'Projet',
  crm: 'CRM',
  support: 'Support',
  mails: 'Mails, chat et agenda',
};

// Les mêmes en anglais, pour le site public.
export const FAMILY_LABELS_EN: Record<ProviderFamily, string> = {
  dev: 'Dev',
  reunions: 'Meetings',
  projet: 'Project management',
  crm: 'CRM',
  support: 'Support',
  mails: 'Email, chat and calendar',
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  github: 'GitHub',
  notion: 'Notion',
  linear: 'Linear',
  granola: 'Granola',
  fathom: 'Fathom',
  fireflies: 'Fireflies',
  tldv: 'tl;dv',
  circleback: 'Circleback',
  claap: 'Claap',
  leexi: 'Leexi',
  gong: 'Gong',
  jira: 'Jira',
  confluence: 'Confluence',
  gitlab: 'GitLab',
  asana: 'Asana',
  clickup: 'ClickUp',
  trello: 'Trello',
  monday: 'monday.com',
  shortcut: 'Shortcut',
  plane: 'Plane',
  airtable: 'Airtable',
  sentry: 'Sentry',
  hubspot: 'HubSpot',
  attio: 'Attio',
  folk: 'folk',
  pipedrive: 'Pipedrive',
  close: 'Close',
  intercom: 'Intercom',
  zendesk: 'Zendesk',
  freshdesk: 'Freshdesk',
  helpscout: 'Help Scout',
  front: 'Front',
  plain: 'Plain',
  crisp: 'Crisp',
  missive: 'Missive',
  basecamp: 'Basecamp',
  miro: 'Miro',
  productboard: 'Productboard',
  outlook: 'Outlook',
  gmail: 'Gmail',
  drive: 'Google Drive',
  slack: 'Slack',
  onedrive: 'OneDrive / SharePoint',
  teams: 'Teams',
  teamschats: 'Teams Chat',
  whatsapp: 'WhatsApp',
};

export const PROVIDER_FAMILIES: Record<ProviderId, ProviderFamily> = {
  github: 'dev',
  notion: 'dev',
  linear: 'dev',
  granola: 'reunions',
  fathom: 'reunions',
  fireflies: 'reunions',
  tldv: 'reunions',
  circleback: 'reunions',
  claap: 'reunions',
  leexi: 'reunions',
  gong: 'reunions',
  jira: 'projet',
  confluence: 'projet',
  gitlab: 'dev',
  asana: 'projet',
  clickup: 'projet',
  trello: 'projet',
  monday: 'projet',
  shortcut: 'projet',
  plane: 'projet',
  airtable: 'projet',
  sentry: 'dev',
  hubspot: 'crm',
  attio: 'crm',
  folk: 'crm',
  pipedrive: 'crm',
  close: 'crm',
  intercom: 'support',
  zendesk: 'support',
  freshdesk: 'support',
  helpscout: 'support',
  front: 'support',
  plain: 'support',
  crisp: 'support',
  missive: 'support',
  basecamp: 'projet',
  miro: 'projet',
  productboard: 'projet',
  outlook: 'mails',
  gmail: 'mails',
  drive: 'projet',
  slack: 'mails',
  onedrive: 'projet',
  teams: 'mails',
  teamschats: 'mails',
  whatsapp: 'mails',
};

// Ce qu'un manager peut suivre chez les gens sous lui (écran « Mon équipe ») : chaque famille d'outils, et les documents
// ajoutés à la main. Il n'en lit que ce que ses droits lui ouvrent, et leur privé s'il le lit (0057).
export const FOLLOW_FAMILIES = [
  'dev',
  'reunions',
  'projet',
  'crm',
  'support',
  'mails',
  'documents',
] as const;
export type FollowFamily = (typeof FOLLOW_FAMILIES)[number];

export function toolsOfFamilies(families: readonly FollowFamily[]): SourceKind[] {
  const tools: SourceKind[] = PROVIDER_IDS.filter((id) =>
    families.some((family) => family === PROVIDER_FAMILIES[id]),
  );
  if (families.includes('documents')) tools.push('document');
  return tools;
}
