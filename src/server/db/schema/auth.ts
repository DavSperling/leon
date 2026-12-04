import { sql } from 'drizzle-orm';
import { boolean, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Locale } from '@/i18n/request';
import { COMPANY_SIZES } from '@/lib/onboarding';

// Tables de Better Auth (0002-auth.sql) : noms de colonnes en camelCase, tels que Better Auth les génère.
export const users = pgTable('user', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull(),
  image: text('image'),
  twoFactorEnabled: boolean('twoFactorEnabled').notNull().default(false),
  about: text('about'),
  // Sa langue choisie (0094), que la base borne à celles de l'écran ; null : jamais choisie.
  locale: text('locale').$type<Locale>(),
  // Posé à la suppression du compte (0040) : la ligne reste, vidée de ce qui rend la personne joignable.
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  // L'accès sur autorisation des essais (0108, auth/access.ts) : la demande d'un espace, puis l'accord d'un admin.
  accessRequestedAt: timestamp('accessRequestedAt', { withTimezone: true }),
  accessApprovedAt: timestamp('accessApprovedAt', { withTimezone: true }),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updatedAt', { withTimezone: true }).notNull().defaultNow(),
});

export const organizations = pgTable('organization', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  logo: text('logo'),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
  metadata: text('metadata'),
  size: text('size', { enum: COMPANY_SIZES }), // onboarding (0043)
  // Le site de l'entreprise, normalisé en https (0109, website/address.ts) ; ses pages sont des documents.
  website: text('website'),
});

export const members = pgTable('member', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organizationId')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('userId')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
  // Onboarding (0043) : des identifiants de src/lib/onboarding.ts ; "onboardedAt" nul = étape 1 à faire.
  department: text('department'),
  job: text('job'),
  seniority: smallint('seniority'),
  goals: text('goals').array().notNull().default(sql`'{}'`),
  onboardedAt: timestamp('onboardedAt', { withTimezone: true }),
  // Son manager a été choisi ou retiré à la main : l'import de l'annuaire n'y touche plus (0058).
  rattachementManuel: boolean('rattachementManuel').notNull().default(false),
  // Le réglage `noter` du compte (0068, C16) : daté, `remember` refuse d'écrire ; nul, il écrit (members.ts).
  noterRefuseLe: timestamp('noterRefuseLe', { withTimezone: true }),
  // L'interrupteur du rêve (0107, C15) : daté, le rêve est coupé ; nul, il est allumé (members.ts).
  reveCoupeLe: timestamp('reveCoupeLe', { withTimezone: true }),
});

// SSO d'entreprise d'un espace (0053, plugin @better-auth/sso) : lu ici pour l'écran des réglages, écrit par Better Auth.
export const ssoProviders = pgTable('ssoProvider', {
  id: uuid('id').primaryKey().defaultRandom(),
  issuer: text('issuer').notNull(),
  oidcConfig: text('oidcConfig'),
  samlConfig: text('samlConfig'),
  userId: uuid('userId').notNull(),
  providerId: text('providerId').notNull().unique(),
  organizationId: text('organizationId'),
  domain: text('domain').notNull(),
  domainVerified: boolean('domainVerified'),
});
