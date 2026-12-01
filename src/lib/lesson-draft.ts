// Une leçon que le rêve propose finit par « … » quand la personne doit encore écrire le remède (dream-worker.ts).
// Module pur : la page et le serveur le partagent.
export const unfinishedLesson = (text: string): boolean => text.trimEnd().endsWith('…');
