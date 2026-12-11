import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

// Dans son propre fichier, donc sur un Zod neuf (un processus par fichier) : vi.resetModules() ne recharge pas Zod, qui
// garde le résultat de son essai de new Function. Le témoin, sans zod-jitless, est dans zod-jitless.test.ts.
const fixture = (name: string) =>
  readFileSync(new URL(`./parsers/fixtures/${name}`, import.meta.url), 'utf8');

afterEach(() => vi.unstubAllGlobals());

it('avec zod-jitless, ni la construction des schémas ni l’analyse n’appellent le constructeur Function', async () => {
  const calls: unknown[][] = [];
  vi.stubGlobal(
    'Function',
    new Proxy(Function, {
      construct(target, args) {
        calls.push(args);
        return Reflect.construct(target, args);
      },
    }),
  );
  await import('./zod-jitless');
  // Le script de la page au chargement, puis un échange ChatGPT réel analysé.
  const { CapturedExchangeSchema } = await import('./exchange');
  const { chatgptParser } = await import('./parsers/chatgpt');
  const result = await chatgptParser.parse({
    url: new URL('https://chatgpt.com/backend-api/f/conversation'),
    requestBody: fixture('chatgpt-reel-request.json'),
    sseText: fixture('chatgpt-reel.sse'),
    now: new Date('2026-12-08T09:00:00.000Z'),
  });
  expect(CapturedExchangeSchema.safeParse(result).success).toBe(true);
  expect(calls).toEqual([]);
});
