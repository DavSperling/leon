-- 0109-partage-memoire.sql : ouvrir sa mémoire à un coéquipier (docs/specs/2026-12-01-partage-memoire.md). Chaque ligne
-- de l'auteur porte, dans `cle_partage`, la clé de sa famille (et de son dépôt GitHub pour le code) si elle existe ;
-- ouvrir, c'est donner cette clé à un membre ou à un groupe. partage_lit ne vaut que pour select, et seulement quand
-- withTenant pose app.partages (drapeau `partages` : une lecture faite pour une personne, jamais un travail de fond).
-- L'acl ne change pas : les fonctions qui la réécrivent (0048, 0055, 0056, 0059, 0097) ignorent la clé. La clé se pose
-- en base, jamais par l'app :
-- - une source la calcule à l'insertion, et quand son outil, son auteur ou son projet change (cle_attendue), sous le
--   verrou consultatif du partage de son auteur, partagé ici, exclusif dans creer_cle_partage seulement ; pas pendant
--   le tamponnage, qui pose app.tamponnage : sa clé est déjà validée ;
-- - un tour la recopie de sa source en la verrouillant en écriture (deux captures d'une session passent l'une après
--   l'autre) ; un passage, sous son verrou partagé, comme l'accès (lockSources) ;
-- - un vecteur n'en porte pas : sa règle lit celle de son passage. Poser la clé sur les 40 000 vecteurs d'Amos prenait
--   21 s (mesure de 0109-partage-memoire.mesure.db.test.ts), au-delà des 10 s admises pour une ouverture ;
-- - une version prend celle de son fil ou de sa note si chacune de ses entrées est lisible de l'équipe ou porte la même
--   clé (cle_de_version), recalculée quand la clé ou l'accès d'une de ses entrées change.
-- Ouvrir se fait en trois transactions (ouvrirPartage, src/server/memory/partages.ts) : creer_cle_partage, puis
-- tamponner_cle par lots de sources verrouillées dans l'ordre des id, sans verrou consultatif (app.tamponnage le fait
-- sauter à cle_attendue), puis donner_partage.
-- Teams et Teams Chat n'ont pas de famille : un lieu Teams garde les droits de ses membres (0097), il ne s'ouvre pas.
--
-- Le migrateur applique ce fichier en une transaction : les verrous exclusifs des alter, des règles et des déclencheurs
-- tiennent jusqu'au commit. `lock_timeout`, comme en 0075 : sans le verrou en 5 s (une longue transaction de l'ancien
-- service), la migration échoue et se relance, plutôt que de bloquer derrière elle toutes les lectures.
set local lock_timeout = '5s';

create table cles_partage (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references organization(id) on delete cascade,
  owner_user_id uuid not null references "user"(id) on delete cascade,
  famille text not null check (famille in ('code', 'conversations', 'documents', 'dev', 'reunions', 'projet', 'crm',
                                           'support', 'mails')),
  -- Le dépôt d'une clé `code`, seulement. Sa forme exacte est vérifiée par l'application (ProjectSchema, repoOf), comme
  -- dans cle_attendue : ici, seulement un dépôt GitHub.
  projet text check (projet like 'github.com/%'),
  cree_le timestamptz not null default now(),
  check ((famille = 'code') = (projet is not null)),
  constraint cles_partage_une_par_famille unique nulls not distinct (tenant_id, owner_user_id, famille, projet),
  unique (tenant_id, id)
);
alter table cles_partage enable row level security;
-- Ses clés, à l'auteur seul ; seule creer_cle_partage les crée, aucune ne se supprime (sans partage, une clé ne donne
-- rien).
create policy auteur_lit on cles_partage for select to leon_app
  using (tenant_id = app_tenant() and owner_user_id = app_user());
grant select on cles_partage to leon_app;

