import type { ProviderId } from '@/capture/turn';
import type { ConnectionView } from '@/server/connectors/connections';

// Le widget « Vos outils » de l'Accueil : un outil par fournisseur, dans l'état de sa carte sur Connexions (en panne dès
// qu'une de ses connexions est en erreur ou arrêtée, en pause si toutes le sont), et `reconnect` comme la barre
// latérale (shell.ts) : elle a branché une de ses connexions, qui est en erreur, et elle seule peut la reconnecter.
// Module pur, que le navigateur lit : il n'importe du serveur que des types.

export type ToolState = { id: ProviderId; state: 'ok' | 'paused' | 'error'; reconnect: boolean };

export function toolStates(
  connections: Pick<ConnectionView, 'provider' | 'status' | 'creatorLeft' | 'isCreator'>[],
): ToolState[] {
  const ids = [...new Set(connections.map((c) => c.provider))];
  return ids.map((id) => {
    const list = connections.filter((c) => c.provider === id);
    const state = list.some((c) => c.creatorLeft || c.status === 'error')
      ? 'error'
      : list.every((c) => c.status === 'paused')
        ? 'paused'
        : 'ok';
    return { id, state, reconnect: list.some((c) => c.isCreator && c.status === 'error') };
  });
}
