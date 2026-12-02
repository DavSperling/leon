-- 0108-acces-sur-autorisation.sql : pendant les essais, une personne ne crée un espace (une organisation) qu'une fois
-- qu'un admin de Leon (LEON_ADMINS) l'a autorisée (auth/access.ts). Son compte existe, mais reste à l'accueil, en
-- attente. Rejoindre un espace par une invitation ou par le SSO ne demande rien : l'espace a déjà été autorisé.
-- "accessRequestedAt" : la première fois qu'elle a demandé un espace (l'admin est prévenu une seule fois).
-- "accessApprovedAt" : l'autorisation. Tous les comptes déjà là sont autorisés.
alter table "user"
  add column "accessRequestedAt" timestamptz,
  add column "accessApprovedAt" timestamptz;
update "user" set "accessApprovedAt" = now();
