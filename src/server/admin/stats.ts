import { pool } from '@/server/db/client';
import { env } from '@/server/env';
import { logError } from '@/server/log';

type Count = { nom: string; cout: number; appels: number };

// Ce que rend statistiques_admin() (0039, 0041) : des comptes, et les dix derniers inscrits. Durées en secondes, coûts
// en dollars, dates en ISO.
export type AdminStats = {
  utilisateurs: { total: number; nouveaux7: number; nouveaux30: number; deuxFacteurs: number };
  actifs: { jour: number; semaine: number; mois: number };
  organisations: { total: number; nouvelles30: number; membresMoyen: number; actives30: number };
  connexions: {
    total: number;
    semaine: number;
    mois: number;
    tempsMoyen: number;
    tempsMedian: number;
    tempsTotal30: number;
  };
  questions: {
    total: number;
    semaine: number;
    mois: number;
    discussions: number;
    recherches30: number;
  };
  couts: {
    total: number;
    mois: number;
    semaine: number;
    appels30: number;
    nonChiffres30: number;
    tokensEntree30: number;
    tokensSortie30: number;
    parModele: Count[];
    parEtape: Count[];
  };
  parJour: {
    jour: string;
    inscriptions: number;
    connexions: number;
    questions: number;
    cout: number;
  }[];
  connecteurs: { nom: string; total: number; organisations: number }[];
  listeOrganisations: {
    nom: string;
    creeLe: string;
    membres: number;
    questions: number;
    questions30: number;
    connecteurs: number;
    derniereActivite: string | null;
  }[];
  derniersInscrits: {
    nom: string;
    email: string;
    creeLe: string;
    organisation: string | null;
    derniereActivite: string | null;
  }[];
};

export async function adminStats(): Promise<AdminStats> {
  const { rows } = await pool.query<{ stats: AdminStats }>('select statistiques_admin() as stats');
  return (rows[0] as { stats: AdminStats }).stats;
}

// Les pilotes, du plus ancien au plus récent : les espaces où au moins un compte actif n'est pas de l'équipe Leon
// (LEON_ADMINS). L'espace de démo (slug « nouchka », demo/nouchka.ts) n'en est pas un.
export async function pilots(): Promise<string[]> {
  const { rows } = await pool.query<{ name: string }>(
    `select o.name from organization o
      where o.slug <> 'nouchka' and exists (
        select 1 from member m join "user" u on u.id = m."userId"
         where m."organizationId" = o.id and u.deleted_at is null and lower(u.email) <> all($1::text[]))
      order by o."createdAt"`,
    [env.LEON_ADMINS],
  );
  return rows.map((row) => row.name);
}

// Les admins de Leon : les e-mails de LEON_ADMINS, sans casse.
export function isAdmin(email: string): boolean {
  return env.LEON_ADMINS.includes(email.toLowerCase());
}

// Une écriture par session et par minute au plus : la base ne voit pas chaque requête.
const lastNoted = new Map<string, number>();

export function noteActivity(sessionId: string, userId: string, now = Date.now()): void {
  if (now - (lastNoted.get(sessionId) ?? 0) < 60_000) return;
  // shortcut: vidée d'un bloc à 10 000 sessions, à remplacer par un LRU si Leon en sert autant.
  if (lastNoted.size >= 10_000) lastNoted.clear();
  lastNoted.set(sessionId, now);
  // Sans attendre : la page ne doit ni ralentir ni échouer à cause du journal.
  void pool
    .query('select noter_activite($1, $2)', [sessionId, userId])
    .catch((error) => logError('admin.noter_activite', error));
}
