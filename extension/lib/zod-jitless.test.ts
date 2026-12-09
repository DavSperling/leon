import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Sans `jitless`, Zod essaie new Function("") à la construction d'un schéma d'objet, puis compile son analyse : sous
// la CSP de claude.ai et de chatgpt.com, l'essai est signalé comme une violation.
const ENTRYPOINTS = [
  'background.ts',
  'bridge.content.ts',
  'network-capture.content.ts',
  'options/main.ts',
  'popup/main.ts',
];

const fixture = (name: string) =>
  readFileSync(new URL(`./parsers/fixtures/${name}`, import.meta.url), 'utf8');

// Les appels au constructeur Function pendant `run`, avec leurs arguments.
async function functionCalls(run: () => Promise<void>): Promise<unknown[][]> {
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
  await run();
  return calls;
}

// Le script de la page au chargement, puis un échange ChatGPT réel analysé.
async function loadAndParse(): Promise<void> {
  const { CapturedExchangeSchema } = await import('./exchange');
  const { chatgptParser } = await import('./parsers/chatgpt');
  const result = await chatgptParser.parse({
    url: new URL('https://chatgpt.com/backend-api/f/conversation'),
    requestBody: fixture('chatgpt-reel-request.json'),
    sseText: fixture('chatgpt-reel.sse'),
    now: new Date('2026-12-08T09:00:00.000Z'),
  });
  expect(CapturedExchangeSchema.safeParse(result).success).toBe(true);
}

afterEach(() => vi.unstubAllGlobals());

describe('Zod sans eval', () => {
  it.each(ENTRYPOINTS)('%s importe zod-jitless avant tout autre module', (file) => {
    const text = readFileSync(new URL(`../entrypoints/${file}`, import.meta.url), 'utf8');
    expect(text.match(/^import\s[^;]+;/m)?.[0]).toMatch(/^import '(\.\.\/)+lib\/zod-jitless';$/);
  });

  // D'abord : Zod garde le résultat de son essai pour tout le fichier de test (un processus par fichier).
  it('sans lui, Zod essaie new Function à la construction (le test voit l’essai)', async () => {
    const calls = await functionCalls(loadAndParse);
    expect(calls).toContainEqual(['']);
  });

  it('avec lui, ni la construction des schémas ni l’analyse n’appellent le constructeur Function', async () => {
    vi.resetModules();
    const calls = await functionCalls(async () => {
      await import('./zod-jitless');
      await loadAndParse();
    });
    expect(calls).toEqual([]);
  });
});
