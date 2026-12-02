import { adminPool } from './db';

// L'interblocage de poser_cle_version (0108) : une écriture de version tient déjà son fil (lockTarget) quand elle
// verrouille ses entrées ; un tamponnage tient une entrée et attend le fil. Ici, un client du propriétaire tient
// `entree`, attend que `ecrire` bute sur elle, puis demande `fil`. L'écriture attendait la première : c'est elle que
// Postgres annule (40P01), au bout de deadlock_timeout. Le client valide ensuite ; rend ce que rend `ecrire`.
export async function interbloquer<T>(
  entree: string,
  fil: string,
  ecrire: () => Promise<T>,
): Promise<T> {
  const client = await adminPool.connect();
  try {
    await client.query('begin');
    await client.query('select 1 from sources where id = $1 for no key update', [entree]);
    const { rows } = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
    const ecrit = ecrire();
    ecrit.catch(() => {}); // rejetée pendant l'attente : lue plus bas, pas « non gérée »
    const fin = Date.now() + 5_000;
    while (
      !(
        await client.query('select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))', [
          rows[0]?.pid,
        ])
      ).rowCount
    ) {
      if (Date.now() > fin) throw new Error('l’écriture n’a jamais attendu l’entrée');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await client.query('select 1 from sources where id = $1 for update', [fil]);
    await client.query('commit');
    return await ecrit;
  } finally {
    await client.query('rollback').catch(() => {});
    client.release();
  }
}
