import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import { cache } from 'react';
import { z } from 'zod';
import {
  DEPARTMENT_IDS,
  type Department,
  type Goal,
  isDepartment,
  isJobOf,
  SENIORITY_LEVELS,
} from '@/lib/onboarding';
import { db } from '@/server/db/client';
import { members, organizations, users } from '@/server/db/schema/auth';
import { sources } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import type { TenantContext } from './tenant-context';

// L'étape 1 de l'onboarding (docs/specs/2026-10-28-onboarding.md). Le propriétaire n'y donne que le site de
// l'entreprise, facultatif (son poste se règle plus tard depuis Mon équipe) ; un membre choisit ses attentes (son poste
// vient d'un administrateur). Une étape validée ("onboardedAt" posé) ne se réécrit plus.

export type Placement = { department: string | null; job: string | null; seniority: number | null };
export type OnboardingMember = Placement & {
  role: string;
  goals: string[];
  onboardedAt: Date | null;
};
// Service, poste et niveau d'une personne : l'étape du propriétaire, le lien d'invitation et le choix d'un
// administrateur vérifient tous les trois contre les listes de `@/lib/onboarding`. Aucun message : le code d'erreur
// est le champ. `when` : le poste se vérifie même si un autre champ est faux (et résiste à une valeur nulle).
export const PlacementSchema = z
  .object({
    department: z.enum(DEPARTMENT_IDS),
    job: z.string(),
    seniority: z.coerce.number().int().min(1).max(SENIORITY_LEVELS.length),
  })
  .refine(({ department, job }) => isJobOf(department, job), {
    path: ['job'],
    when: ({ value }) =>
      isDepartment(String((value as { department?: unknown } | null | undefined)?.department)),
  });
export type ValidPlacement = z.infer<typeof PlacementSchema>;

// `website` : déjà normalisé (website/address.ts), ou null. `department` : le rôle choisi à l'arrivée, déjà vérifié
// contre la liste ; absent ou null, le service reste tel quel (réglé plus tard depuis Mon équipe).
export type OwnerStep = { website: string | null; department?: Department | null };

// Better Auth peut ranger plusieurs rôles séparés par des virgules (comme isAdminRole, members.ts).
export function spaceRole(role: string): 'owner' | 'admin' | 'member' {
  const roles = role.split(',');
  if (roles.includes('owner')) return 'owner';
  return roles.includes('admin') ? 'admin' : 'member';
}

// cache() : lue par le layout et par des pages, une seule fois par rendu (même contexte, voir session.ts).
export const readOnboardingMember = cache(
  async (ctx: TenantContext): Promise<OnboardingMember | null> => {
    const [row] = await db
      .select({
        role: members.role,
        department: members.department,
        job: members.job,
        seniority: members.seniority,
        goals: members.goals,
        onboardedAt: members.onboardedAt,
      })
      .from(members)
      .where(and(eq(members.userId, ctx.userId), eq(members.organizationId, ctx.tenantId)))
      .limit(1);
    return row ?? null;
  },
);

// La condition d'écriture est dans le SQL : « onboardedAt » nul, et pour le propriétaire seul, le rôle owner.
const pending = (ctx: TenantContext) =>
  and(
    eq(members.userId, ctx.userId),
    eq(members.organizationId, ctx.tenantId),
    isNull(members.onboardedAt),
  );

export async function completeOwnerStep(ctx: TenantContext, step: OwnerStep): Promise<boolean> {
  return db.transaction(async (tx) => {
    const done = await tx
      .update(members)
      .set({ onboardedAt: sql`now()`, ...(step.department ? { department: step.department } : {}) })
      .where(and(pending(ctx), sql`string_to_array(${members.role}, ',') && array['owner']`))
      .returning({ id: members.id });
    if (done.length === 0) return false;
    if (step.website !== null)
      await tx
        .update(organizations)
        .set({ website: step.website })
        .where(eq(organizations.id, ctx.tenantId));
    return true;
  });
}

export async function completeMemberStep(ctx: TenantContext, goals: Goal[]): Promise<boolean> {
  const done = await db
    .update(members)
    .set({ goals, onboardedAt: sql`now()` })
    .where(pending(ctx))
    .returning({ id: members.id });
  return done.length > 0;
}

// Vrai si l'espace n'a qu'un membre dont le compte n'est pas supprimé : seul, on n'a personne à inviter encore.
export async function isSoleMember(ctx: TenantContext): Promise<boolean> {
  const [row] = await db
    .select({ n: count() })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.organizationId, ctx.tenantId), isNull(users.deletedAt)));
  return row?.n === 1;
}

// Le site donné à l'étape 1, pour l'écran de fin ; null s'il n'y en a pas.
export async function organizationWebsite(ctx: TenantContext): Promise<string | null> {
  const [row] = await db
    .select({ website: organizations.website })
    .from(organizations)
    .where(eq(organizations.id, ctx.tenantId));
  return row?.website ?? null;
}

/** Le chemin lisible d'une page rangée par la lecture du site (`exemple.fr/tarifs.txt` → `/tarifs`, l'accueil → `/`). */
export const websitePagePath = (title: string, host: string): string => {
  const slug = title.replace(`${host}/`, '').replace(/\.txt$/, '');
  return slug === 'index' ? '/' : `/${slug}`;
};

// Les pages du site que Leon a déjà rangées pour cette personne (website/worker.ts : un dossier au nom du site, à son
// nom), dans l'ordre de lecture. L'écran de fin les montre arriver pendant que la lecture se fait.
export async function websitePages(ctx: TenantContext): Promise<string[]> {
  const website = await organizationWebsite(ctx);
  if (!website) return [];
  const host = new URL(website).hostname;
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({ title: sources.title })
      .from(sources)
      .where(
        and(
          eq(sources.tenantId, ctx.tenantId),
          eq(sources.kind, 'document'),
          eq(sources.ownerUserId, ctx.userId),
          sql`${sources.metadata}->'folder'->>'name' = ${host}`,
        ),
      )
      .orderBy(asc(sources.createdAt))
      .limit(8),
  );
  return rows.map((row) => websitePagePath(row.title ?? '', host));
}
