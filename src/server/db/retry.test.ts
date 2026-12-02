import { describe, expect, it, vi } from 'vitest';
import { enReprise, pgCode } from './retry';

describe('enReprise', () => {
  it('rejoue sur un code donné, puis rend le résultat', async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce({ cause: { code: '40P01' } })
      .mockResolvedValue('fait');
    expect(await enReprise(['40P01'], run)).toBe('fait');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('ne rejoue pas un autre code, et s’arrête après trois essais', async () => {
    const autre = vi.fn().mockRejectedValue({ cause: { code: '23505' } });
    await expect(enReprise(['40P01'], autre)).rejects.toMatchObject({ cause: { code: '23505' } });
    expect(autre).toHaveBeenCalledTimes(1);
    const toujours = vi.fn().mockRejectedValue({ cause: { code: '40P01' } });
    await expect(enReprise(['40P01'], toujours)).rejects.toBeDefined();
    expect(toujours).toHaveBeenCalledTimes(3);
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
