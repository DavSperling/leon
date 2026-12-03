-- 0110-site-entreprise.sql : le site de l'entreprise, donné (facultatif) à la première étape de l'onboarding, déjà
-- normalisé en https par l'appli (website/address.ts). Ses pages sont lues en arrière-plan et rangées en documents
-- partagés avec l'équipe (website/worker.ts) : cette colonne ne garde que l'adresse. Pas de RLS sur "organization" ;
-- leon_app y a déjà ses droits par table (0002).
-- « if not exists » : une base qui l'a déjà passée sous son ancien nom (0109-site-entreprise.sql) la repasse sans erreur.
set local lock_timeout = '5s';
alter table "organization" add column if not exists "website" text;
