import { describe, expect, it } from 'vitest';
import { nb } from '@/lib/verre/nb';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';

const NNBSP = '\u202f';

// La ligne sous la demande, dans le panneau de la tuile « Extension navigateur » (rendu par integrations.tsx depuis
// la refonte des Réglages) : la phrase, le lien qui ouvre la création d'un jeton, puis le point.
const line = (messages: typeof en | typeof fr) =>
  `${nb(messages.reglages.extensionToken)} ${messages.settings.tokenLink}.`;

// W15 : « Se connecter » dans les options de l'extension (la petite fenêtre n'a ni ce bouton ni le champ), le jeton
// collé à côté (P3 : rien ne disparaît).
describe('le panneau de la tuile « Extension navigateur »', () => {
  it('en anglais, dit de cliquer “Sign in” ou de coller un jeton personnel', () => {
    expect(line(en)).toBe('In the extension options, click “Sign in”, or paste a personal token.');
  });

  it('en français, dit de cliquer « Se connecter » ou de coller un jeton personnel', () => {
    expect(line(fr)).toBe(
      `Dans les options de l’extension, cliquez sur «${NNBSP}Se connecter${NNBSP}», ou collez un jeton personnel.`,
    );
  });
});

// La demande à coller dans Claude Code : l'agent construit et charge l'extension, la personne se connecte elle-même.
describe('la demande à coller dans Claude Code', () => {
  const point3 = (messages: typeof en | typeof fr) =>
    messages.settings.extensionPrompt.split('\n')[3];

  it('en anglais, laisse la personne cliquer “Sign in” ou coller un jeton', () => {
    expect(point3(en)).toBe(
      '3. Then open the extension options and let me click “Sign in” myself, or paste a personal token there.',
    );
  });

  it('en français, laisse la personne cliquer « Se connecter » ou coller un jeton', () => {
    expect(point3(fr)).toBe(
      "3. Ouvre ensuite les options de l'extension et laisse-moi cliquer moi-même sur « Se connecter », ou y coller un jeton personnel.",
    );
  });

  it.each([en, fr])('garde les deux premiers points et le paramètre du serveur', (messages) => {
    const lines = messages.settings.extensionPrompt.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('WXT_PUBLIC_LEON_URL={serverUrl} pnpm ext:build');
    expect(lines[2]).toContain('chrome://extensions');
  });
});
