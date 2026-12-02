import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { TenantContext } from '@/server/auth/tenant-context';
import { db } from './client';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Des UUID seulement : le littéral de tableau passé à app.principals ne peut rien contenir d'autre.
const TenantContextSchema = z.object({
  tenantId: z.uuid(),
  userId: z.uuid(),
  principals: z.array(z.uuid()).min(1),
  equipe: z.boolean().optional(),
  partages: z.boolean().optional(),
});

// Ouvre une transaction, pose app.tenant, app.user (app_user(), 0055) et app.principals (set_config(…, true) =
// SET LOCAL), exécute fn. Le contexte disparaît avec la transaction : la connexion rendue au pool n'en garde rien.
export async function withTenant<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const valid = TenantContextSchema.parse(ctx);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant', ${valid.tenantId}, true),
                                set_config('app.user', ${valid.userId}, true),
                                set_config('app.principals', ${`{${valid.principals.join(',')}}`}, true)`);
    // En plus, en lecture : le privé des gens sous la personne (0057). Une seconde requête : equipe_visible lit
    // app.tenant et app.user, posés juste avant.
    if (valid.equipe)
      await tx.execute(sql`select set_config('app.vus', equipe_visible()::text, true)`);
    // En plus, pour une lecture faite pour une personne : les clés qu'on lui a ouvertes (0109). Jamais pour un travail
    // de fond : rien d'ouvert ne se range alors chez elle. Lue après app.tenant et app.principals.
    if (valid.partages)
      await tx.execute(sql`select set_config('app.partages', partages_ouverts()::text, true)`);
    return fn(tx);
  });
}
