import { describe, expect, it } from 'vitest';
import { toolStates } from './home-tools';

const c = (
  provider: 'gmail' | 'slack' | 'notion',
  status: 'active' | 'paused' | 'error',
  more: { creatorLeft?: boolean; isCreator?: boolean } = {},
) => ({ provider, status, creatorLeft: false, isCreator: true, ...more });

describe('« Vos outils » : un outil par fournisseur, dans l’état de sa carte', () => {
  it('en panne dès qu’une connexion l’est, en pause si toutes le sont', () => {
    expect(
      toolStates([
        c('gmail', 'active'),
        c('gmail', 'error', { isCreator: false }),
        c('slack', 'paused'),
        c('slack', 'paused'),
        c('notion', 'active', { creatorLeft: true }),
      ]),
    ).toEqual([
      { id: 'gmail', state: 'error', reconnect: false },
      { id: 'slack', state: 'paused', reconnect: false },
      { id: 'notion', state: 'error', reconnect: false },
    ]);
  });

  it('à reconnecter : seulement une connexion en erreur qu’elle a branchée', () => {
    expect(toolStates([c('gmail', 'error'), c('slack', 'active')])).toEqual([
      { id: 'gmail', state: 'error', reconnect: true },
      { id: 'slack', state: 'ok', reconnect: false },
    ]);
  });
});
