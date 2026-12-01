import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { dreamOffAt, setDreamOff } from '@/server/auth/members';
import { setManager } from '@/server/auth/organisation';
import type { TenantContext } from '@/server/auth/tenant-context';
import { db } from '@/server/db/client';
import { members, users } from '@/server/db/schema/auth';
import { withTenant } from '@/server/db/with-tenant';
import { adminDb, adminPool } from '@/test/db';
import { createTestTenant, seedThread } from '@/test/fixtures';

// Migration 0107 : les propositions du rêve (C15 du plan de la mémoire à disposition, T59), privées à leur personne
// quoi qu'écrive le code, l'interrupteur du rêve dans `member` et reves_a_faire().

const PROJET = 'github.com/acme/leon';

type Proposal = {
  projet?: string | null;
  regle?: string;
  cle?: string;
  action?: string;
  leconId?: string | null;
  filId?: string | null;
  texte?: string;
  preuves?: string[];
  decision?: string | null;
  acl?: string[];
};

// Une proposition posée par le propriétaire (hors RLS), comme l'écrira le travail de nuit. Rend son id.
const insertProposal = async (ctx: TenantContext, values: Proposal = {}) =>
  (
    await adminPool.query<{ id: string }>(
      `insert into propositions_memoire
         (tenant_id, user_id, projet, regle, cle, action, lecon_id, fil_id, texte, preuves, decision, acl)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid[], $11, $12::uuid[])
       returning id`,
      [
        ctx.tenantId,
        ctx.userId,
        values.projet === undefined ? PROJET : values.projet,
        values.regle ?? 'echec_repete',
        values.cle ?? 'commande:pnpm test',
        values.action ?? 'ajouter',
        values.leconId ?? null,
        values.filId ?? null,
        values.texte ?? 'Lancer les tests en base hors du bac à sable.',
        values.preuves ?? [randomUUID()],
        values.decision ?? null,
        values.acl ?? [ctx.userId],
      ],
    )
  ).rows[0]?.id as string;

const insertLesson = async (ctx: TenantContext) =>
  (
    await adminPool.query<{ id: string }>(
      `insert into lecons (tenant_id, owner_user_id, origine, acl)
       values ($1, $2, 'regle', array[$2::uuid]) returning id`,
      [ctx.tenantId, ctx.userId],
    )
  ).rows[0]?.id as string;

const memberOf = async (ctx: TenantContext) =>
  (
    await adminDb
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.userId, ctx.userId), eq(members.organizationId, ctx.tenantId)))
  )[0]?.id ?? '';

const CHECK_VIOLATION = { code: '23514' };
const UNIQUE_VIOLATION = { code: '23505' };
const FOREIGN_KEY_VIOLATION = { code: '23503' };

describe('propositions_memoire : privée à sa personne', () => {
  it('ni un manager, même avec l’équipe, ni un administrateur, ni un collègue ne la voient', async () => {
    const { members: people } = await createTestTenant(['Alice', 'Bob', 'Carla', 'Dan']);
    const [alice, bob, carla, dan] = people as [
      TenantContext,
      TenantContext,
      TenantContext,
      TenantContext,
    ];
    await adminDb
      .update(members)
      .set({ role: 'owner' })
      .where(and(eq(members.userId, carla.userId), eq(members.organizationId, carla.tenantId)));
    expect(await setManager(carla, await memberOf(alice), await memberOf(bob))).toBe('ok');
    const id = await insertProposal(alice);

    const read = (ctx: TenantContext) =>
      withTenant(ctx, (tx) =>
        tx.execute(sql`select id from propositions_memoire where id = ${id}`),
      );

    expect((await read({ ...bob, equipe: true })).rows).toEqual([]);
    expect((await read(carla)).rows).toEqual([]);
    expect((await read(dan)).rows).toEqual([]);
    expect((await read(alice)).rows).toHaveLength(1);
  });

  it('une ACL élargie est refusée par la base', async () => {
    const { members: people } = await createTestTenant(['Alice', 'Bob']);
    const [alice, bob] = people as [TenantContext, TenantContext];

    await expect(
      insertProposal(alice, { acl: [alice.userId, alice.tenantId] }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertProposal(alice, { acl: [bob.userId] })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });
});

describe('propositions_memoire : une clé par dépôt', () => {
  it('la même règle et la même clé en double sont refusées, sauf après une « dépassée »', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];
    const first = await insertProposal(alice);

    await expect(insertProposal(alice)).rejects.toMatchObject(UNIQUE_VIOLATION);
    await adminPool.query(`update propositions_memoire set decision = 'rejetee' where id = $1`, [
      first,
    ]);
    await expect(insertProposal(alice)).rejects.toMatchObject(UNIQUE_VIOLATION);
    await adminPool.query(`update propositions_memoire set decision = 'depassee' where id = $1`, [
      first,
    ]);
    await expect(insertProposal(alice)).resolves.toBeDefined();
    // La même clé sous une autre règle n'est pas la même proposition.
    await expect(insertProposal(alice, { regle: 'reprise_repetee' })).resolves.toBeDefined();
  });

  it('la même clé dans un autre dépôt, ou sans dépôt, fait une autre proposition', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];
    await insertProposal(alice);

    await expect(insertProposal(alice, { projet: 'github.com/acme/autre' })).resolves.toBeDefined();
    await expect(insertProposal(alice, { projet: null })).resolves.toBeDefined();
    await expect(insertProposal(alice, { projet: null })).rejects.toMatchObject(UNIQUE_VIOLATION);
  });
});

