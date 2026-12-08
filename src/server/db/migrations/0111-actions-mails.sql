-- 0111-actions-mails.sql : depuis une discussion, Leon propose aussi d'envoyer un mail depuis Gmail ou de mettre un fil
-- à la corbeille (Gmail, Outlook), par le même circuit que les autres actions (0037, 0103) : l'utilisateur confirme d'un
-- clic. Seule la liste des types d'action change. Écrite avec any(array[…]) comme celle de 0103 (contrat de schéma).
set local lock_timeout = '5s';
alter table actions
  drop constraint actions_kind_check,
  add constraint actions_kind_check check (kind = any (array[
    'github.creer_branche',
    'github.supprimer_branche',
    'github.ecrire_fichier',
    'github.supprimer_fichier',
    'github.ouvrir_pr',
    'github.modifier_pr',
    'github.fusionner_pr',
    'github.commenter',
    'github.demander_revue',
    'github.soumettre_revue',
    'github.creer_ticket',
    'github.modifier_ticket',
    'github.relancer_execution',
    'github.annuler_execution',
    'linear.creer_ticket',
    'trello.creer_carte',
    'notion.creer_page',
    'gmail.envoyer',
    'gmail.supprimer',
    'outlook.supprimer']));
