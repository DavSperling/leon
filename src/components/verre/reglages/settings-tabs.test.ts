import { describe, expect, it, vi } from 'vitest';
import { followAnchor, onAnchorChange, tabOf } from './settings-tabs';

// Les ancres de Réglages ouvrent le groupe qui contient la section : sans cela, « Ce qui part » (onboarding, S13) ouvrirait
// le premier groupe et ne trouverait pas #ordinateurs.
describe('tabOf', () => {
  it('ouvre Assistants (id « integrations ») pour #ordinateurs, #jetons, #assistants et #extension', () => {
    for (const anchor of ['ordinateurs', 'jetons', 'assistants', 'extension']) {
      expect(tabOf(`#${anchor}`), anchor).toBe('integrations');
    }
  });

  // La section « Brancher Claude Code » n'existe plus : son ancre ne mène nulle part.
  it('ne connaît plus #claude-code', () => {
    expect(tabOf('#claude-code')).toBeUndefined();
  });

  // Connexions mène à /settings#equipe pour les dépôts d'équipe : le groupe Espace de travail garde l'id « equipe ».
  it('ouvre Espace de travail pour #equipe, #sso, #managers et #depots-equipe', () => {
    for (const anchor of ['equipe', 'sso', 'managers', 'depots-equipe']) {
      expect(tabOf(`#${anchor}`), anchor).toBe('equipe');
    }
  });

  // Les ancres du prototype (settings.html#security…) ouvrent le même groupe que les nôtres.
  it('accepte #profile, #security, #assistants et #workspace', () => {
    expect(tabOf('#profile')).toBe('profil');
    expect(tabOf('#security')).toBe('securite');
    expect(tabOf('#assistants')).toBe('integrations');
    expect(tabOf('#workspace')).toBe('equipe');
  });

  // T55 : la section Mémoire est le cinquième groupe ; /sign-in?retour=memoire y ramène par #memoire.
  it('ouvre Mémoire pour #memoire', () => {
    expect(tabOf('#memoire')).toBe('memoire');
  });

  // L'onglet Partage (0109) : ouvrir sa mémoire à un coéquipier, entre Mémoire et Ma fiche.
  it('ouvre Partage pour #partage', () => {
    expect(tabOf('#partage')).toBe('partage');
  });

  // L'onglet « Ma fiche » (la fiche de la personne, portrait/) est le sixième groupe.
  it('ouvre Ma fiche pour #fiche', () => {
    expect(tabOf('#fiche')).toBe('fiche');
  });

  it('garde les autres ancres : un groupe par son nom, le reste rien', () => {
    expect(tabOf('#profil')).toBe('profil');
    expect(tabOf('#securite')).toBe('securite');
    expect(tabOf('#inconnue')).toBeUndefined();
    expect(tabOf('')).toBeUndefined();
  });
});

// Le groupe affiché et l'ancre de l'URL se suivent : l'ancre ouvre son groupe, et un changement d'ancre est appris de
// Next.js (replaceState), qui sinon remet l'ancienne ancre après une action serveur (le choix de la langue).
describe('followAnchor et onAnchorChange', () => {
  const win = (hash: string) => ({
    location: { hash, href: `http://localhost/settings${hash}`, replace: vi.fn() },
    history: { replaceState: vi.fn() },
  });

  it('ouvre le groupe de l’ancre, et rien pour une ancre inconnue', () => {
    const open = vi.fn();
    followAnchor(win('#partage'), open);
    followAnchor(win('#inconnue'), open);
    expect(open.mock.calls).toEqual([['partage']]);
  });

  it('mène à l’écran Équipe pour une ancienne ancre d’équipe', () => {
    const open = vi.fn();
    const w = win('#groupes');
    followAnchor(w, open);
    expect(w.location.replace).toHaveBeenCalledWith('/team');
    expect(open).not.toHaveBeenCalled();
  });

  it('apprend à Next.js la nouvelle ancre, sans état à lui (null), puis ouvre son groupe', () => {
    const open = vi.fn();
    const w = win('#fiche');
    onAnchorChange(w, open);
    expect(w.history.replaceState).toHaveBeenCalledWith(
      null,
      '',
      'http://localhost/settings#fiche',
    );
    expect(open).toHaveBeenCalledWith('fiche');
  });
});
