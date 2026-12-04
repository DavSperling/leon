import { describe, expect, it } from 'vitest';
import { picked } from './dropped-files';
import { planOf, stage } from './plan';

const file = (name: string, size = 10) => new File(['x'.repeat(size)], name);

describe('planOf', () => {
  it('envoie les fichiers lisibles, avec leur dossier, et dit pourquoi les autres restent de côté', () => {
    const plan = planOf({
      folders: [
        {
          name: 'Chantier',
          files: [picked(file('devis.pdf'), 'devis.pdf'), picked(file('.env'), '.env')],
        },
      ],
      singles: [picked(file('vide.txt', 0), 'vide.txt'), picked(file('photo.heic'), 'photo.heic')],
    });
    expect(plan.uploads.map((u) => [u.path, u.folder?.name ?? null])).toEqual([
      ['devis.pdf', 'Chantier'],
    ]);
    expect(plan.skipped).toEqual([
      { path: '.env', why: 'ignored' },
      { path: 'vide.txt', why: 'empty' },
      { path: 'photo.heic', why: 'unreadable' },
    ]);
  });

  it('ajoute un dépôt à ce qui attend déjà', () => {
    const a = { folders: [], singles: [picked(file('a.md'), 'a.md')] };
    const b = { folders: [{ name: 'D', files: [] }], singles: [picked(file('b.md'), 'b.md')] };
    const both = stage(a, b);
    expect(both.singles.map((f) => f.path)).toEqual(['a.md', 'b.md']);
    expect(both.folders).toHaveLength(1);
  });
});
