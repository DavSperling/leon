import { describe, expect, it } from 'vitest';
import { wirePath } from './flow-wires';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height }) as DOMRect;
const box = rect(100, 200, 800, 400);

describe('wirePath : le trait entre deux éléments du graphe', () => {
  it('côte à côte, il part du bord droit et arrive au bord gauche, dans le repère de la figure', () => {
    // un outil à gauche (centre 130, 250), Leon à droite (centre 500, 400)
    expect(wirePath(rect(100, 220, 60, 60), rect(450, 350, 100, 100), box)).toBe(
      'M60 50C205 50 205 200 350 200',
    );
  });

  it('l’un sous l’autre (téléphone), il part du bas et arrive en haut', () => {
    expect(wirePath(rect(120, 200, 60, 60), rect(150, 400, 100, 100), box)).toBe(
      'M50 60C50 130 100 130 100 200',
    );
  });

  it('de droite à gauche, il part du bord gauche', () => {
    expect(wirePath(rect(450, 350, 100, 100), rect(100, 220, 60, 60), box)).toBe(
      'M350 200C205 200 205 50 60 50',
    );
  });
});