create table partages (
  tenant_id uuid not null,
  cle_id uuid not null,
  -- Un membre actif de l'organisation, autre que l'auteur, ou un de ses groupes : vérifié par donner_partage, seule à
  -- écrire ici.
  destinataire uuid not null,
  ouvert_par uuid not null references "user"(id) on delete cascade,
  cree_le timestamptz not null default now(),
  primary key (cle_id, destinataire),
  foreign key (tenant_id, cle_id) references cles_partage (tenant_id, id) on delete cascade
);
create index partages_destinataire_idx on partages (tenant_id, destinataire);
alter table partages enable row level security;
-- L'auteur lit et referme ; le destinataire, lui ou un de ses groupes, lit ce qu'on lui a ouvert.
create policy lire on partages for select to leon_app
  using (tenant_id = app_tenant() and (ouvert_par = app_user() or destinataire = any(app_principals())));
create policy refermer on partages for delete to leon_app
  using (tenant_id = app_tenant() and ouvert_par = app_user());
grant select, delete on partages to leon_app;

-- Le verrou consultatif du partage d'un auteur : partagé quand une de ses sources s'écrit (cle_attendue), exclusif
-- quand une de ses clés se crée (creer_cle_partage). Jamais celui du rangement (leon:fils:…).
create function cle_verrou_partage(p_tenant uuid, p_owner uuid) returns bigint
language sql stable set search_path = public, pg_temp
  as $$ select hashtextextended('leon:partage:' || p_tenant || ':' || p_owner, 0) $$;
revoke all on function cle_verrou_partage(uuid, uuid) from public;