describe('propositions_memoire : la forme', () => {
  it('l’action va avec sa cible', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];
    const fil = await seedThread(alice);
    const lecon = await insertLesson(alice);

    for (const refused of [
      { action: 'ajouter', filId: fil },
      { action: 'ajouter', leconId: lecon },
      { action: 'retirer' },
      { action: 'retirer', leconId: lecon, filId: fil },
      { action: 'clore' },
      { action: 'clore', filId: fil, leconId: lecon },
    ]) {
      await expect(
        insertProposal(alice, { ...refused, cle: randomUUID() }),
        JSON.stringify(refused),
      ).rejects.toMatchObject(CHECK_VIOLATION);
    }
    await expect(
      insertProposal(alice, { action: 'ajouter', leconId: lecon, decision: 'acceptee' }),
    ).resolves.toBeDefined();
    await expect(
      insertProposal(alice, { action: 'retirer', leconId: lecon, cle: `${lecon}:1` }),
    ).resolves.toBeDefined();
    await expect(
      insertProposal(alice, { action: 'clore', filId: fil, cle: `${fil}:2026-11-01` }),
    ).resolves.toBeDefined();
  });

  it('les règles, les actions et les décisions sont des listes fermées', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];

    await expect(insertProposal(alice, { regle: 'reve_modele' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertProposal(alice, { action: 'modifier' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertProposal(alice, { decision: 'ouverte' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });

  it('un texte de 301 caractères, 11 preuves ou aucune sont refusés ; un texte vide passe', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];

    await expect(insertProposal(alice, { texte: 'a'.repeat(301) })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(
      insertProposal(alice, { preuves: Array.from({ length: 11 }, () => randomUUID()) }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertProposal(alice, { preuves: [] })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      insertProposal(alice, { regle: 'notes_recurrentes', texte: '' }),
    ).resolves.toBeDefined();
    await expect(
      insertProposal(alice, { texte: 'a'.repeat(300), cle: randomUUID() }),
    ).resolves.toBeDefined();
  });
});

describe('propositions_memoire : ses cibles', () => {
  it("ne vise ni le fil ni la leçon d'une autre organisation", async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];
    const [carla] = (await createTestTenant(['Carla'])).members as [TenantContext];

    await expect(
      insertProposal(alice, { action: 'clore', filId: await seedThread(carla) }),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    await expect(
      insertProposal(alice, { action: 'retirer', leconId: await insertLesson(carla) }),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
  });

  it('part avec son fil (supprimer_fil) ou sa leçon', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];
    const fil = await seedThread(alice);
    const lecon = await insertLesson(alice);
    const clore = await insertProposal(alice, { action: 'clore', filId: fil, cle: `${fil}:1` });
    const retirer = await insertProposal(alice, {
      action: 'retirer',
      leconId: lecon,
      cle: `${lecon}:1`,
    });

    await withTenant(alice, async (tx) => {
      await tx.execute(sql`select supprimer_fil(${fil})`);
      await tx.execute(sql`delete from lecons where id = ${lecon}`);
    });

    const { rows } = await adminPool.query(
      'select id from propositions_memoire where id = any($1)',
      [[clore, retirer]],
    );
    expect(rows).toEqual([]);
  });
});

describe('propositions_memoire : les droits de leon_app', () => {
  it('ne met à jour que la décision, sa date et la leçon créée', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];
    const id = await insertProposal(alice);
    const lecon = await insertLesson(alice);

    await expect(
      withTenant(alice, (tx) =>
        tx.execute(
          sql`update propositions_memoire set decision = 'acceptee', decide_le = now(), lecon_id = ${lecon}
              where id = ${id}`,
        ),
      ),
    ).resolves.toBeDefined();
    for (const set of [
      sql`texte = 'Autre chose.'`,
      sql`preuves = array[${randomUUID()}::uuid]`,
      sql`cle = 'commande:pnpm lint'`,
      sql`projet = 'github.com/acme/autre'`,
    ]) {
      await expect(
        withTenant(alice, (tx) =>
          tx.execute(sql`update propositions_memoire set ${set} where id = ${id}`),
        ),
      ).rejects.toMatchObject({ cause: { code: '42501' } });
    }
  });
});

