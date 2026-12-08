-- 0111-briefs-rendez-vous.sql : l'agent « Brief avant rendez-vous » (docs/specs/2026-12-07-brief-rendez-vous.md).
-- Une fenêtre propose de préparer chaque nouveau rendez-vous ; la réponse de la personne se garde ici, une ligne par
-- rendez-vous (sa clé : sa source et son début, lib/brief.ts), avec la discussion que Leon a commencée pour elle sur
-- « Préparer ». Privée à la personne comme sa fiche (0076) : ni son manager, ni un administrateur ne la lisent.
-- Et l'étape « brief » du plafond du jour (0090) : au plus dix préparations par personne et par jour UTC.
set local lock_timeout = '5s';

create table briefs_rendez_vous (
  tenant_id uuid not null references organization(id) on delete cascade,
  user_id uuid not null references "user"(id) on delete cascade,
  cle text not null check (char_length(cle) <= 100),
  decision text not null check (decision in ('prepare', 'pas-besoin')),
  -- La discussion du brief : nulle pour « Pas besoin », ou une fois qu'elle l'a supprimée.
  discussion_id uuid references discussions(id) on delete set null,
  -- Privée à la personne, quoi qu'écrive le code : l'accès ne peut être que [user_id].
  acl uuid[] not null check (acl = array[user_id]),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id, cle)
);

alter table briefs_rendez_vous enable row level security;
create policy tenant_acl on briefs_rendez_vous to leon_app
  using (tenant_id = app_tenant() and acl && app_principals())
  with check (tenant_id = app_tenant() and acl && app_principals());
-- Les clés étrangères se vérifient hors sécurité par ligne (comme 0037) : sans cette règle, qui connaîtrait
-- l'identifiant de la discussion d'un autre pourrait y lier un brief.
create policy own_discussion on briefs_rendez_vous as restrictive for all to leon_app
  using (true)
  with check (discussion_id is null or exists (
    select 1 from discussions d
    where d.id = briefs_rendez_vous.discussion_id and d.tenant_id = briefs_rendez_vous.tenant_id
      and d.user_id = briefs_rendez_vous.user_id));

-- Refaite en place sur « Refaire » (insert … on conflict do update) ; la suppression ne sert qu'à deleteAccount.
grant select, insert, delete on briefs_rendez_vous to leon_app;
grant update (decision, discussion_id, updated_at) on briefs_rendez_vous to leon_app;

alter table appels_par_jour drop constraint appels_par_jour_etape_check;
alter table appels_par_jour add constraint appels_par_jour_etape_check
  check (etape in ('reponse', 'discussion', 'brief'));