-- La clé d'une famille de l'auteur (et d'un dépôt pour le code, nul sinon), si elle existe.
create function cle_de(p_tenant uuid, p_owner uuid, p_famille text, p_projet text) returns uuid
language sql stable set search_path = public, pg_temp as $$
  select c.id from cles_partage c
   where c.tenant_id = p_tenant and c.owner_user_id = p_owner and c.famille = p_famille
     and c.projet is not distinct from p_projet
$$;
revoke all on function cle_de(uuid, uuid, text, text) from public;

-- Un groupe supprimé (supprimer_groupe, 0055 et 0056) emporte ce qu'on lui avait ouvert.
create function retirer_partages_du_groupe() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from partages where tenant_id = old.tenant_id and destinataire = old.id;
  return old;
end
$$;
create trigger partages_du_groupe after delete on groupes
  for each row execute function retirer_partages_du_groupe();

-- Un membre retiré (removeMember, départ, cascade de la suppression de l'organisation) emporte ses partages, faits et
-- reçus : réinvité, il ne retrouve rien sans un nouveau geste de l'auteur.
create function retirer_partages_du_membre() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from partages where tenant_id = old."organizationId"
     and (destinataire = old."userId" or ouvert_par = old."userId");
  return old;
end
$$;
create trigger partages_du_membre after delete on member
  for each row execute function retirer_partages_du_membre();

-- Celui qui supprime son compte (deleteAccount) perd ce qu'on lui avait ouvert ; sinon, seul l'auteur referme.
create function retirer_partages_recus() returns void
language sql volatile security definer set search_path = public, pg_temp as $$
  delete from partages where tenant_id = app_tenant() and destinataire = app_user()
$$;
revoke all on function retirer_partages_recus() from public;
grant execute on function retirer_partages_recus() to leon_app;

-- Les colonnes, sans relire l'existant (toutes nulles) : not valid ; et un index partiel par table, pour le tamponnage
-- et la cascade.
alter table sources add column cle_partage uuid;
alter table sources add constraint sources_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index sources_cle_partage_idx on sources (tenant_id, cle_partage) where cle_partage is not null;
alter table turns add column cle_partage uuid;
alter table turns add constraint turns_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index turns_cle_partage_idx on turns (tenant_id, cle_partage) where cle_partage is not null;
alter table passages add column cle_partage uuid;
alter table passages add constraint passages_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index passages_cle_partage_idx on passages (tenant_id, cle_partage) where cle_partage is not null;
alter table versions_memoire add column cle_partage uuid;
alter table versions_memoire add constraint versions_memoire_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index versions_memoire_cle_partage_idx on versions_memoire (tenant_id, cle_partage)
  where cle_partage is not null;
-- Les versions qui citent une source, recalculées quand sa clé ou son accès change (suivre_cle_source).
create index versions_memoire_entrees_idx on versions_memoire using gin (entrees);

-- Une lecture faite par un partage : notée au lecteur et à l'auteur ([lecteur, auteur], poser_acces_lecture), jamais
-- dans les états des fils du lecteur (sources_lues_pendant), et gardée telle quelle par les fonctions qui recopient
-- l'accès d'une source sur son journal (0048, 0055).
alter table read_log add column par_partage boolean not null default false;
create function garder_acl_lecture() returns trigger language plpgsql as $$
begin
  new.acl := old.acl;
  return new;
end
$$;
create trigger lecture_par_partage before update of acl on read_log for each row
  when (old.par_partage) execute function garder_acl_lecture();
-- Une lecture se note au nom du lecteur, jamais d'un autre.
create policy lecteur_insere on read_log as restrictive for insert to leon_app
  with check (user_id = app_user());
-- L'accès et le drapeau d'une lecture de source se posent ici, jamais par l'app : la source lue sous la RLS du lecteur
-- (sans security definer) et ses partages de la même transaction. Par un partage (la clé, pas l'accès) : [lecteur,
-- auteur], marquée ; sinon l'accès de la source. Une source qu'il ne voit pas ne se note pas : ni fausse lecture dans
-- l'onglet de l'auteur, ni lecture d'une ligne ouverte qui échapperait à l'auteur et entrerait dans les états du
-- lecteur. Le propriétaire (fixtures) écrit tel quel.
create function poser_acces_lecture() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  v_acl uuid[];
  v_cle uuid;
  v_auteur uuid;
begin
  if current_user <> 'leon_app' then
    return new;
  end if;
  select s.acl, s.cle_partage, s.owner_user_id into v_acl, v_cle, v_auteur
    from sources s where s.tenant_id = new.tenant_id and s.id = new.source_id;
  if not found then
    raise exception 'lecture d''une source illisible' using errcode = 'insufficient_privilege';
  end if;
  new.par_partage := lu_par_partage(v_acl, v_cle);
  new.acl := case when new.par_partage then array[new.user_id, v_auteur] else v_acl end;
  return new;
end
$$;
create trigger lecture_acces before insert on read_log for each row
  when (new.source_id is not null) execute function poser_acces_lecture();

-- sources_lues_pendant (0066), à l'identique, sauf les lectures par partage : l'état d'un fil du destinataire ne cite
-- jamais un fil de l'auteur, et reste lisible de son worker et de son manager.
create or replace function sources_lues_pendant(p_sessions uuid[]) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  -- shortcut: Cursor, et Antigravity sans created_at, datent tous les tours d'une capture à l'heure du fichier
  -- (cursor.ts:129, antigravity.ts:168). Le premier tour porte donc la fin du premier tour d'agent, ou celle d'un
  -- rattrapage. Un jour de marge couvre ce tour d'agent ; l'état se cache plus souvent. Si cette marge masque trop,
  -- dater le premier tour à l'heure du témoin de la conversation (temoins.ts, posé au premier message).
  with fenetres as materialized (
    select s.external_id,
           min(t.ts) - case when s.kind in ('cursor', 'antigravity') then interval '1 day'
                            else interval '10 minutes' end as debut,
           max(t.ts) + interval '10 minutes' as fin
      from sources s
      left join turns t on t.tenant_id = s.tenant_id and t.source_id = s.id
     where s.id = any(p_sessions) and s.tenant_id = app_tenant() and s.owner_user_id = app_user()
     group by s.id, s.external_id, s.kind
  )
  -- Deux branches indexables plutôt qu'un OR, qui parcourrait tout le journal du tenant sous le verrou du fil. Une
  -- session sans tour a une fenêtre nulle : aucune lecture par la date.
  select l.source_id from fenetres f
    join read_log l on l.tenant_id = app_tenant() and l.user_id = app_user() and l.at between f.debut and f.fin
   where l.source_id is not null and not l.par_partage
  union
  select l.source_id from fenetres f
    join read_log l on l.tenant_id = app_tenant() and l.user_id = app_user() and l.session = f.external_id
   where l.source_id is not null and not l.par_partage
$$;

-- Personne n'écrit chez l'autre, quoi qu'en dise tenant_acl, sinon les déclencheurs plus bas y recopieraient la clé de
-- l'autre : une source s'écrit au nom de son auteur ; un tour ou un passage dans une source, un vecteur sur un passage,
-- que l'écrivain voit par son accès (jamais par un partage) ; un passage, d'un tour de sa source (unique (turn_id,
-- ord) ferait sinon tomber le passage d'un autre à son indexation) ; une version d'un fil ou d'une note à lui. Une
-- ligne ne change ensuite ni d'auteur, ni de source, ni de tour (garder_cle_partage). relever_source_lieu (0097) écrit
-- en propriétaire.
create policy auteur_insere on sources as restrictive for insert to leon_app
  with check (owner_user_id = app_user());
create policy source_accessible on turns as restrictive for insert to leon_app
  with check (exists (select 1 from sources s
                       where s.tenant_id = turns.tenant_id and s.id = turns.source_id and s.acl && app_principals()));
create policy source_accessible on passages as restrictive for insert to leon_app
  with check (exists (select 1 from sources s
                        join turns t on t.tenant_id = s.tenant_id and t.source_id = s.id
                       where s.tenant_id = passages.tenant_id and s.id = passages.source_id
                         and t.id = passages.turn_id and s.acl && app_principals()));
create policy passage_accessible on passage_vectors as restrictive for insert to leon_app
  with check (exists (select 1 from passages p
                       where p.tenant_id = passage_vectors.tenant_id and p.id = passage_vectors.passage_id
                         and p.acl && app_principals()));
create policy cible_a_soi on versions_memoire as restrictive for insert to leon_app
  with check (source_id is null
              or exists (select 1 from sources s
                          where s.tenant_id = versions_memoire.tenant_id and s.id = versions_memoire.source_id
                            and s.owner_user_id = app_user()));

-- Les clés ouvertes à la personne courante ou à l'un de ses groupes, par un auteur encore membre actif (sous la RLS de
-- partages), que withTenant pose dans app.partages avec le drapeau `partages` ; sans lui, aucune.
create function app_partages() returns uuid[] language sql stable
  as $$ select coalesce(nullif(current_setting('app.partages', true), '')::uuid[], '{}'::uuid[]) $$;
-- Une ligne lue par un partage : par sa clé, pas par son accès. La règle du journal (poser_acces_lecture, recordReads)
-- et de l'« ouvert par » de search et fetch.
create function lu_par_partage(p_acl uuid[], p_cle uuid) returns boolean language sql stable
  as $$ select coalesce(p_cle = any(app_partages()) and not (p_acl && app_principals()), false) $$;
create function partages_ouverts() returns uuid[] language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct p.cle_id), '{}')
    from partages p
    join member m on m."organizationId" = p.tenant_id and m."userId" = p.ouvert_par
    join "user" u on u.id = p.ouvert_par
   where p.tenant_id = app_tenant() and p.destinataire = any(app_principals()) and u.deleted_at is null
