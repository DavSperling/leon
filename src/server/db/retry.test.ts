import { afterEach, describe, expect, it, vi } from 'vitest';
import { enReprise, pgCode } from './retry';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('enReprise', () => {
  it('rejoue sur un code donné, le note sans rien de la requête, puis rend le résultat', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const run = vi
      .fn()
      .mockRejectedValueOnce({ cause: { code: '40P01', detail: 'Process 12 waits' } })
      .mockResolvedValue('fait');
    expect(await enReprise('essai.test', ['40P01'], run)).toBe('fait');
    expect(run).toHaveBeenCalledTimes(2);
    expect(info.mock.calls).toEqual([
      ['[leon]', 'reprise', { label: 'essai.test', code: '40P01', essai: 1 }],
    ]);
  });

  it('ne rejoue pas un autre code, et s’arrête après trois essais, l’erreur d’origine intacte', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const autre = { cause: { code: '23505' } };
    const unique = vi.fn().mockRejectedValue(autre);
    await expect(enReprise('essai.test', ['40P01'], unique)).rejects.toBe(autre);
    expect(unique).toHaveBeenCalledTimes(1);
    const interblocage = { cause: { code: '40P01' } };
    const toujours = vi.fn().mockRejectedValue(interblocage);
    await expect(enReprise('essai.test', ['40P01'], toujours)).rejects.toBe(interblocage);
    expect(toujours).toHaveBeenCalledTimes(3);
    expect(info.mock.calls.map((call) => call[2])).toEqual([
      { label: 'essai.test', code: '40P01', essai: 1 },
      { label: 'essai.test', code: '40P01', essai: 2 },
    ]);
  });
});

describe('pgCode', () => {
  it('lit le code de l’erreur, ou celui de sa cause, et rien d’autre', () => {
    expect(pgCode({ code: '42501' })).toBe('42501');
    expect(pgCode(new Error('Failed query', { cause: { code: '40001' } }))).toBe('40001');
    expect(pgCode('40P01')).toBeNull();
    expect(pgCode(null)).toBeNull();
  });
});
