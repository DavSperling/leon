import { useLocale } from 'next-intl';
import { CtaBand } from '../parts';
import { copyFor } from './copy';
import { Story } from './story';
import { Outils, Prix, Suite } from './suite';

// L'accueil, « La tempête » : l'histoire épinglée (la 3D), la suite préparée, les outils, le prix, puis la fin.
export function Tempete() {
  const { t } = copyFor(useLocale());
  return (
    <>
      <Story />
      <Suite />
      <Outils />
      <Prix />
      <CtaBand title={t.closeTitle} mark={t.closeMark} text={t.closeText} />
    </>
  );
}