$$;

-- La famille d'une source d'après son outil ; familleDe (src/lib/partage.ts) dit la même chose, le test 0109 compare.
-- teams et teamschats n'en ont pas.
create function famille_de(p_kind text) returns text language sql immutable as $$
  select case
    when p_kind in ('claude_code', 'codex', 'cursor', 'antigravity', 'leon_fil', 'mcp_remember') then 'code'
    when p_kind in ('claude_ai', 'chatgpt') then 'conversations'
    when p_kind = 'document' then 'documents'
    when p_kind in ('github', 'notion', 'linear', 'gitlab', 'sentry') then 'dev'
    when p_kind in ('granola', 'fathom', 'fireflies', 'tldv', 'circleback', 'claap', 'leexi', 'gong') then 'reunions'
    when p_kind in ('jira', 'confluence', 'asana', 'clickup', 'trello', 'monday', 'shortcut', 'plane', 'airtable',
                    'basecamp', 'miro', 'productboard', 'drive', 'onedrive') then 'projet'
    when p_kind in ('hubspot', 'attio', 'folk', 'pipedrive', 'close') then 'crm'
    when p_kind in ('intercom', 'zendesk', 'freshdesk', 'helpscout', 'front', 'plain', 'crisp', 'missive')
      then 'support'
    when p_kind in ('outlook', 'gmail', 'slack', 'whatsapp') then 'mails'
  end
