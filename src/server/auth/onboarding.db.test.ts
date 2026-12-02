import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { members, organizations, users } from '@/server/db/schema/auth';
import { sources } from '@/server/db/schema/memory';
import { adminDb } from '@/test/db';
import { createTestTenant, createTestUser } from '@/test/fixtures';
import {
  completeMemberStep,
  completeOwnerStep,
  isSoleMember,
  organizationWebsite,
  readOnboardingMember,
  spaceRole,
  websitePages,
} from './onboarding';
import type { TenantContext } from './tenant-context';

const step = { website: 'https://exemple.fr' };

// Chaque test a son espace : Ana en est propriétaire, Bob membre. Les updates visent leurs propres lignes
// (la base de test est partagée entre les workers).
let tenantId: string;
let ana: TenantContext;
let bob: TenantContext;

const setRole = (ctx: TenantContext, role: string) =>
  adminDb
    .update(members)
    .set({ role })
    .where(and(eq(members.userId, ctx.userId), eq(members.organizationId, ctx.tenantId)));

const websiteOf = () => organizationWebsite(ana);

beforeEach(async () => {
  const tenant = await createTestTenant(['Ana', 'Bob']);
  tenantId = tenant.tenantId;
  [ana, bob] = tenant.members as [TenantContext, TenantContext];
  await setRole(ana, 'owner');
});

describe('readOnboardingMember', () => {
  it("un membre neuf n'a ni poste ni étape validée", async () => {
    expect(await readOnboardingMember(bob)).toEqual(
      expect.objectContaining({
        department: null,
        job: null,
        seniority: null,
        goals: [],
        onboardedAt: null,
        role: 'member',
      }),
    );
  });

  it("rend null pour qui n'est pas membre de l'espace", async () => {
    expect(await readOnboardingMember({ ...bob, tenantId: crypto.randomUUID() })).toBeNull();
  });
});

describe('completeOwnerStep', () => {
  it("le propriétaire valide l'étape et donne le site, sans poste ni taille", async () => {
    expect(await completeOwnerStep(ana, step)).toBe(true);
    expect(await readOnboardingMember(ana)).toEqual(
      expect.objectContaining({
        department: null,
        job: null,
        seniority: null,
        goals: [],
        onboardedAt: expect.any(Date),
      }),
    );
    expect(await websiteOf()).toBe('https://exemple.fr');
    const [org] = await adminDb.select().from(organizations).where(eq(organizations.id, tenantId));
    expect(org?.size).toBeNull();
  });

  it('valide aussi sans site', async () => {
    expect(await completeOwnerStep(ana, { website: null })).toBe(true);
    expect(await websiteOf()).toBeNull();
  });

  it("ne réécrit rien une fois l'étape validée", async () => {
    await completeOwnerStep(ana, step);
    expect(await completeOwnerStep(ana, { website: 'https://autre.fr' })).toBe(false);
    expect(await websiteOf()).toBe('https://exemple.fr');
  });

  it("refuse l'étape du propriétaire à un membre", async () => {
    expect(await completeOwnerStep(bob, step)).toBe(false);
    expect(await readOnboardingMember(bob)).toEqual(expect.objectContaining({ onboardedAt: null }));
    expect(await websiteOf()).toBeNull();
  });

  it('accepte un propriétaire qui a plusieurs rôles (« owner,admin »)', async () => {
    await setRole(ana, 'owner,admin');
    expect(await completeOwnerStep(ana, step)).toBe(true);
  });

  it("refuse l'étape à un administrateur qui n'est pas propriétaire", async () => {
    await setRole(bob, 'admin');
    expect(await completeOwnerStep(bob, step)).toBe(false);
    expect(await websiteOf()).toBeNull();
  });
});

describe('completeMemberStep', () => {
  it('le membre enregistre ses attentes sans toucher au poste fixé par un administrateur', async () => {
    await adminDb
      .update(members)
      .set({ department: 'sales', job: 'sdr', seniority: 3 })
      .where(and(eq(members.userId, bob.userId), eq(members.organizationId, tenantId)));

    expect(await completeMemberStep(bob, ['meetings'])).toBe(true);
    expect(await readOnboardingMember(bob)).toEqual(
      expect.objectContaining({
        department: 'sales',
        job: 'sdr',
        seniority: 3,
        goals: ['meetings'],
        onboardedAt: expect.any(Date),
      }),
    );
    expect(await completeMemberStep(bob, ['find'])).toBe(false);
    expect(await readOnboardingMember(bob)).toEqual(
      expect.objectContaining({ goals: ['meetings'] }),
    );
  });
});

describe('spaceRole', () => {
  it('lit les rôles séparés par des virgules, owner avant admin', () => {
    expect(spaceRole('owner')).toBe('owner');
    expect(spaceRole('admin,owner')).toBe('owner');
    expect(spaceRole('admin')).toBe('admin');
    expect(spaceRole('member')).toBe('member');
  });
});

describe('isSoleMember', () => {
  it('vrai seul, faux à deux, vrai si le second compte est supprimé', async () => {
    const solo = (await createTestTenant(['Seule'])).members[0] as TenantContext;
    expect(await isSoleMember(solo)).toBe(true);

    const second = await createTestUser(solo.tenantId, 'Bob');
    expect(await isSoleMember(solo)).toBe(false);

    await adminDb.update(users).set({ deletedAt: new Date() }).where(eq(users.id, second.userId));
    expect(await isSoleMember(solo)).toBe(true);
  });
});

describe('websitePages', () => {
  // Ce que range website/worker.ts : une source par page, dans un dossier au nom du site, à celui qui l'a donné.
  const page = (ctx: TenantContext, title: string, second: number, site = 'exemple.fr') =>
    adminDb.insert(sources).values({
      tenantId: ctx.tenantId,
      kind: 'document',
      externalId: crypto.randomUUID(),
      ownerUserId: ctx.userId,
      title,
      acl: [ctx.tenantId],
      metadata: { nature: 'fichier', folder: { id: crypto.randomUUID(), name: site } },
      createdAt: new Date(Date.UTC(2026, 11, 2, 9, 0, second)),
    });

  it("les pages du site, dans l'ordre de lecture, l'accueil en « / » ; ni un autre site ni le dossier d'un autre", async () => {
    expect(await websitePages(ana)).toEqual([]);

    await completeOwnerStep(ana, step);
    await page(ana, 'exemple.fr/a-propos.txt', 2);
    await page(ana, 'exemple.fr/index.txt', 1);
    await page(ana, 'ailleurs.fr/index.txt', 3, 'ailleurs.fr');
    await page(bob, 'exemple.fr/tarifs.txt', 4);

    expect(await websitePages(ana)).toEqual(['/', '/a-propos']);
  });
});
