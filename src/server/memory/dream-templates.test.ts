import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import fr from '../../../messages/fr.json';
import type { DreamTemplate } from './dream-rules';

// Le contrat entre les gabarits de dream-rules.ts et `memory.dream` de messages/*.json : le travail de nuit passe la
// clé par une variable, que ni le typecheck ni translation-keys.test.ts ne voient. Une clé ou une variable qui manque
// ne lève pas : next-intl rend « memory.dream.<clé> », qui serait écrit comme texte de la proposition.

const DATE = new Date('2026-11-03T12:00:00Z');
// Une valeur par variable de chaque gabarit : un renommage côté code casse le typecheck ici.
const VALEURS = {
  echecCommande: { commande: 'pnpm test', n: 3, m: 7, depuis: DATE },
  echecOutil: { outil: 'mcp:linear', n: 3, m: 7, depuis: DATE },
  reprise: { x: 'pnpm test', y: 'docker compose', n: 3, m: 7 },
  echecDisparu: { commande: 'pnpm test', n: 5, m: 6, depuis: DATE },
  leconSansPreuve: { derniere: DATE },
  filDormant: { fil: 'equipe/essai', derniere: DATE, prs: 2 },
  filDormantSansBranche: { debut: DATE, derniere: DATE, prs: 2 },
} satisfies { [K in DreamTemplate['cle']]: Extract<DreamTemplate, { cle: K }>['valeurs'] };

// Les paramètres ICU d'un message, comme messages.test.ts.
const params = (message: string) =>
  [...new Set([...message.matchAll(/\{\s*([A-Za-z_]\w*)\s*[,}]/g)].map((m) => m[1]))].sort();

describe('les gabarits du rêve', () => {
  it.each([
    ['en', en],
    ['fr', fr],
  ] as const)(
    'existent avec les variables que le code leur passe, et se rendent sans erreur (%s)',
    (locale, messages) => {
      const errors: string[] = [];
      const t = createTranslator({
        locale,
        messages,
        namespace: 'memory.dream',
        onError: (error) => errors.push(error.message),
      });
      const textes = messages.memory.dream as Record<string, string>;
      for (const [cle, valeurs] of Object.entries(VALEURS)) {
        expect(params(textes[cle] ?? ''), cle).toEqual(Object.keys(valeurs).sort());
        // Les dates arrivent au gabarit déjà écrites, comme dans le travail de nuit.
        const values = Object.fromEntries(
          Object.entries(valeurs).map(([k, v]) => [k, v instanceof Date ? '3 Nov' : v]),
        );
        expect(t(cle as never, values as never)).not.toMatch(/^memory\.dream\./);
      }
      expect(errors).toEqual([]);
    },
  );
});