$$;

-- Un destinataire possible : un membre actif de l'organisation autre que soi, ou un de ses groupes.
create function destinataire_valide(p_destinataire uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_destinataire <> app_user() and (
    exists (select 1 from member m join "user" u on u.id = m."userId"
             where m."organizationId" = app_tenant() and m."userId" = p_destinataire and u.deleted_at is null)
    or exists (select 1 from groupes g where g.tenant_id = app_tenant() and g.id = p_destinataire))
$$;
revoke all on function destinataire_valide(uuid) from public;

-- La clé que doit porter une source de l'auteur : celle de sa famille (et de son dépôt GitHub pour le code), si elle
-- existe. Sous le verrou partagé du partage de l'auteur : une clé créée en même temps attend la fin de cette écriture,
-- ou est déjà validée et lue ici. Sauf pendant le tamponnage (app.tamponnage), dont la clé est validée : il attendrait
-- sinon, sous ses verrous de ligne, derrière une ouverture en attente du verrou exclusif, elle-même derrière une
-- capture qui peut attendre une de ces lignes.
create function cle_attendue(p_tenant uuid, p_owner uuid, p_kind text, p_projet text) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_famille text := famille_de(p_kind);
  v_projet text := case when v_famille = 'code' then p_projet end;
begin
  if v_famille is null or (v_famille = 'code' and coalesce(v_projet, '') not like 'github.com/%') then
    return null;
  end if;
  if current_setting('app.tamponnage', true) is distinct from 'on' then
    perform pg_advisory_xact_lock_shared(cle_verrou_partage(p_tenant, p_owner));
  end if;
  return cle_de(p_tenant, p_owner, v_famille, v_projet);
end
$$;
revoke all on function cle_attendue(uuid, uuid, text, text) from public;

-- La clé d'une version : celle de son fil ou de sa note, si chacune de ses entrées est lisible de l'équipe ou porte la
-- même clé ; sinon aucune. Un état tiré d'un mail ne sort pas par le fil.
create function cle_de_version(p_source uuid, p_entrees uuid[]) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.cle_partage from sources s
   where s.id = p_source and s.cle_partage is not null
     and not exists (
       select 1 from unnest(p_entrees) e(id)
        where not exists (select 1 from sources x
                           where x.tenant_id = s.tenant_id and x.id = e.id
                             and (x.tenant_id = any(x.acl) or x.cle_partage = s.cle_partage)))
$$;
revoke all on function cle_de_version(uuid, uuid[]) from public;

create function poser_cle_source() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.cle_partage := cle_attendue(new.tenant_id, new.owner_user_id, new.kind, new.metadata->>'project');
  return new;
end
$$;
create trigger cle_partage_insert before insert on sources
  for each row execute function poser_cle_source();
-- Une valeur écrite par l'app est recalculée, comme un changement d'outil ou de dépôt, ou d'auteur (que seul le
-- propriétaire fait, garder_cle_partage).
create trigger cle_partage_update before update on sources for each row
  when (old.kind is distinct from new.kind or old.owner_user_id is distinct from new.owner_user_id
        or old.metadata->>'project' is distinct from new.metadata->>'project'
        or old.cle_partage is distinct from new.cle_partage)
  execute function poser_cle_source();

