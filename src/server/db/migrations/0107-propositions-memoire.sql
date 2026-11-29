-- 0107-propositions-memoire.sql : les propositions du rêve (D39, C15 du plan de la mémoire à disposition, T59). Chaque
-- nuit, des règles sans modèle relisent la mémoire d'une personne et lui proposent d'ajouter une leçon, d'en retirer
-- une ou de clore un fil ; rien ne change sans son accord. Privées à la personne (acl = [user_id], contrôlé par la
-- base), sans politique equipe_lit : ni son manager, ni un administrateur, ni un collègue ne les lisent. Jamais
-- purgées : seule la suppression du compte les efface.
create table propositions_memoire (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references organization(id) on delete cascade,
  user_id uuid not null references "user"(id) on delete cascade,
  -- Le dépôt des sessions comptées ; nul : aucun (une leçon proposée porte toujours le sien).
  projet text check (char_length(projet) between 1 and 200),
  regle text not null check (regle = any (array['echec_repete', 'fil_dormant', 'lecon_sans_preuve',
    'notes_recurrentes', 'echec_disparu', 'reprise_repetee'])),
  -- L'empreinte de ce qui est proposé (D39) : une clé décidée n'est jamais reproposée dans le même dépôt.
  cle text not null check (char_length(cle) between 1 and 500),
  action text not null check (action = any (array['ajouter', 'retirer', 'clore'])),
  -- La leçon à retirer, ou celle qu'un « ajouter » accepté a créée ; le fil à clore.
  lecon_id uuid,
  fil_id uuid,
  -- La dernière version de la cible lue à la rédaction : l'acceptation la compare.
  version_cible integer,
  -- Vide pour notes_recurrentes ; masqué et coupé par le code avant l'écriture.
  texte text not null check (char_length(texte) <= 300),
  -- Des ids de sources, sans clé : ils se vérifient à la lecture (D35).
  preuves uuid[] not null check (cardinality(preuves) between 1 and 10),
  tours uuid[] not null default '{}' check (cardinality(tours) <= 10),
  -- « n sessions sur m » ; nuls pour fil_dormant et lecon_sans_preuve.
  sessions_touchees integer check (sessions_touchees >= 0),
  sessions_periode integer check (sessions_periode >= 0),
  cree_le timestamptz not null default now(),
  -- Nulle : ouverte.
  decision text check (decision = any (array['acceptee', 'rejetee', 'depassee'])),
  decide_le timestamptz,
  -- Privée à la personne, quoi qu'écrive le code : l'accès ne peut être que [user_id].
  acl uuid[] not null check (acl = array[user_id]),
  -- Chaque action a sa cible. Un « ajouter » n'a de leçon qu'une fois accepté.
  constraint propositions_memoire_cible_check check (
    (action = 'ajouter' and fil_id is null and (lecon_id is null or decision is not distinct from 'acceptee'))
    or (action = 'retirer' and lecon_id is not null and fil_id is null)
    or (action = 'clore' and fil_id is not null and lecon_id is null)),
  -- La proposition ne survit pas à sa cible : supprimer_fil et la suppression des leçons n'ont rien à en savoir.
  foreign key (tenant_id, lecon_id) references lecons (tenant_id, id) on delete cascade,
  foreign key (tenant_id, fil_id) references sources (tenant_id, id) on delete cascade
);
-- Une ouverte, une acceptée ou une rejetée bloque la même clé dans le même dépôt ; une dépassée peut revenir.
create unique index propositions_memoire_cle_idx on propositions_memoire
  (tenant_id, user_id, coalesce(projet, ''), regle, cle) where decision is distinct from 'depassee';
-- Les deux clés étrangères, comme read_log_lecon_idx (0066) : sans index, chaque source ou leçon supprimée ferait
-- relire à la cascade toutes les propositions de l'organisation.
create index propositions_memoire_lecon_idx on propositions_memoire (tenant_id, lecon_id) where lecon_id is not null;
create index propositions_memoire_fil_idx on propositions_memoire (tenant_id, fil_id) where fil_id is not null;

alter table propositions_memoire enable row level security;
create policy tenant_acl on propositions_memoire to leon_app
  using (tenant_id = app_tenant() and acl && app_principals())
  with check (tenant_id = app_tenant() and acl && app_principals());

-- La suppression ne sert qu'à deleteAccount ; seule la décision change une proposition écrite.
grant select, insert, delete on propositions_memoire to leon_app;
grant update (decision, decide_le, lecon_id) on propositions_memoire to leon_app;

-- L'interrupteur du rêve, comme "noterRefuseLe" (0068) : daté, le rêve est coupé pour ce membre dans cet espace ;
-- nul par défaut, il est allumé (members.ts).
alter table "member" add column "reveCoupeLe" timestamptz;

-- Qui rêver cette nuit, toutes organisations : des identifiants, jamais de texte (comme apropos_a_proposer, 0045).
-- deleteAccount garde la ligne member (0040), d'où le test du compte ; un membre parti n'a plus de ligne.
create function reves_a_faire()
returns table (tenant_id uuid, user_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select m."organizationId", m."userId"
  from member m
  join "user" u on u.id = m."userId"
  where u.deleted_at is null and m."reveCoupeLe" is null
  order by m."organizationId", m."userId"
$$;
revoke all on function reves_a_faire() from public;
grant execute on function reves_a_faire() to leon_app;
