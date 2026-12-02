import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MIGRATION_FILE_PATTERN, MIGRATIONS_DIR, requiredExtensions } from './migrate';

const migrationFiles = readdirSync(MIGRATIONS_DIR)
  .filter((file) => MIGRATION_FILE_PATTERN.test(file))
  .sort();

describe('fichiers de migration', () => {
  it('un numéro par fichier .sql : deux branches qui prennent le même numéro se voient avant la fusion', () => {
    // 0039 porte deux fichiers déjà appliqués partout : on ne les renomme plus.
    const numbers = migrationFiles.map((file) => file.slice(0, 4)).filter((n) => n !== '0039');
    expect(numbers.filter((n, i) => numbers.indexOf(n) !== i)).toEqual([]);
  });

  it('dès 0109, chacune attend un verrou 5 s au plus : elle échoue et se relance, sans bloquer les lectures', () => {
    for (const file of migrationFiles.filter((name) => name >= '0109'))
      expect(readFileSync(`${MIGRATIONS_DIR}/${file}`, 'utf8'), file).toMatch(
        /^set local lock_timeout = '5s';$/m,
      );
  });
});

describe('requiredExtensions', () => {
  it('rend les extensions que le SQL crée, dans l’ordre', () => {
    const sql = [
      'create extension if not exists vector;',
      'CREATE EXTENSION pg_trgm;',
      'create extension if not exists "uuid-ossp";',
    ].join('\n');

    expect(requiredExtensions(sql)).toEqual(['vector', 'pg_trgm', 'uuid-ossp']);
  });

  it('ignore les commentaires et le reste du SQL', () => {
    const sql = [
      '-- create extension if not exists commentee;',
      "select 'create extension' as texte;",
      'create table extensions (id int);',
    ].join('\n');

    expect(requiredExtensions(sql)).toEqual([]);
  });

  it('ne rend chaque extension qu’une fois', () => {
    expect(
      requiredExtensions('create extension if not exists vector; create extension vector;'),
    ).toEqual(['vector']);
  });
});
