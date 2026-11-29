-- 0104-jetons-extension.sql : api_tokens admet une quatrième sorte de jeton, « extension » : celui que l'extension de
-- navigateur tire elle-même et fait enregistrer par « Se connecter » (X6 du plan de l'extension sur les magasins). Les
-- trois sortes d'avant (0049) restent, et aucune ligne ne change. Ce que ce jeton ouvre (GET /me, POST /ingest pour
-- ChatGPT et claude.ai, DELETE /jeton) se décide dans les routes (apiTokenGuard), pas ici.
--
-- La contrainte garde son nom. Elle est revalidée : la table est petite, et chaque ligne déjà là porte une des trois
-- sortes d'avant. `lock_timeout` : sans le verrou en 5 s (une longue transaction sur api_tokens), la migration échoue
-- et se relance, plutôt que de bloquer derrière elle la vérification de tous les jetons.
set local lock_timeout = '5s';

alter table api_tokens
  drop constraint api_tokens_kind_check,
  add constraint api_tokens_kind_check check (kind in ('manuel', 'ordinateur', 'assistant', 'extension'));
