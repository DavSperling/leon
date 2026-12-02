'use client';

import { useEffect, useRef, useState } from 'react';

// Les traits du graphe de l'accueil, mesurés sur la page : de chaque outil à Leon, puis de Leon à chaque action.
// La technique est celle du « faisceau animé » de Magic UI (MIT, github.com/magicuidesign/magicui) : on lit la place
// des éléments, on trace entre eux, on retrace quand la figure change de taille. Ici le trait est tracé une fois
// pour toutes, à l'encre et au crayon ; le mouvement (motion/ambient.ts) y fait voyager des feuilles.

type Wire = { side: 'in' | 'out'; d: string };

const round = (value: number) => Math.round(value * 10) / 10;

/** Le trait de `a` à `b`, dans le repère de `box` : il quitte `a` et rejoint `b` par leurs bords en vis-à-vis, à
 *  l'horizontale quand ils sont côte à côte, à la verticale quand ils sont l'un sous l'autre (téléphone). */
export function wirePath(a: DOMRect, b: DOMRect, box: DOMRect): string {
  const ax = a.left + a.width / 2 - box.left;
  const ay = a.top + a.height / 2 - box.top;
  const bx = b.left + b.width / 2 - box.left;
  const by = b.top + b.height / 2 - box.top;
  if (Math.abs(bx - ax) >= Math.abs(by - ay)) {
    const way = Math.sign(bx - ax) || 1;
    const sx = ax + (way * a.width) / 2;
    const ex = bx - (way * b.width) / 2;
    const mx = (sx + ex) / 2;
    return `M${round(sx)} ${round(ay)}C${round(mx)} ${round(ay)} ${round(mx)} ${round(by)} ${round(ex)} ${round(by)}`;
  }
  const way = Math.sign(by - ay) || 1;
  const sy = ay + (way * a.height) / 2;
  const ey = by - (way * b.height) / 2;
  const my = (sy + ey) / 2;
  return `M${round(ax)} ${round(sy)}C${round(ax)} ${round(my)} ${round(bx)} ${round(my)} ${round(bx)} ${round(ey)}`;
}

/** Un décor (`aria-hidden`) : les deux listes de la figure disent déjà ce que Leon lit et ce qu'il en fait. Chaque
 *  trait est doublé d'un trait d'encre court, invisible au repos, que le mouvement fait courir vers une action. */
export function FlowWires() {
  const ref = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<{ w: number; h: number; wires: Wire[] }>({
    w: 0,
    h: 0,
    wires: [],
  });
  useEffect(() => {
    const figure = ref.current?.parentElement;
    if (!figure) return;
    const measure = () => {
      const box = figure.getBoundingClientRect();
      const leon = figure.querySelector('[data-flow-leon] > *')?.getBoundingClientRect();
      if (!leon) return;
      setDrawn({
        w: box.width,
        h: box.height,
        wires: [
          ...Array.from(figure.querySelectorAll('[data-flow-src]'), (el) => ({
            side: 'in' as const,
            d: wirePath(el.getBoundingClientRect(), leon, box),
          })),
          ...Array.from(figure.querySelectorAll('[data-flow-act]'), (el) => ({
            side: 'out' as const,
            d: wirePath(leon, el.getBoundingClientRect(), box),
          })),
        ],
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(figure);
    measure();
    return () => observer.disconnect();
  }, []);
  return (
    <svg
      ref={ref}
      aria-hidden="true"
      className="s-flow__wires"
      width={drawn.w}
      height={drawn.h}
      viewBox={`0 0 ${drawn.w} ${drawn.h}`}
    >
      {drawn.wires.map((wire, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: les traits suivent l'ordre fixe des outils et des actions
        <g key={`${wire.side}-${i}`} data-flow-wire={wire.side}>
          <path d={wire.d} className="s-flow__line" />
          <path d={wire.d} pathLength={1} className="s-flow__pulse" />
        </g>
      ))}
    </svg>
  );
}
