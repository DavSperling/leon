import { isIgnoredPath, selectFolderFiles } from '@/lib/documents';
import type { PickedFile, PickedFolder } from './dropped-files';

// Ce qui attend d'être envoyé : les dossiers et les fichiers seuls choisis ou déposés, ajoutés les uns aux autres.
export type Staged = { folders: PickedFolder[]; singles: PickedFile[] };
export const NOTHING_STAGED: Staged = { folders: [], singles: [] };
export const stage = (a: Staged, b: Staged): Staged => ({
  folders: [...a.folders, ...b.folders],
  singles: [...a.singles, ...b.singles],
});

export type Skip = 'ignored' | 'empty' | 'unreadable';
// Pourquoi un fichier reste de côté, avec les règles du serveur (selectFolderFiles).
const skipOf = (file: PickedFile): Skip =>
  isIgnoredPath(file.path) ? 'ignored' : file.size === 0 ? 'empty' : 'unreadable';

// Ce que l'envoi fera : les fichiers gardés, un par un (avec leur dossier) ; ceux laissés de côté.
export function planOf(staged: Staged) {
  const folders = staged.folders.map(({ name, files }) => ({ name, ...selectFolderFiles(files) }));
  const alone = selectFolderFiles(staged.singles);
  const kept = new Set<PickedFile>([...alone.kept, ...folders.flatMap((f) => f.kept)]);
  const all = [...staged.folders.flatMap((f) => f.files), ...staged.singles];
  // l'identifiant d'un dossier se tire à l'envoi : renvoyer le même dossier remplace le précédent (addDocument)
  const uploads = [
    ...folders.flatMap(({ name, kept }, index) =>
      kept.map(({ file, path }) => ({ file, path, folder: { index, name, path } })),
    ),
    ...alone.kept.map(({ file, path }) => ({ file, path, folder: null })),
  ];
  return {
    folders,
    uploads,
    skipped: all.filter((f) => !kept.has(f)).map((f) => ({ path: f.path, why: skipOf(f) })),
  };
}
