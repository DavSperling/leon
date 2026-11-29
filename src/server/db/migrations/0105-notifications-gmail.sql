-- 0105-notifications-gmail.sql : Gmail prévient Leon dès qu'un mail arrive dans une boîte de réception (Google Cloud
-- Pub/Sub, google-routes.ts). L'alerte ne porte que l'adresse de la boîte : elle rend dues les connexions Gmail de
-- cette adresse, et la relève habituelle lit le nouveau, au lieu d'attendre son quart d'heure.

-- La seule lecture hors RLS : une alerte reçue sans session ni jeton, dont l'appli a déjà vérifié le secret. Rend
-- dues les connexions Gmail actives de l'adresse : en pause, elles attendent leur reprise, et en erreur, leur
-- prochain essai. Au plus une relève par minute, car Gmail envoie jusqu'à une alerte par seconde : l'échéance ne
-- tombe jamais moins d'une minute après le début de la dernière relève, et une échéance plus proche, demandée depuis
-- ce début, reste. Pendant une relève, l'échéance tombe donc après son début, et finishSync la garde. L'adresse est
-- l'accountKey de la connexion, en minuscules (gmail/connector.ts, verify). Rend des identifiants seulement, comme
-- connector_syncs_due.
create function notifications_gmail(adresse text) returns table (connection_id uuid)
language sql volatile security definer set search_path = public, pg_temp as $$
  update connections c
     -- least ignore un null : sans échéance demandée depuis le début de la relève, seule la première borne compte.
     set next_sync_at = least(
           greatest(now(), coalesce(c.last_sync_started_at, '-infinity') + interval '1 minute'),
           case when c.next_sync_at > c.last_sync_started_at then c.next_sync_at end),
         updated_at = now()
   where c.provider = 'gmail' and c.status = 'active' and adresse <> ''
     and c.config ->> 'accountKey' = lower(adresse)
  returning c.id
$$;
revoke all on function notifications_gmail(text) from public;
grant execute on function notifications_gmail(text) to leon_app;
