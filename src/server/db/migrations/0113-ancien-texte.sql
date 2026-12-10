-- 0113-ancien-texte.sql : un texte modifié chez l'outil remplace l'ancien. Un tour est rangé sous `racine#empreinte`
-- (`racine:n#empreinte` pour la n-ième part d'un texte découpé) : un document modifié entrait sous une autre empreinte,
-- et son ancien texte restait cherché et répondu comme s'il valait encore.
-- Après l'écriture d'un élément, la relève retire de sa source les tours des racines qu'elle vient de lire (`p_racines`)
-- qui ne sont plus dans ce qu'elle a lu (`p_lus`). Une racine absente de `p_racines` (un commentaire que l'outil n'a pas
-- rendu cette fois) ne bouge pas. Dans les mêmes sources que retirer_tours_connexion (0097) ; l'app n'a pas d'autre
-- droit de supprimer du brut.
set local lock_timeout = '5s';

create function retirer_ancien_texte(p_connection uuid, p_source uuid, p_racines text[], p_lus text[]) returns void
language sql volatile security definer set search_path = public, pg_temp as $$
  delete from turns t
  using sources s, connections c
  where c.id = p_connection and c.tenant_id = app_tenant() and c.created_by = any(app_principals())
    and s.id = p_source and s.tenant_id = c.tenant_id and s.kind = c.provider
    and (s.owner_user_id = c.created_by or (s.kind in ('teams', 'teamschats') and s.acl && app_principals()))
    and t.tenant_id = s.tenant_id and t.source_id = s.id
    and t.external_id <> all(p_lus)
    and (regexp_replace(t.external_id, '#[0-9a-f]{12}$', '') = any(p_racines)
      or regexp_replace(t.external_id, ':[0-9]+#[0-9a-f]{12}$', '') = any(p_racines))
$$;
revoke all on function retirer_ancien_texte(uuid, uuid, text[], text[]) from public;
grant execute on function retirer_ancien_texte(uuid, uuid, text[], text[]) to leon_app;
