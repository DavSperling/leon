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
