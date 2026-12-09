'use client';

import { useMotionValue } from 'motion/react';
import dynamic from 'next/dynamic';
import { useLocale } from 'next-intl';
import {
  Component,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { cn } from '@/lib/verre/cn';
import { useInstant } from '@/lib/verre/instant';
import { useTheme } from '@/lib/verre/theme';
import { Container, ToolLogo } from '../parts';
import { copyFor, type Scenario } from './copy';

// La scène de la tempête et ce qui l'entoure, partagés par l'accueil (story.tsx) et le haut des pages intérieures
// (StormTop, plus bas) : la 3D chargée à part, l'affiche en papier qui l'attend, la garde si WebGL manque.

/** La tempête en 3D (scene.tsx) : chargée à part, jamais rendue par le serveur. */
export const Scene = dynamic(() => import('./scene'), { ssr: false });

/** Une requête média, lue dans le navigateur (le serveur rend la version large). */
export function useMedia(q: string) {
  return useSyncExternalStore(
    (on) => {
      const m = matchMedia(q);
      m.addEventListener('change', on);
      return () => m.removeEventListener('change', on);
    },
    () => matchMedia(q).matches,
    () => false,
  );
}

/* Si la 3D ne se charge pas (pas de WebGL, script en échec), l'affiche reste et les sources s'affichent en papier */
export class Guard extends Component<
  { onFail: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/* ------------------------------------------------------------------ */
/* L'affiche : une tempête figée, en papier, le temps que la 3D arrive   */
/* ------------------------------------------------------------------ */

const POSTER: [number, number, number, number, number][] = [
  // x %, y %, largeur px, rotation, profondeur (0 loin, 1 près)
  [58, 12, 150, -14, 0.5],
  [71, 30, 210, 9, 0.9],
  [86, 9, 120, 22, 0.3],
  [63, 56, 170, -6, 0.7],
  [82, 64, 230, 16, 1],
  [92, 40, 130, -20, 0.4],
  [52, 80, 120, 11, 0.3],
  [74, 86, 160, -9, 0.6],
  [4, 8, 110, 18, 0.3],
  [10, 84, 140, -15, 0.5],
  [46, 4, 100, 7, 0.2],
  [96, 82, 150, 25, 0.6],
];
export function Poster({ hide, sc }: { hide: boolean; sc: Scenario }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'absolute inset-0 overflow-hidden transition-opacity duration-700',
        hide && 'opacity-0',
      )}
      style={{ perspective: 900 }}
    >
      {POSTER.map(([x, y, w, r, z], i) => (
        <div
          key={`${x}-${y}`}
          // sur téléphone le titre est au centre : l'œil de la tempête reste vide
          className={cn(
            'absolute flex flex-col rounded-[2px] bg-card',
            y > 10 && y < 70 && 'max-lg:hidden',
          )}
          style={{
            left: `${x}%`,
            top: `${y}%`,
            width: w,
            height: w * 0.625,
            padding: w * 0.07,
            gap: w * 0.045,
            transform: `translate(-50%,-50%) rotate(${r}deg) rotateX(${r * 1.4}deg) rotateY(${-r}deg)`,
            opacity: 0.55 + z * 0.45,
          }}
        >
          <span className="flex items-center" style={{ gap: w * 0.04 }}>
            <ToolLogo
              id={sc.sources[i % sc.sources.length]?.tool ?? 'gmail'}
              size={20}
              lazy={false}
            />
            <span className="h-[4px] w-2/5 rounded-full bg-line" />
          </span>
          <span className="h-[5px] w-[86%] rounded-full bg-line-strong" />
          <span className="h-[5px] w-[62%] rounded-full bg-line-strong" />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Le haut des pages intérieures : la même tempête, plus calme          */
/* ------------------------------------------------------------------ */

// figée au début de l'histoire de l'accueil : la tempête tourne, le titre est dans l'œil, le pointeur souffle. Ces
// bornes ne servent qu'à la scène, qui les attend : l'avancement reste à zéro.
const CALM: [number, number] = [0.05, 0.27];
const OUT: [number, number] = [0.62, 0.67];
const LOGO: [number, number] = [0.66, 0.88];
const none = () => {};

/** Le haut d'une page intérieure dans l'œil de la tempête. Sans WebGL, l'affiche en papier reste. */
export function StormTop({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const { kalia } = copyFor(locale);
  const { theme } = useTheme();
  const reduce = useInstant();
  const narrow = useMedia('(max-width: 1023px)');
  const phone = useMedia('(max-width: 639px)');
  const stage = useRef<HTMLDivElement>(null);
  const col = useRef<HTMLDivElement>(null);
  const progress = useMotionValue(0);
  const proof = useMotionValue(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(true);
  const pointer = useRef({ x: 0, y: 0, on: false });
  const eye = useRef({ x: -0.4, y: 0.05 });

  // la 3D ne se dessine que lorsque le haut de page est à l'écran
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setRunning(!!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // le centre du texte, à l'écran : l'œil de la tempête
  useLayoutEffect(() => {
    const s = stage.current;
    const c = col.current;
    if (!s || !c) return;
    const measure = () => {
      const a = s.getBoundingClientRect();
      const b = c.getBoundingClientRect();
      if (!a.width || !a.height) return;
      eye.current.x = ((b.left + b.width / 2 - a.left) / a.width) * 2 - 1;
      eye.current.y = 1 - ((b.top + b.height / 2 - a.top) / a.height) * 2;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(s);
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={stage}
      className="s-storm"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        pointer.current.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        pointer.current.y = 1 - ((e.clientY - r.top) / r.height) * 2;
        pointer.current.on = e.pointerType === 'mouse';
      }}
      onPointerLeave={() => {
        pointer.current.on = false;
      }}
    >
      <Poster hide={ready && !failed} sc={kalia.scenarios[0] as Scenario} />
      <div
        aria-hidden="true"
        className={cn(
          'absolute inset-0 transition-opacity duration-1000',
          ready && !failed ? 'opacity-100' : 'opacity-0',
        )}
      >
        {!failed && (
          <Guard onFail={() => setFailed(true)}>
            <Scene
              key={`${phone ? 'p' : narrow ? 'n' : 'w'}-${theme}-${locale}`}
              progress={progress}
              proof={proof}
              scenario={0}
              active={null}
              onActive={none}
              // moins de feuilles qu'à l'accueil : la même tempête, plus calme
              count={phone ? 320 : narrow ? 700 : 1500}
              narrow={narrow}
              reduce={reduce}
              running={running}
              pointer={pointer}
              eye={eye}
              calm={CALM}
              out={OUT}
              logo={LOGO}
              onReady={() => setReady(true)}
              kalia={kalia}
              dark={theme === 'dark'}
            />
          </Guard>
        )}
      </div>
      <Container className="relative">
        <div ref={col} className="s-storm__col">
          {children}
        </div>
      </Container>
    </div>
  );
}