describe('reves_a_faire', () => {
  const dreamers = async (tenantId: string) =>
    (
      await db.execute<{ tenant_id: string; user_id: string }>(
        sql`select tenant_id, user_id from reves_a_faire() where tenant_id = ${tenantId}`,
      )
    ).rows.map((row) => row.user_id);

  it('saute un compte supprimé, un membre parti et un rêve coupé, et rend la personne rallumée', async () => {
    const { tenantId, members: people } = await createTestTenant(['Alice', 'Bob', 'Carla', 'Dan']);
    const [alice, bob, carla, dan] = people as [
      TenantContext,
      TenantContext,
      TenantContext,
      TenantContext,
    ];
    // deleteAccount garde la ligne member (0040) ; removeMember la retire.
    await adminDb.update(users).set({ deletedAt: new Date() }).where(eq(users.id, bob.userId));
    await adminDb.delete(members).where(eq(members.id, await memberOf(carla)));
    expect(await setDreamOff(dan, true)).toBe(true);

    expect(await dreamOffAt(dan)).toEqual(expect.any(Date));
    expect(await dreamOffAt(alice)).toBeNull();
    expect(await dreamers(tenantId)).toEqual([alice.userId]);

    expect(await setDreamOff(dan, false)).toBe(true);
    expect(await dreamOffAt(dan)).toBeNull();
    expect((await dreamers(tenantId)).toSorted()).toEqual([alice.userId, dan.userId].toSorted());
  });

  it('un membre parti ne coupe ni ne lit rien', async () => {
    const [alice] = (await createTestTenant(['Alice'])).members as [TenantContext];
    await adminDb.delete(members).where(eq(members.id, await memberOf(alice)));

    expect(await setDreamOff(alice, true)).toBe(false);
    expect(await dreamOffAt(alice)).toBeNull();
  });

  it('ne s’exécute pas pour public, seulement pour leon_app, avec les droits du propriétaire', async () => {
    const { rows } = await adminPool.query(
      `select (select count(*)::int
               from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_grants,
              has_function_privilege('leon_app', p.oid, 'EXECUTE') as app,
              p.prosecdef, p.proconfig
         from pg_proc p where p.oid = 'reves_a_faire()'::regprocedure`,
    );

    expect(rows).toEqual([
      { public_grants: 0, app: true, prosecdef: true, proconfig: ['search_path=public, pg_temp'] },
    ]);
  });
});

describe('les index de propositions_memoire', () => {
  // Sans eux, chaque source ou leçon supprimée ferait relire à la cascade les propositions de l'organisation.
  it('un index par clé étrangère, comme read_log_lecon_idx (0066)', async () => {
    const { rows } = await adminPool.query(
      `select indexname from pg_indexes
        where schemaname = 'public' and tablename = 'propositions_memoire' order by indexname`,
    );

    expect(rows.map((row) => row.indexname)).toEqual([
      'propositions_memoire_cle_idx',
      'propositions_memoire_fil_idx',
      'propositions_memoire_lecon_idx',
      'propositions_memoire_pkey',
    ]);
  });
});

describe('member."reveCoupeLe"', () => {
  it('un timestamptz qui accepte null, sans défaut : le rêve est allumé', async () => {
    const { rows } = await adminPool.query(
      `select data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema = 'public' and table_name = 'member' and column_name = 'reveCoupeLe'`,
    );

    expect(rows).toEqual([
      { data_type: 'timestamp with time zone', is_nullable: 'YES', column_default: null },
    ]);
  });
});
