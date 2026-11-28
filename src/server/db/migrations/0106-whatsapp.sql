-- 0106-whatsapp.sql : WhatsApp Business (whatsapp/webhooks.ts). Meta n'a aucune lecture des messages passés : chaque
-- message arrive dans une alerte, adressée au numéro de l'entreprise, que Leon écrit tout de suite au nom de qui a
-- branché ce numéro.

-- La seule lecture hors RLS : une alerte reçue sans session, dont la signature de Meta a déjà été vérifiée. Rend les
-- connexions du numéro (son identifiant chez Meta, gardé en clair dans la config), et seulement des
-- identifiants, comme webhook_trello. En pause, la connexion ne reçoit rien ; en erreur, elle reçoit toujours.
create function connexions_whatsapp(numero text) returns table (connection_id uuid, tenant_id uuid, user_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, c.tenant_id, c.created_by from connections c
   where c.provider = 'whatsapp' and c.status <> 'paused' and c.config->>'phoneNumberId' = numero
     and exists (select 1 from member m where m."userId" = c.created_by and m."organizationId" = c.tenant_id)
$$;
revoke all on function connexions_whatsapp(text) from public;
grant execute on function connexions_whatsapp(text) to leon_app;
