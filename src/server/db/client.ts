import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { env } from '../env';

// Rangé sur globalThis, en production aussi : Next compile ce module en plusieurs copies (tâches de fond, route
// API, pages), et chacune ouvrirait sinon son propre pool. En développement, le rechargement à chaud non plus.
const globalForPool = globalThis as { leonPool?: Pool };

// 20 ici, 2 pour pg-boss et 1 pour son écoute (pipeline/queue.ts) : 23 par instance, sur les ~200 connexions de RDS
// (db.t4g.small). Une recherche en tient une jusqu'à 2 s : à 4, quatre recherches faisaient attendre tout le monde.
// Sans limite, une page attend une connexion pour toujours ; une requête de plus de deux minutes est perdue.
globalForPool.leonPool ??= new Pool({
  connectionString: env.DATABASE_URL,
  max: 20,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 120_000,
});
export const pool = globalForPool.leonPool;

export const db = drizzle({ client: pool });

// Le propriétaire des tables, un superutilisateur et un rôle BYPASSRLS passent outre la RLS sans aucune erreur :
// une DATABASE_URL qui pointe vers leon_owner (ou postgres sur Supabase) montrerait les données de chaque équipe
// à toutes les autres. Lancée au démarrage (instrumentation-node.ts), avant le moindre worker.
export async function assertRlsRole(client: Pick<Pool, 'query'> = pool): Promise<void> {
  // pg_has_role(…, 'USAGE') : propriétaire, membre du propriétaire (ses droits sont hérités) ou superutilisateur.
  const { rows } = await client.query<{ who: string; bypass: boolean; owner: boolean }>(
    `select current_user as who, rolsuper or rolbypassrls as bypass,
       exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity
               and pg_has_role(relowner, 'USAGE')) as owner
     from pg_roles where rolname = current_user`,
  );
  const [role] = rows;
  if (role && !role.bypass && !role.owner) return;
  throw new Error(
    `DATABASE_URL se connecte en « ${role?.who} », qui ${role?.bypass ? 'passe outre la RLS (superutilisateur ou BYPASSRLS)' : 'possède les tables'} : la sécurité par ligne ne s'appliquerait pas. DATABASE_URL doit utiliser le rôle applicatif leon_app ; le propriétaire des tables ne sert qu'aux migrations.`,
  );
}
