import { describe, expect, it } from 'vitest';
import { unfinishedLesson } from './lesson-draft';

describe('unfinishedLesson : une leçon qui finit par « … » attend encore son remède', () => {
  it('« … » en fin de texte', () => {
    expect(unfinishedLesson('`pnpm test` a échoué dans 4 sessions sur 9 : …')).toBe(true);
    expect(unfinishedLesson('…')).toBe(true);
  });

  it('des espaces après « … » ne changent rien', () => {
    expect(unfinishedLesson('Lancer docker d’abord : …  ')).toBe(true);
    expect(unfinishedLesson('Lancer docker d’abord : …\n\t ')).toBe(true);
  });

  it('« … » au milieu du texte : la leçon est finie', () => {
    expect(unfinishedLesson('Lancer docker … puis les tests.')).toBe(false);
  });

  it('un texte vide n’est pas une leçon inachevée', () => {
    expect(unfinishedLesson('')).toBe(false);
    expect(unfinishedLesson('   ')).toBe(false);
  });

  it('trois points « ... » ne comptent pas', () => {
    expect(unfinishedLesson('Lancer docker d’abord : ...')).toBe(false);
  });
});
