import type { TenantContext } from '@/server/auth/tenant-context';
import { adminPool } from './db';

// Un verrou qu'un client du propriétaire prend : la requête et ses valeurs.
export type Verrou = readonly [texte: string, valeurs: readonly unknown[]];

// Une ligne, verrouillée dans ce mode.
export const ligne = (
  table: 'sources' | 'api_tokens' | 'cles_partage' | '"user"' | 'member' | 'organization',
  id: string,
  mode: 'for update' | 'for no key update' = 'for update',
): Verrou => [`select 1 from ${table} where id = $1 ${mode}`, [id]];
// Le verrou consultatif du partage d'un auteur (0109), exclusif comme dans creer_cle_partage.
export const verrouPartage = (ctx: TenantContext): Verrou => [
  'select pg_advisory_xact_lock(cle_verrou_partage($1, $2))',
  [ctx.tenantId, ctx.userId],
];
// Le verrou du rangement d'un auteur (lockAuthor, threads.ts).
export const verrouFils = (ctx: TenantContext): Verrou => [
  'select pg_advisory_xact_lock(hashtextextended($1, 0))',
  [`leon:fils:${ctx.tenantId}:${ctx.userId}`],
];

// Le premier processus que `pid` fait attendre, dès qu'il paraît ; null si `arret()` devient vrai avant ; une erreur
// au bout de 5 s.
export async function bloquePar(pid: number, arret = () => false): Promise<number | null> {
  const fin = Date.now() + 5_000;
  for (;;) {
    const { rows } = await adminPool.query<{ pid: number }>(
      'select pid from pg_stat_activity where $1 = any(pg_blocking_pids(pid)) limit 1',
      [pid],
    );
    if (rows[0]) return rows[0].pid;
    if (arret()) return null;
    if (Date.now() > fin) throw new Error(`personne n’attend le processus ${pid}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// Un interblocage provoqué : un client du propriétaire prend `premier`, attend que `ecrire` bute dessus, puis demande
// `second`, que `ecrire` tient déjà. `ecrire` cherche l'interblocage la première (1 s, contre 1 min pour le client) :
// c'est elle que Postgres annule (40P01). Le client valide ensuite ; rend ce que rend `ecrire`. Exemple :
// poser_cle_version (0109) verrouille les entrées d'une version après son fil, et un tamponnage tient une entrée en
// attendant le fil.
export async function interbloquer<T>(
  premier: Verrou,
  second: Verrou,
  ecrire: () => Promise<T>,
): Promise<T> {
  const client = await adminPool.connect();
  try {
    await client.query('begin');
    // Le client ne cherche l'interblocage qu'au bout d'une minute ; `ecrire` garde le délai de la base (1 s) : c'est
    // toujours elle qui le trouve et qui est annulée, quel que soit l'ordonnancement. leon_owner a ce droit
    // (docker/postgres/init.sql).
    await client.query(`set local deadlock_timeout = '1min'`);
    await client.query(premier[0], [...premier[1]]);
    const { rows } = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
    const ecrit = ecrire();
    ecrit.catch(() => {}); // rejetée pendant l'attente : lue plus bas, pas « non gérée »
    await bloquePar(rows[0]?.pid ?? 0);
    await client.query(second[0], [...second[1]]);
    await client.query('commit');
    return await ecrit;
  } finally {
    await client.query('rollback').catch(() => {});
    client.release();
  }
}
