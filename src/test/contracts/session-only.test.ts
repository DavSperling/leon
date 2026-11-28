import { describe, expect, it } from 'vitest';
import { auth } from '@/server/auth/auth';
import { listFiles, readText } from './files';

// T55 (C12, C13, D37) : les actions du site (écrire une leçon, remettre une version) n'acceptent qu'une session du
// navigateur. Ça tient parce que Better Auth n'a pas le plugin bearer : getSession() ne lit que le cookie, et un jeton
// (`Authorization: Bearer …`) ne peut pas appeler une action serveur.
describe('une session du site seulement', () => {
  const ids = (auth.options.plugins ?? []).map((plugin) => plugin.id);

  it('la configuration de Better Auth a ses plugins, sans bearer', () => {
    expect(ids).toContain('two-factor');
    expect(ids).not.toContain('bearer');
  });

  it('aucun fichier n’importe le plugin bearer', () => {
    const offenders = listFiles('src/**/*.{ts,tsx}').filter(
      (path) =>
        path !== 'src/test/contracts/session-only.test.ts' &&
        /better-auth\/plugins\/bearer|\{[^}]*\bbearer\b[^}]*\}\s*from\s*'better-auth\/plugins'/.test(
          readText(path),
        ),
    );
    expect(offenders).toEqual([]);
  });
});

// T61 (C15, choix du rédacteur 16) : aucune route à jeton ni aucun outil MCP ne lit, n'accepte ni ne rejette une
// proposition du rêve. Par l'import du module, quel que soit le nom de la fonction appelée, tests compris.
describe('les propositions du rêve, au site seulement', () => {
  it('aucun fichier de src/server/api ni de src/server/mcp n’importe proposals.ts', () => {
    const offenders = [
      ...listFiles('src/server/api/**/*.{ts,tsx}'),
      ...listFiles('src/server/mcp/**/*.{ts,tsx}'),
    ].filter((path) =>
      /['"](@\/server\/memory|(\.\.?\/)+(server\/)?memory)\/proposals(\.ts)?['"]/.test(
        readText(path),
      ),
    );
    expect(offenders).toEqual([]);
  });
});