-- Un tour prend la clé de sa source en la verrouillant en écriture : deux captures d'une même session, qui mettent
-- ensuite la source à jour (updateSource, recordProject), passent l'une après l'autre au lieu de s'interbloquer.
create function poser_cle_tour() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  select s.cle_partage into new.cle_partage from sources s where s.id = new.source_id for no key update;
  return new;
end
$$;
create trigger cle_partage_insert before insert on turns
  for each row execute function poser_cle_tour();

-- Un passage prend celle de sa source sous son verrou partagé, que l'indexation tient déjà (lockSources).
create function poser_cle_passage() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  select s.cle_partage into new.cle_partage from sources s where s.id = new.source_id for share;
  return new;
end
$$;
create trigger cle_partage_insert before insert on passages
  for each row execute function poser_cle_passage();

-- Une version verrouille son fil et ses entrées avant de calculer sa clé : un tamponnage ou un changement d'accès d'une
-- entrée attend la fin de l'écriture, ou est déjà validé. Le fil est déjà verrouillé (for update, lockTarget de
-- writeVersion), les entrées le sont ensuite dans l'ordre des id : un tamponnage qui tient une entrée et attend le fil
-- s'interbloque avec elle, et Postgres annule l'une des deux (40P01). L'écriture de l'état d'un fil reprend alors.
create function poser_cle_version() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from sources where id = new.source_id or id = any(new.entrees) order by id for share;
  new.cle_partage := cle_de_version(new.source_id, new.entrees);
  return new;
end
$$;
create trigger cle_partage_insert before insert on versions_memoire
  for each row execute function poser_cle_version();

-- La clé d'une source a changé (tamponnage, autre dépôt, autre outil, autre auteur) : ses tours et passages la suivent,
-- et avec eux ses vecteurs. Sa clé ou son accès a changé : les versions qui la citent, ou dont elle est la cible, se
-- recalculent.
create function suivre_cle_source() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.cle_partage is distinct from new.cle_partage then
    update turns set cle_partage = new.cle_partage
     where tenant_id = new.tenant_id and source_id = new.id and cle_partage is distinct from new.cle_partage;
    update passages set cle_partage = new.cle_partage
     where tenant_id = new.tenant_id and source_id = new.id and cle_partage is distinct from new.cle_partage;
  end if;
  update versions_memoire v set cle_partage = cle_de_version(v.source_id, v.entrees)
   where v.tenant_id = new.tenant_id and (v.source_id = new.id or v.entrees @> array[new.id])
     and v.cle_partage is distinct from cle_de_version(v.source_id, v.entrees);
  return null;
end
$$;
create trigger cle_partage_suit after update on sources for each row
  when (old.cle_partage is distinct from new.cle_partage or old.acl is distinct from new.acl)
  execute function suivre_cle_source();

-- L'app ne pose jamais la clé d'un tour ou d'un passage : seule suivre_cle_source la recopie, avec les droits du
-- propriétaire. Elle ne fait non plus passer aucune ligne chez un autre : ni une source à un autre auteur
-- (cle_attendue lui donnerait sa clé), ni un tour ou un passage dans une autre source (le tamponnage suivant la lui
-- donnerait), ni un passage sur un autre tour (il prendrait sa place, unique (turn_id, ord)), ni un vecteur sur un
-- autre passage (sa règle lit la clé du passage). Aucun code ne le fait.
create function garder_cle_partage() returns trigger language plpgsql as $$
begin
  if current_user = 'leon_app' then
    raise exception 'la clé de partage, l''auteur et la source d''une ligne se posent en base'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger cle_partage_gardee before update on sources for each row
  when (old.owner_user_id is distinct from new.owner_user_id) execute function garder_cle_partage();
create trigger cle_partage_gardee before update on turns for each row
  when (old.cle_partage is distinct from new.cle_partage or old.source_id is distinct from new.source_id)
  execute function garder_cle_partage();
create trigger cle_partage_gardee before update on passages for each row
  when (old.cle_partage is distinct from new.cle_partage or old.source_id is distinct from new.source_id
        or old.turn_id is distinct from new.turn_id)
  execute function garder_cle_partage();
