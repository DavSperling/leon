import { pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { FAMILLES_PARTAGE } from '@/lib/partage';
import { organizations, users } from './auth';

// Ouvrir sa mémoire à un coéquipier (0108-partage-memoire.sql). Une clé par famille de l'auteur (et par dépôt pour le
// code), que portent ses lignes dans `cle_partage` ; un partage la donne à un membre ou à un groupe. RLS : ses clés à
// l'auteur seul, créées par creer_cle_partage ; un partage à l'auteur et à son destinataire, écrit par donner_partage,
// refermé par l'auteur. Le module n'exporte que des tables : le contrat de schéma lit Object.values du module.

export const clesPartage = pgTable('cles_partage', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  ownerUserId: uuid('owner_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  famille: text('famille', { enum: FAMILLES_PARTAGE }).notNull(),
  // Le dépôt d'une clé `code` seulement : github.com/<propriétaire>/<dépôt>.
  projet: text('projet'),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

export const partages = pgTable(
  'partages',
  {
    // Clé étrangère composée (tenant_id, cle_id) en SQL, on delete cascade.
    tenantId: uuid('tenant_id').notNull(),
    cleId: uuid('cle_id').notNull(),
    // Un membre ou un groupe de l'organisation : pas de clé étrangère.
    destinataire: uuid('destinataire').notNull(),
    ouvertPar: uuid('ouvert_par')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.cleId, table.destinataire] })],
);
