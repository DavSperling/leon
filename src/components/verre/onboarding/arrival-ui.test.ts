import { describe, expect, it } from 'vitest';
import { DEPARTMENT_IDS } from '@/lib/onboarding';
import { kindOf, listOf, ROLES, roleOfDepartment, segments } from './arrival-ui';

describe('listOf : une liste dite comme la maquette', () => {
  const more = (first: string, n: number) => `${first} et ${n} autres`;
  it('jusqu’à trois noms, la liste de la langue ; au-delà, les deux premiers et le reste', () => {
    expect(listOf(['Gmail'], 'fr', more)).toBe('Gmail');
    expect(listOf(['Gmail', 'Slack', 'Drive'], 'fr', more)).toBe('Gmail, Slack et Drive');
    expect(listOf(['Gmail', 'Slack', 'Drive', 'Notion', 'Linear'], 'fr', more)).toBe(
      'Gmail, Slack et 3 autres',
    );
  });
});

describe('segments : la valeur surlignée posée dans sa phrase', () => {
  it('coupe la phrase autour de la valeur, sans morceau vide', () => {
    const text = (v: string) => `Je lis ${v} : ses pages me servent.`;
    expect(segments(text, 'exemple.fr', 'x')).toEqual([
      { t: 'Je lis' },
      { t: 'exemple.fr', hl: 'x' },
      { t: ': ses pages me servent.' },
    ]);
    expect(segments((v) => `${v}, et voilà.`, 'Branchez', 'y')).toEqual([
      { t: 'Branchez', hl: 'y' },
      { t: ', et voilà.' },
    ]);
  });
});

describe('rôles et services', () => {
  it('chaque rôle de la maquette garde un service de la liste', () => {
    for (const role of ROLES) expect(DEPARTMENT_IDS).toContain(role.department);
  });

  it('chaque service se montre par un rôle, et le rôle choisi se retrouve', () => {
    for (const id of DEPARTMENT_IDS) expect(roleOfDepartment(id)).not.toBe('');
    expect(roleOfDepartment(null)).toBe('');
    expect(roleOfDepartment('sales')).toBe('commercial');
  });

  it('un outil prend la couleur de la maquette, sinon celle de sa famille', () => {
    expect(kindOf('gmail')).toBe('msg');
    expect(kindOf('notion')).toBe('doc');
    expect(kindOf('hubspot')).toBe('client');
    expect(kindOf('jira')).toBe('ticket');
    expect(kindOf('inconnu')).toBe('doc');
  });
});