create trigger cle_partage_gardee before update on passage_vectors for each row
  when (old.passage_id is distinct from new.passage_id) execute function garder_cle_partage();

-- Lire, jamais écrire : comme equipe_lit (0057), ces règles ne valent que pour select et s'ajoutent à tenant_acl.
create policy partage_lit on sources for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));
create policy partage_lit on turns for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));
create policy partage_lit on passages for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));
-- Un vecteur, par la clé de son passage (variante B : voir l'en-tête).
create policy partage_lit on passage_vectors for select to leon_app
  using (tenant_id = app_tenant() and cardinality(app_partages()) > 0
         and exists (select 1 from passages p
                      where p.id = passage_vectors.passage_id and p.cle_partage = any(app_partages())));
create policy partage_lit on versions_memoire for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));

-- Ouvrir, 1/3 : la clé d'une famille de l'auteur (et d'un dépôt pour le code), créée si elle manque, rendue. Le verrou
-- exclusif, deux secondes au plus (55P03 sinon, ouvrirPartage réessaie), n'est pris que pour la créer : une source de
-- l'auteur en cours d'écriture finit avant, ou lira la clé validée.
create function creer_cle_partage(p_famille text, p_projet text, p_destinataire uuid) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_projet text := case when p_famille = 'code' then p_projet end;
  v_cle uuid;
begin
  if not destinataire_valide(p_destinataire) then
    raise exception 'destinataire refusé' using errcode = 'insufficient_privilege';
  end if;
  v_cle := cle_de(app_tenant(), app_user(), p_famille, v_projet);
  if v_cle is not null then
    return v_cle;
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform pg_advisory_xact_lock(cle_verrou_partage(app_tenant(), app_user()));
  insert into cles_partage (tenant_id, owner_user_id, famille, projet)
  values (app_tenant(), app_user(), p_famille, v_projet)
  on conflict on constraint cles_partage_une_par_famille do nothing
  returning id into v_cle;
  return coalesce(v_cle, cle_de(app_tenant(), app_user(), p_famille, v_projet));
end
$$;
revoke all on function creer_cle_partage(text, text, uuid) from public;
grant execute on function creer_cle_partage(text, text, uuid) to leon_app;

-- Ouvrir, 2/3 : pose la clé sur `p_lot` sources de l'auteur de cette famille qui ne l'ont pas encore, verrouillées dans
-- l'ordre des id comme lockSources, sans verrou consultatif (app.tamponnage, le temps de la mise à jour) ; leurs tours,
-- passages et versions suivent (suivre_cle_source). Rend le nombre de sources tamponnées : ouvrirPartage relance
-- jusqu'à 0, à chaque « Ouvrir », même quand la clé existait déjà (un passage interrompu se répare). 0 veut dire qu'il
-- n'en reste aucune, même pendant un autre « Ouvrir » de la même clé : le LIMIT compte les sources verrouillées (Limit
-- au-dessus de LockRows) ; une source attendue puis trouvée tamponnée est sautée, et la suivante prise.
create function tamponner_cle(p_cle uuid, p_lot integer) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_cle cles_partage%rowtype;
  v_ids uuid[];
begin
  select * into v_cle from cles_partage
   where id = p_cle and tenant_id = app_tenant() and owner_user_id = app_user();
  if not found then
    raise exception 'clé refusée' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(array_agg(id order by id), '{}') into v_ids from (
    select s.id from sources s
     where s.tenant_id = v_cle.tenant_id and s.owner_user_id = v_cle.owner_user_id
       and famille_de(s.kind) = v_cle.famille
       and (v_cle.projet is null or s.metadata->>'project' = v_cle.projet)
       and s.cle_partage is distinct from p_cle
     order by s.id
     limit p_lot
       for no key update) lot;
  perform set_config('app.tamponnage', 'on', true);
  update sources set cle_partage = p_cle where id = any(v_ids);
  perform set_config('app.tamponnage', '', true);
  return cardinality(v_ids);
end
$$;
revoke all on function tamponner_cle(uuid, integer) from public;
grant execute on function tamponner_cle(uuid, integer) to leon_app;

-- Ouvrir, 3/3, en dernier : rien n'est lisible avant que tout soit tamponné. Ouvrir deux fois ne double rien. Avant
-- d'être validé, le partage verrouille les adhésions de l'auteur et du destinataire (for key share, comme une clé
-- étrangère : un rôle change sans attendre), dans l'ordre des id de lockMembers, puis le groupe destinataire, puis le
-- compte du destinataire (for share). Un retrait (removeMember, supprimer_groupe) ou une suppression de compte
-- (deleteAccount, lockMembers puis deleted_at) attend ce partage et l'emporte (déclencheurs, retirer_partages_recus),
-- ou est déjà validé et le fait refuser : en read committed, une ligne supprimée pendant l'attente n'est pas rendue, et
-- la validation lit ensuite un nouvel instantané. Les adhésions d'abord et par id, comme deleteAccount et
-- deleteOrganization : ni l'un ni l'autre ne tient le compte ou le groupe sans tenir déjà les adhésions.
create function donner_partage(p_cle uuid, p_destinataire uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform 1 from member where "organizationId" = app_tenant() and "userId" in (app_user(), p_destinataire)
   order by id for key share;
  perform 1 from groupes where tenant_id = app_tenant() and id = p_destinataire for key share;
  perform 1 from "user" where id = p_destinataire for share;
  if not destinataire_valide(p_destinataire)
     or not exists (select 1 from member where "organizationId" = app_tenant() and "userId" = app_user())
     or not exists (
       select 1 from cles_partage where id = p_cle and tenant_id = app_tenant() and owner_user_id = app_user()) then
    raise exception 'partage refusé' using errcode = 'insufficient_privilege';
  end if;
  insert into partages (tenant_id, cle_id, destinataire, ouvert_par)
  values (app_tenant(), p_cle, p_destinataire, app_user())
  on conflict do nothing;
end
$$;
revoke all on function donner_partage(uuid, uuid) from public;
grant execute on function donner_partage(uuid, uuid) to leon_app;

-- Le numéro de la dernière version d'un fil ou d'une note, lisible ou non : la lecture d'un fil ouvert ne rend jamais
-- une version plus ancienne (D33). Seulement pour son auteur, ou pour une cible qu'on lui a ouverte ; seules comptent
-- les versions de l'auteur de la cible.
create function derniere_version(p_source uuid) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select max(v.n) from versions_memoire v
    join sources s on s.tenant_id = v.tenant_id and s.id = v.source_id
   where v.tenant_id = app_tenant() and v.source_id = p_source and v.owner_user_id = s.owner_user_id
     and (s.owner_user_id = app_user() or s.cle_partage = any(app_partages()))
$$;
revoke all on function derniere_version(uuid) from public;
grant execute on function derniere_version(uuid) to leon_app;

-- Les mots d'un fil qui viennent d'une source lisible de l'équipe ou de la famille code (la règle d'attach,
-- thread-links.ts) : ceux d'un mail ou d'une conversation privée ne passent plus. Appliquée ici aux fils existants.
create function mots_cles_ouvrables(p_tenant uuid, p_mots jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(m.e order by m.o), '[]'::jsonb)
    from jsonb_array_elements(p_mots) with ordinality m(e, o)
   where exists (
     select 1 from sources s
      where s.tenant_id = p_tenant
        and s.id = case when m.e->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                        then (m.e->>'id')::uuid end
        and (s.tenant_id = any(s.acl) or famille_de(s.kind) = 'code'))
$$;
update sources set metadata = jsonb_set(metadata, '{mots_cles}', mots_cles_ouvrables(tenant_id, metadata->'mots_cles'))
 where kind = 'leon_fil' and jsonb_typeof(metadata->'mots_cles') = 'array'
   and metadata->'mots_cles' is distinct from mots_cles_ouvrables(tenant_id, metadata->'mots_cles');
