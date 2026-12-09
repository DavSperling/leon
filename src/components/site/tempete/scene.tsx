'use client';

// La scène 3D de l'accueil : la tempête de papier de Kalia. Chargée à part (React.lazy) par story.tsx.
// Un seul InstancedMesh porte toutes les feuilles. Chaque instance prend sa case dans un atlas dessiné ici (logo de
// l'outil, provenance, deux lignes de texte) et ondule dans le vertex shader (onBeforeCompile, phase propre).
// Trois dispositions : la tempête (simulée dans useFrame : un tourbillon autour du titre, un champ de courants, le
// vent du pointeur), le champ posé à plat, puis le logo de Leon (trois traits de surligneur). L'avancement du
// défilement, amorti par la page, fait passer de l'une à l'autre. Les sources de la preuve sont des feuilles à part,
// en haute définition : elles se lèvent du champ, volent vers la caméra et montrent leur passage surligné.
// Les tableaux de la simulation sont lus à des indices toujours valides : leurs lectures portent un « ! » (le lint
// l'admet pour ce fichier, biome.json) plutôt qu'un test par feuille et par image.

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { DepthOfField, EffectComposer, N8AO } from '@react-three/postprocessing';
import type { MotionValue } from 'motion/react';
import type { DepthOfFieldEffect } from 'postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ContactShadows } from './contact-shadows';
import type { Doc, Kalia, N, Source } from './copy';
import { TONE } from './marks';

type Span = readonly [number, number];
type Props = {
  progress: MotionValue<number>;
  proof: MotionValue<number>;
  scenario: number;
  active: N | null;
  onActive: (n: N | null) => void;
  count: number;
  narrow: boolean;
  reduce: boolean;
  running: boolean;
  pointer: { current: { x: number; y: number; on: boolean } };
  eye: { current: { x: number; y: number } };
  calm: Span;
  out: Span;
  logo: Span;
  onReady: () => void;
  kalia: Kalia;
  dark: boolean;
};

// la police du site (next/font lui donne un nom à lui) : lue sur la page, le module n'est chargé que dans le navigateur
const FONT = getComputedStyle(document.body).fontFamily || 'ui-sans-serif, system-ui, sans-serif';
const SW = 1;
const SH = 0.625;
const COLS = 8;
const ROWS = 8;
const RW = 1024; // une feuille, en pixels de dessin
const RH = 640;
const FOV = 34;
const TAN = Math.tan(((FOV / 2) * Math.PI) / 180);
// la preuve, en fraction de son avancement : le surligneur balaie le champ, les sources se lèvent une à une, puis
// leur passage se surligne
const SWEEP: Span = [0.14, 0.52];
const LIFT = 0.47;
const LIFT_STEP = 0.045;
const LIFT_DUR = 0.17;
const MARK = 0.6;
const FLIGHT = 0.14; // durée du vol d'une feuille vers le logo, en fraction de la phase
const STORM_SCALE = 1.3;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => v * v * (3 - 2 * v);
const ease = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);

/* ------------------------------------------------------------------ */
/* Les documents de Kalia : les sources, les leurres, le bruit          */
/* ------------------------------------------------------------------ */

type Face = Doc & { hl?: string; n?: N };
type Src = Source & { s: number; k: number };

// Les couleurs du papier, en clair et en sombre (les jetons du site : papier, encre, gris, trait)
type Pal = {
  paper: string;
  back: string;
  ink: string;
  muted: string;
  line: string;
  ground: string;
  hemi: string;
  shadow: string;
  shade: number;
  ao: string;
};
const LIGHT: Pal = {
  paper: '#fbfbf8',
  back: '#f3f3ef',
  ink: '#0f0f0d',
  muted: '#5b5b55',
  line: '#e8e8e2',
  ground: '#f1f1ee',
  hemi: '#e6e6df',
  shadow: '#2b2b26',
  shade: 0.3,
  ao: '#24241f',
};
const DARK: Pal = {
  paper: '#2a2a26',
  back: '#20201d',
  ink: '#f1f1ee',
  muted: '#a9a9a1',
  line: '#3a3a35',
  ground: '#121210',
  hemi: '#2e2e2a',
  shadow: '#000000',
  shade: 0.55,
  ao: '#000000',
};

// Le monde de la scène : les documents de la langue de la page et les couleurs du thème. Une seule tempête vit à la
// fois sur une page, et elle est remontée (key) quand la langue ou le thème changent : un module partagé suffit.
type World = { kalia: Kalia; src: Src[]; docs: Face[]; pal: Pal };
let W: World = {
  kalia: { scenarios: [], decoys: [], noise: [], morning: { greeting: '', items: [] } },
  src: [],
  docs: [],
  pal: LIGHT,
};
function setWorld(kalia: Kalia, dark: boolean) {
  const pal = dark ? DARK : LIGHT;
  if (W.kalia === kalia && W.pal === pal) return;
  const src = kalia.scenarios.flatMap((sc, s) => sc.sources.map((x, k) => ({ ...x, s, k })));
  W = { kalia, src, docs: [...src, ...kalia.decoys, ...kalia.noise].slice(0, COLS * ROWS), pal };
}

/* ------------------------------------------------------------------ */
/* La face d'une feuille, dessinée sur un canvas                       */
/* ------------------------------------------------------------------ */

const fonts = Promise.all([
  document.fonts.load(`500 54px ${FONT}`),
  document.fonts.load(`600 40px ${FONT}`),
]).catch(() => []);
const logos = new Map<string, Promise<HTMLImageElement | null>>();
const images = new Map<string, HTMLImageElement | null>();
function logo(id: string) {
  let ready = logos.get(id);
  if (!ready) {
    const img = new Image();
    img.src = `/logos/${id}.svg`;
    ready = img.decode().then(
      () => img,
      () => null,
    );
    ready.then((im) => images.set(id, im));
    logos.set(id, ready);
  }
  return ready;
}
// un contexte 2D : le navigateur n'en refuse un que sans mémoire, et la scène ne peut rien dessiner sans lui
function ctx2d(c: HTMLCanvasElement, o?: CanvasRenderingContext2DSettings) {
  const g = c.getContext('2d', o);
  if (!g) throw new Error('canvas 2d indisponible');
  return g;
}

// le grain du papier : de rares points gris, presque invisibles, répétés
let grainCanvas: HTMLCanvasElement | null = null;
function grain() {
  if (grainCanvas) return grainCanvas;
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const g = ctx2d(c);
  const im = g.createImageData(192, 192);
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < im.data.length; i += 4) {
    const v = 70 + rnd() * 70;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
    im.data[i + 3] = rnd() < 0.2 ? rnd() * 18 : 0;
  }
  g.putImageData(im, 0, 0);
  grainCanvas = c;
  return c;
}

function fitText(g: CanvasRenderingContext2D, text: string, max: number) {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

type Line = { text: string; at: number };
function wrap(g: CanvasRenderingContext2D, text: string, max: number, most: number): Line[] {
  const lines: Line[] = [];
  let cur = '';
  let at = 0;
  let off = 0;
  for (const w of text.split(' ')) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && g.measureText(next).width > max) {
      lines.push({ text: cur, at });
      cur = w;
      at = off;
    } else cur = next;
    off += w.length + 1;
  }
  lines.push({ text: cur, at });
  if (lines.length > most) {
    const last = lines[most - 1]!;
    lines.length = most;
    lines[most - 1] = { text: fitText(g, text.slice(last.at), max), at: last.at };
  }
  return lines;
}

type Seg = { x: number; w: number; y: number };
// Une feuille dans le repère RW × RH. p : le surlignage du passage cité, de 0 à 1 (sources seulement), avec le drapeau.
// Rend les morceaux surlignés et le rectangle du drapeau, que le shader des sources révèle peu à peu.
function paint(g: CanvasRenderingContext2D, d: Face, img: HTMLImageElement | null, p: number) {
  let segs: Seg[] = [];
  g.fillStyle = W.pal.paper;
  g.fillRect(0, 0, RW, RH);
  g.fillStyle = g.createPattern(grain(), 'repeat') ?? W.pal.paper;
  g.fillRect(0, 0, RW, RH);
  const L = 72;
  const top = 62;
  const icon = 66;
  const flagW = d.n ? 88 : 0;
  if (img) g.drawImage(img, L, top, icon, icon);
  g.font = `500 44px ${FONT}`;
  g.fillStyle = W.pal.muted;
  g.fillText(
    fitText(g, d.where, RW - 2 * L - icon - 26 - (flagW ? flagW + 24 : 0)),
    L + icon + 26,
    top + icon / 2 + 15,
  );

  g.font = `500 54px ${FONT}`;
  const max = RW - 2 * L;
  const lines = wrap(g, d.quote, max, 3);
  const y0 = top + icon + 104;
  const lh = 72;
  // le passage cité, surligné de gauche à droite à la couleur de son drapeau, sous l'encre
  if (d.hl && d.n && p > 0) {
    const hs = d.quote.indexOf(d.hl);
    const he = hs + d.hl.length;
    segs = lines.flatMap((l, i) => {
      const a = Math.max(hs, l.at);
      const b = Math.min(he, l.at + l.text.length);
      if (a >= b) return [];
      return [
        {
          x: L + g.measureText(l.text.slice(0, a - l.at)).width,
          w: g.measureText(l.text.slice(a - l.at, b - l.at)).width,
          y: y0 + i * lh,
        },
      ];
    });
    let left = p * segs.reduce((sum, sg) => sum + sg.w, 0);
    g.fillStyle = TONE[d.n].soft;
    for (const sg of segs) {
      const w = Math.min(sg.w, left);
      if (w <= 0) break;
      g.beginPath();
      g.roundRect(sg.x - 6, sg.y - 30, w + 12, 44, 6);
      g.fill();
      left -= w;
    }
  }
  g.fillStyle = W.pal.ink;
  for (const [i, l] of lines.entries()) g.fillText(l.text, L, y0 + i * lh);
  // le reste du document, en lignes grises
  g.fillStyle = W.pal.line;
  let y = y0 + (lines.length - 1) * lh + 62;
  for (const w of [0.92, 0.76, 0.58]) {
    if (y + 16 > RH - 46) break;
    g.beginPath();
    g.roundRect(L, y, max * w, 16, 8);
    g.fill();
    y += 44;
  }
  // le drapeau numéroté, dans le coin
  if (d.n && p > 0) {
    g.globalAlpha = Math.min(1, p * 3);
    const fh = 62;
    const fx = RW - L - flagW;
    const fy = top + (icon - fh) / 2;
    g.fillStyle = TONE[d.n].solid;
    g.beginPath();
    g.moveTo(fx, fy);
    g.lineTo(fx + flagW, fy);
    g.lineTo(fx + flagW * 0.78, fy + fh / 2);
    g.lineTo(fx + flagW, fy + fh);
    g.lineTo(fx, fy + fh);
    g.closePath();
    g.fill();
    g.fillStyle = '#0f0f0d';
    g.font = `600 40px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(String(d.n), fx + flagW * 0.4, fy + fh / 2 + 14);
    g.textAlign = 'left';
    g.globalAlpha = 1;
  }
  return { segs, flag: [RW - L - flagW, top + (icon - 62) / 2, flagW, 62] as const };
}

async function paintAtlas(canvas: HTMLCanvasElement, cw: number, ch: number) {
  await fonts;
  const imgs = await Promise.all(W.docs.map((d) => logo(d.tool)));
  const g = ctx2d(canvas);
  W.docs.forEach((d, i) => {
    const x = (i % COLS) * cw;
    const y = Math.floor(i / COLS) * ch;
    g.save();
    g.beginPath();
    g.rect(x, y, cw, ch);
    g.clip();
    g.setTransform(cw / RW, 0, 0, ch / RH, x, y);
    paint(g, d, imgs[i] ?? null, 0);
    g.restore();
  });
}

/* ------------------------------------------------------------------ */
/* Le plan : la tempête, le champ, le logo                              */
/* ------------------------------------------------------------------ */

function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Le logo de Leon, comme dans l'en-tête : viewBox 40, trois traits horizontaux de 4,5 d'épaisseur, tournés de -5°.
const STROKES = [
  [6, 29, 9],
  [7, 35, 20],
  [9, 27, 31],
] as const;
const CAP = 2.25;
// où les sources de chaque scénario sont posées dans le champ (unités de scène, côté droit, là où la caméra regarde)
const SPOTS: [number, number][][] = [
  [
    [2.6, -6.2],
    [7.6, -2.6],
    [4.2, 1.4],
    [9.6, -7.6],
  ],
  [
    [3.2, -2.2],
    [8.6, 0.8],
    [6.2, -8.2],
  ],
  [
    [5.6, -4.6],
    [1.6, 2.4],
    [10.2, -1.2],
  ],
];

function quatXYZ(rx: number, ry: number, rz: number, out: Float32Array, o: number) {
  const c1 = Math.cos(rx / 2),
    s1 = Math.sin(rx / 2);
  const c2 = Math.cos(ry / 2),
    s2 = Math.sin(ry / 2);
  const c3 = Math.cos(rz / 2),
    s3 = Math.sin(rz / 2);
  out[o] = s1 * c2 * c3 + c1 * s2 * s3;
  out[o + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  out[o + 2] = c1 * c2 * s3 + s1 * s2 * c3;
  out[o + 3] = c1 * c2 * c3 - s1 * s2 * s3;
}

function makeLayout(N: number, narrow: boolean) {
  const rnd = prng(7);
  // le champ : une grille à plat, au sol, bien plus large que l'écran
  const cols = Math.round(Math.sqrt(N * (N <= 600 ? 0.3 : narrow ? 1.25 : 1.2)));
  const rows = Math.ceil(N / cols);
  const sx = SW * 1.16;
  const sz = SH * 1.28;
  const field = new Float32Array(N * 2);
  const fq = new Float32Array(N * 4);
  const delay = new Float32Array(N);
  const maxD = Math.hypot(((cols - 1) / 2) * sx, ((rows - 1) / 2) * sz);
  for (let i = 0; i < N; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = r === rows - 1 ? N - r * cols : cols;
    const x = (c - (inRow - 1) / 2) * sx + (rnd() - 0.5) * 0.05;
    const z = (r - (rows - 1) / 2) * sz + (rnd() - 0.5) * 0.05;
    field[i * 2] = x;
    field[i * 2 + 1] = z;
    // à plat (face vers le haut), à peine de travers
    quatXYZ(-Math.PI / 2, 0, 0, fq, i * 4);
    const yaw = (rnd() - 0.5) * 0.07;
    const qx = fq[i * 4]!,
      qw = fq[i * 4 + 3]!;
    const cy = Math.cos(yaw / 2),
      sy = Math.sin(yaw / 2);
    fq[i * 4] = cy * qx;
    fq[i * 4 + 1] = sy * qw;
    fq[i * 4 + 2] = -sy * qx;
    fq[i * 4 + 3] = cy * qw;
    // les feuilles se posent du centre vers les bords
    delay[i] = 0.4 * (Math.hypot(x, z) / maxD) + rnd() * 0.1;
  }
  // les sources : la feuille du champ la plus proche de chaque emplacement
  const used = new Set<number>();
  const src = W.src.map((d) => {
    const [x, z] = SPOTS[d.s]![d.k]!;
    const wx = narrow ? x * 0.36 - 1.4 : x;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < N; i++) {
      if (used.has(i)) continue;
      const dd = (field[i * 2]! - wx) ** 2 + (field[i * 2 + 1]! - z) ** 2;
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    used.add(best);
    return best;
  });

  // le logo : chaque trait est rempli de feuilles (suite R2, régulière sans être une grille), à l'échelle du nombre de
  // feuilles pour qu'elles se recouvrent un peu
  const areas = STROKES.map(([a, b]) => (b - a) * 2 * CAP + Math.PI * CAP * CAP);
  const total = areas[0]! + areas[1]! + areas[2]!;
  const s = Math.sqrt((N * SW * SH) / (2.5 * total));
  const counts = areas.map((a) => Math.round((N * a) / total));
  counts[2] = N - counts[0]! - counts[1]!;
  const lw = 34 * s;
  const lh = 27 * s;
  const lc = new THREE.Vector3(0, lh / 2 + 13, -3); // au-dessus de la portée des ombres de contact (12)
  type Slot = {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
    k: number;
    t: number;
  };
  const slots: Slot[] = [];
  const G = 1.324717957244746;
  const a1 = 1 / G;
  const a2 = 1 / (G * G);
  const th = (-5 * Math.PI) / 180;
  const ct = Math.cos(th);
  const st = Math.sin(th);
  STROKES.forEach(([x0, x1, y], k) => {
    const w = x1 - x0 + 2 * CAP;
    let j = 0;
    let got = 0;
    while (got < counts[k]!) {
      j++;
      const px = x0 - CAP + ((0.5 + a1 * j) % 1) * w;
      const py = y - CAP + ((0.5 + a2 * j) % 1) * 2 * CAP;
      const dx = px < x0 ? px - x0 : px > x1 ? px - x1 : 0;
      const dy = py - y;
      if (dx * dx + dy * dy > (CAP - 0.2) ** 2) continue;
      got++;
      const rx = 20 + (px - 20) * ct - (py - 20) * st;
      const ry = 20 + (px - 20) * st + (py - 20) * ct;
      slots.push({
        x: lc.x + (rx - 20) * s,
        y: lc.y + (20 - ry) * s,
        z: lc.z + (rnd() - 0.5) * 0.9 * s,
        rx: (rnd() - 0.5) * 0.42,
        ry: (rnd() - 0.5) * 0.42,
        rz: (5 * Math.PI) / 180 + (rnd() - 0.5) * 0.26,
        k,
        t: (px - x0 + CAP) / w,
      });
    }
  });
  // du champ au logo : chaque colonne du champ monte vers la même tranche du logo, le fond du champ vers le haut
  const fi = Array.from({ length: N }, (_, i) => i).sort((a, b) => field[a * 2]! - field[b * 2]!);
  const si = slots.map((_, i) => i).sort((a, b) => slots[a]!.x - slots[b]!.x);
  const C = narrow ? 18 : 36;
  const logo = new Float32Array(N * 3);
  const lq = new Float32Array(N * 4);
  const order = new Float32Array(N);
  const stroke = new Float32Array(N);
  for (let c = 0; c < N; c += C) {
    const f = fi.slice(c, c + C).sort((a, b) => field[a * 2 + 1]! - field[b * 2 + 1]!);
    const g = si.slice(c, c + C).sort((a, b) => slots[b]!.y - slots[a]!.y);
    f.forEach((i, j) => {
      const sl = slots[g[j]!]!;
      logo[i * 3] = sl.x;
      logo[i * 3 + 1] = sl.y;
      logo[i * 3 + 2] = sl.z;
      quatXYZ(sl.rx, sl.ry, sl.rz, lq, i * 4);
      stroke[i] = sl.k;
      // le logo se dessine comme dans l'en-tête : le rose, puis le vert, puis le bleu, chacun de gauche à droite
      order[i] = Math.min(1 - FLIGHT, sl.k * 0.2 + sl.t * 0.42 + rnd() * 0.05);
    });
  }

  // la tempête : position, vitesse, angles et vitesse de rotation de chaque feuille
  const sp = new Float32Array(N * 3);
  const sv = new Float32Array(N * 3);
  const sr = new Float32Array(N * 3);
  const ss = new Float32Array(N * 3);
  const seed = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    seed[i * 2] = rnd();
    seed[i * 2 + 1] = rnd();
    sr[i * 3] = rnd() * 6.283;
    sr[i * 3 + 1] = rnd() * 6.283;
    sr[i * 3 + 2] = rnd() * 6.283;
    ss[i * 3] = (rnd() - 0.5) * 1.8;
    ss[i * 3 + 1] = (rnd() - 0.5) * 1.8;
    ss[i * 3 + 2] = (rnd() - 0.5) * 1.8;
  }
  const amin = new Float32Array(N);
  const amax = new Float32Array(N);
  return {
    N,
    cols,
    rows,
    field,
    fq,
    delay,
    src,
    logo,
    lq,
    order,
    stroke,
    lc,
    lw,
    lh,
    sp,
    sv,
    sr,
    ss,
    seed,
    amin,
    amax,
    placed: false,
  };
}

/* ------------------------------------------------------------------ */
/* Le papier : un matériau standard, mat, qui ondule (onBeforeCompile)  */
/* ------------------------------------------------------------------ */

function makePaper(atlas: THREE.Texture) {
  const uniforms = {
    uTime: { value: 0 },
    uFlex: { value: 1 },
    uLogo: { value: 0 },
    uCell: { value: new THREE.Vector2(1 / COLS, 1 / ROWS) },
    uTone0: { value: new THREE.Color(TONE[1].solid) },
    uTone1: { value: new THREE.Color(TONE[2].solid) },
    uTone2: { value: new THREE.Color(TONE[3].solid) },
    uSweep: { value: new THREE.Vector4(-999, 6, 0, 0) },
    uSweepTone: { value: new THREE.Color(TONE[1].solid) },
    uBack: { value: new THREE.Color(W.pal.back) },
  };
  const mat = new THREE.MeshStandardMaterial({
    map: atlas,
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 aCell;
attribute vec4 aData;
attribute vec4 aKeep;
uniform float uTime;
uniform float uFlex;
uniform float uLogo;
uniform vec2 uCell;
uniform vec3 uTone0;
uniform vec3 uTone1;
uniform vec3 uTone2;
varying vec4 vKeep;
varying vec4 vLogo;
varying float vWX;
// la flexion d'une feuille : un pli lent sur la longueur, une petite onde qui court, chacun à sa phase
float flexZ(vec2 q) {
  float u = q.x / ${SW.toFixed(3)};
  float v = q.y / ${SH.toFixed(3)};
  float ph = aData.x * 6.2831853;
  float a = uFlex * aData.y;
  return a * (0.15 * (u * u * 4.0 - 0.33) * sin(uTime * 1.6 + ph)
    + 0.045 * sin(u * 6.0 + v * 2.0 - uTime * 4.0 + ph)
    + 0.05 * (v * v * 4.0 - 0.33) * cos(uTime * 1.25 + ph * 1.7));
}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float fe = 0.02;
float zx = (flexZ(position.xy + vec2(fe, 0.0)) - flexZ(position.xy - vec2(fe, 0.0))) / (2.0 * fe);
float zy = (flexZ(position.xy + vec2(0.0, fe)) - flexZ(position.xy - vec2(0.0, fe))) / (2.0 * fe);
vec3 objectNormal = normalize(vec3(-zx, -zy, 1.0));`,
      )
      .replace(
        '#include <begin_vertex>',
        'vec3 transformed = vec3(position);\ntransformed.z += flexZ(position.xy);',
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvMapUv = aCell + (uv * 0.985 + 0.0075) * uCell;',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
#ifdef USE_INSTANCING
vWX = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).x;
#else
vWX = (modelMatrix * vec4(transformed, 1.0)).x;
#endif
vKeep = aKeep;
float lf = clamp((uLogo - aData.w) / ${FLIGHT.toFixed(3)}, 0.0, 1.0);
vLogo = vec4(aData.z < 0.5 ? uTone0 : (aData.z < 1.5 ? uTone1 : uTone2), smoothstep(0.45, 1.0, lf) * 0.9);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec4 uSweep;
uniform vec3 uSweepTone;
uniform vec3 uBack;
varying vec4 vKeep;
varying vec4 vLogo;
varying float vWX;`,
      )
      .replace(
        '#include <map_fragment>',
        `vec4 sampledDiffuseColor = gl_FrontFacing ? texture2D(map, vMapUv) : vec4(uBack, 1.0);
diffuseColor *= sampledDiffuseColor;
{
  // le passage du surligneur : derrière le bord, la feuille rosit, puis pâlit
  float d = vWX - uSweep.x;
  float passed = 1.0 - smoothstep(-0.35, 0.35, d);
  float amt = passed * exp(min(d, 0.0) / uSweep.y) * uSweep.z;
  vec3 tint = uSweepTone;
  // les sources trouvées gardent la couleur de leur drapeau
  float keep = vKeep.a * passed * uSweep.w;
  if (keep > amt) { tint = vKeep.rgb; amt = keep; }
  if (vLogo.a > amt) { tint = vLogo.rgb; amt = vLogo.a; }
  diffuseColor.rgb *= mix(vec3(1.0), tint, amt);
}`,
      );
  };
  mat.customProgramCacheKey = () => 'p7-paper';
  return { mat, uniforms };
}

/* ------------------------------------------------------------------ */
/* Les feuilles                                                        */
/* ------------------------------------------------------------------ */

type Key = { p: [number, number, number]; l: [number, number, number] };
type HdU = {
  uHp: { value: number };
  uFlagA: { value: number };
  uSeg: { value: THREE.Vector4[] };
  uCum: { value: THREE.Vector2[] };
  uFlag: { value: THREE.Vector4 };
  uSoft: { value: THREE.Color };
  uPaper: { value: THREE.Color };
  uInk: { value: THREE.Color };
};
type Hd = {
  d: Src;
  idx: number;
  mat: THREE.MeshStandardMaterial;
  u: HdU;
  tone: THREE.Color;
  canvas: HTMLCanvasElement | null;
  tex: THREE.CanvasTexture | null;
  on: boolean;
  was: boolean;
  init: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  tp: THREE.Vector3;
  tq: THREE.Quaternion;
  op: number;
};
const JIT: [number, number, number][] = [
  [-6, 4, -0.03],
  [8, -5, 0.025],
  [-4, 6, -0.018],
  [7, -3, 0.03],
];
const WHITE = new THREE.Color('#ffffff');

// la couleur du surligneur posée sur le papier, telle que le canvas la compose
function onPaper(soft: string) {
  const g = ctx2d(document.createElement('canvas'), { willReadFrequently: true });
  g.fillStyle = W.pal.paper;
  g.fillRect(0, 0, 1, 1);
  g.fillStyle = soft;
  g.fillRect(0, 0, 1, 1);
  const [r = 0, gg = 0, b = 0] = g.getImageData(0, 0, 1, 1).data;
  return new THREE.Color().setRGB(r / 255, gg / 255, b / 255, THREE.SRGBColorSpace);
}

// Une source : sa face est peinte une fois, surlignée en entier ; le shader rend au papier la partie que le surligneur
// n'a pas encore atteinte (la part d'encre, lue à la luminance entre le surligneur et l'encre, reposée sur le papier :
// juste en clair, encre foncée, comme en sombre, encre claire) et fait apparaître le drapeau.
// Repeindre la face à chaque pas coûtait une image sur trois pendant la preuve.
function hdMaterial(d: Src) {
  const out = () => new THREE.Vector4(2, 2, 2, 2);
  const u: HdU = {
    uHp: { value: 0 },
    uFlagA: { value: 0 },
    uSeg: { value: [out(), out(), out()] },
    uCum: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
    uFlag: { value: out() },
    uSoft: { value: onPaper(TONE[d.n].soft) },
    uPaper: { value: new THREE.Color(W.pal.paper) },
    uInk: { value: new THREE.Color(W.pal.ink) },
  };
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    transparent: true,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uHp;\nuniform float uFlagA;\nuniform vec4 uSeg[3];\nuniform vec2 uCum[3];\nuniform vec4 uFlag;\nuniform vec3 uSoft;\nuniform vec3 uPaper;\nuniform vec3 uInk;\nbool inRect(vec2 p, vec4 r) { return p.x >= r.x && p.x <= r.y && p.y >= r.z && p.y <= r.w; }\nfloat lum(vec3 v) { return dot(v, vec3(0.2126, 0.7152, 0.0722)); }',
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          vec3 c = sampledDiffuseColor.rgb;
          for (int k = 0; k < 3; k++) {
            vec4 r = uSeg[k];
            if (inRect(vMapUv, r) && uCum[k].x + (vMapUv.x - r.x) / (r.y - r.x) * uCum[k].y > uHp)
              c = mix(uPaper, uInk, clamp((lum(c) - lum(uSoft)) / (lum(uInk) - lum(uSoft)), 0.0, 1.0));
          }
          if (inRect(vMapUv, uFlag)) c = mix(uPaper, c, uFlagA);
          diffuseColor *= vec4(c, sampledDiffuseColor.a);
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'p7-source';
  return { mat, u };
}
const STROKE_TONES = [TONE[1].solid, TONE[2].solid, TONE[3].solid].map((c) => new THREE.Color(c));

function Paper(
  p: Props & {
    dof: { current: DepthOfFieldEffect | null };
    ground: { current: THREE.Group | null };
  },
) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const N = p.count;
  const lay = useMemo(() => makeLayout(N, p.narrow), [N, p.narrow]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hdMesh = useRef<(THREE.Mesh | null)[]>([]);

  const kit = useMemo(() => {
    const cw = p.narrow ? 256 : 384;
    const ch = Math.round(cw * (RH / RW));
    const canvas = document.createElement('canvas');
    canvas.width = cw * COLS;
    canvas.height = ch * ROWS;
    const g = ctx2d(canvas);
    g.fillStyle = W.pal.paper;
    g.fillRect(0, 0, canvas.width, canvas.height);
    const atlas = new THREE.CanvasTexture(canvas);
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    const geo = new THREE.PlaneGeometry(SW, SH, 8, 2);
    const cell = new Float32Array(N * 2);
    const data = new Float32Array(N * 4);
    const rnd = prng(3);
    const srcOf = new Int16Array(N).fill(-1);
    for (const [j, i] of lay.src.entries()) srcOf[i] = j;
    for (let i = 0; i < N; i++) {
      const j = srcOf[i]!;
      const di = j >= 0 ? j : W.src.length + Math.floor(rnd() * (W.docs.length - W.src.length));
      cell[i * 2] = (di % COLS) / COLS;
      cell[i * 2 + 1] = 1 - (Math.floor(di / COLS) + 1) / ROWS;
      data[i * 4] = lay.seed[i * 2]!;
      data[i * 4 + 1] = 0.6 + lay.seed[i * 2 + 1]! * 0.8;
      data[i * 4 + 2] = lay.stroke[i]!;
      data[i * 4 + 3] = lay.order[i]!;
    }
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2));
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4));
    const keep = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    keep.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aKeep', keep);
    const { mat, uniforms } = makePaper(atlas);
    const plane = new THREE.PlaneGeometry(SW, SH);
    const hd: Hd[] = W.src.map((d, j) => ({
      d,
      idx: lay.src[j]!,
      ...hdMaterial(d),
      tone: new THREE.Color(TONE[d.n].solid),
      canvas: null,
      tex: null,
      on: false,
      was: false,
      init: false,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      tp: new THREE.Vector3(),
      tq: new THREE.Quaternion(),
      op: 1,
    }));
    return { canvas, atlas, geo, mat, uniforms, keep, plane, hd, cw, ch, srcOf };
  }, [N, gl, lay, p.narrow]);

  useEffect(
    () => () => {
      kit.atlas.dispose();
      kit.geo.dispose();
      kit.mat.dispose();
      kit.plane.dispose();
      for (const h of kit.hd) {
        h.mat.dispose();
        h.tex?.dispose();
      }
    },
    [kit],
  );

  // l'atlas se dessine une fois la police et les logos prêts ; la page attend ce moment pour montrer la scène
  const ready = useRef({ atlas: false, frames: 0, sent: false });
  useEffect(() => {
    let alive = true;
    paintAtlas(kit.canvas, kit.cw, kit.ch).then(() => {
      if (!alive) return;
      kit.atlas.needsUpdate = true;
      ready.current.atlas = true;
      invalidate();
    });
    return () => {
      alive = false;
    };
  }, [kit, invalidate]);

  // les sources du scénario en cours gardent, après le passage du surligneur, la couleur de leur drapeau
  useEffect(() => {
    const a = kit.keep.array as Float32Array;
    a.fill(0);
    kit.hd.forEach((h) => {
      if (h.d.s !== p.scenario) return;
      a.set([h.tone.r, h.tone.g, h.tone.b, 0.5], h.idx * 4);
    });
    kit.keep.needsUpdate = true;
    invalidate();
  }, [p.scenario, kit, invalidate]);

  // sans animation, la scène ne se redessine qu'à la demande
  useEffect(() => {
    if (!p.reduce) return;
    const a = p.progress.on('change', () => invalidate());
    const b = p.proof.on('change', () => invalidate());
    return () => {
      a();
      b();
    };
  }, [p.reduce, p.progress, p.proof, invalidate]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: sans animation, la scène se redessine quand le drapeau survolé ou l'équipe changent
  useEffect(() => void invalidate(), [p.active, p.scenario, invalidate]);

  // les vues de la caméra : la tempête (à hauteur du titre), le champ vu d'en haut, le logo cadré en entier
  const keys = useMemo(() => {
    const asp = size.width / size.height;
    const n = p.narrow;
    const storm: Key = n
      ? { p: [0, 8.5, 27], l: [0, 8.5, 0] }
      : { p: [0, 8.5, 24], l: [0, 8.5, 0] };
    const field: Key = n
      ? { p: [0, 21, 10.5], l: [0, 0, -1.5] }
      : { p: [0, 19, 15], l: [0, 0, -1] };
    const dh = lay.lh / (n ? 0.36 : 0.5) / (2 * TAN);
    const dw = lay.lw / (n ? 0.84 : 0.6) / (2 * TAN * asp);
    const d = Math.max(dh, dw);
    const up = (n ? 0.05 : 0.08) * 2 * d * TAN; // le logo au-dessus du milieu, la phrase de fin en dessous
    const logo: Key = {
      p: [lay.lc.x, lay.lc.y + 2 - up, lay.lc.z + d],
      l: [lay.lc.x, lay.lc.y - up, lay.lc.z],
    };
    return { storm, field, logo, asp };
  }, [size.width, size.height, p.narrow, lay]);

  const tmp = useMemo(
    () => ({
      camP: new THREE.Vector3(),
      look: new THREE.Vector3(),
      tP: new THREE.Vector3(),
      tL: new THREE.Vector3(),
      init: false,
      ray: new THREE.Vector3(),
      axis: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      rz: new THREE.Quaternion(),
      zAxis: new THREE.Vector3(0, 0, 1),
      iq: new THREE.Quaternion(),
      ip: new THREE.Vector3(),
      t: 0,
      lastKey: -1,
      srcP: new Float32Array(W.src.length * 3),
      srcQ: new Float32Array(W.src.length * 4),
      hidden: new Uint8Array(N),
      hiddenDirty: true,
      fan: 0,
    }),
    [N],
  );

  // place une feuille levée devant la caméra, en pixels d'écran : une grille de deux sur deux à droite sur grand
  // écran, une pile en éventail sur téléphone (seul l'en-tête des premières dépasse, la dernière se lit en entier)
  function fan(
    k: number,
    K: number,
    on: boolean,
    cam: THREE.Camera,
    out: THREE.Vector3,
    q: THREE.Quaternion,
  ) {
    const w = size.width;
    const h = size.height;
    let x: number;
    let y: number;
    let hPx: number;
    if (p.narrow) {
      hPx = Math.min(160, h * 0.205, (w - 48) * (SH / SW));
      const off = hPx * 0.255; // l'en-tête et le drapeau de chaque source, sans le haut de sa citation
      const top = h * 0.235;
      x = w / 2 + JIT[k]![0] * 0.5;
      y = top + hPx / 2 + k * off;
    } else {
      // le conteneur de la page (.s-wrap : 1344 px au plus, marges de 48 px, 24 sous 1100 px) et sa colonne de
      // texte (480 px ou 42 %, story.tsx)
      const cw = Math.min(w - 2 * (w >= 1100 ? 48 : 24), 1344);
      const cx0 = (w - cw) / 2;
      const right = cx0 + cw;
      const gap = 28;
      const wMax = (right - (cx0 + Math.min(480, 0.42 * cw)) - 44 - gap) / 2;
      hPx = Math.min(184, (h - 230) / 2.2, wMax * (SH / SW));
      const wPx = hPx * (SW / SH);
      const left = right - (2 * wPx + gap);
      const rowsN = K > 2 ? 2 : 1;
      const top = (h - (rowsN * hPx + (rowsN - 1) * gap)) / 2 + 6;
      const col = K === 3 && k === 2 ? 0.5 : k % 2;
      x = left + wPx / 2 + col * (wPx + gap) + JIT[k]![0];
      y = top + hPx / 2 + Math.floor(k / 2) * (hPx + gap) + JIT[k]![1];
    }
    const dist = ((SH * h) / (2 * hPx * TAN)) * (on ? 0.86 : 1) - k * 0.02;
    const nx = (x / w) * 2 - 1;
    const ny = 1 - (y / h) * 2;
    out
      .set(nx * dist * TAN * keys.asp, ny * dist * TAN, -dist)
      .applyQuaternion(cam.quaternion)
      .add(cam.position);
    q.copy(cam.quaternion).multiply(
      tmp.rz.setFromAxisAngle(tmp.zAxis, on ? 0 : JIT[k]![2] * (p.narrow ? 0.4 : 1)),
    );
    return dist;
  }

  useFrame((state, delta) => {
    const m = mesh.current;
    if (!m) return;
    const dt = Math.min(delta, 1 / 30);
    const R = p.reduce;
    const P = p.progress.get();
    const S = p.proof.get();
    const calm = R
      ? P >= p.calm[0]
        ? 1
        : 0
      : smooth(clamp01((P - p.calm[0]) / (p.calm[1] - p.calm[0])));
    const lgRaw = R ? (P >= p.logo[0] ? 1 : 0) : clamp01((P - p.logo[0]) / (p.logo[1] - p.logo[0]));
    const logo = lgRaw;
    const back = R ? (P >= p.out[0] ? 1 : 0) : clamp01((P - p.out[0]) / (p.out[1] - p.out[0]));
    const u = kit.uniforms;
    tmp.t += dt;
    u.uTime.value = tmp.t;

    // la caméra : tempête, puis champ, puis logo ; amortie, avec un léger parallaxe au pointeur
    const cam = state.camera as THREE.PerspectiveCamera;
    const ce = R ? calm : ease(calm);
    // la caméra devance les feuilles : elle cadre le logo quand le trait rose se pose
    const le = R ? logo : ease(smooth(clamp01(lgRaw * 2)));
    const K = keys;
    for (let a = 0; a < 3; a++) {
      const sp = K.storm.p[a]! + (K.field.p[a]! - K.storm.p[a]!) * ce;
      const sl = K.storm.l[a]! + (K.field.l[a]! - K.storm.l[a]!) * ce;
      tmp.tP.setComponent(a, sp + (K.logo.p[a]! - sp) * le);
      tmp.tL.setComponent(a, sl + (K.logo.l[a]! - sl) * le);
    }
    if (!R) {
      tmp.tP.x += Math.sin(tmp.t * 0.21) * 0.9 * (1 - ce);
      tmp.tP.y += Math.sin(tmp.t * 0.17 + 1) * 0.45 * (1 - ce);
    }
    const ptr = p.pointer.current;
    if (!R && ptr.on) {
      const amp = 1 + le * 3;
      tmp.tP.x += ptr.x * 0.7 * amp;
      tmp.tP.y += ptr.y * 0.4 * amp;
    }
    if (R || !tmp.init) {
      tmp.camP.copy(tmp.tP);
      tmp.look.copy(tmp.tL);
      tmp.init = true;
    } else {
      tmp.camP.x = THREE.MathUtils.damp(tmp.camP.x, tmp.tP.x, 3.2, dt);
      tmp.camP.y = THREE.MathUtils.damp(tmp.camP.y, tmp.tP.y, 3.2, dt);
      tmp.camP.z = THREE.MathUtils.damp(tmp.camP.z, tmp.tP.z, 3.2, dt);
      tmp.look.x = THREE.MathUtils.damp(tmp.look.x, tmp.tL.x, 3.6, dt);
      tmp.look.y = THREE.MathUtils.damp(tmp.look.y, tmp.tL.y, 3.6, dt);
      tmp.look.z = THREE.MathUtils.damp(tmp.look.z, tmp.tL.z, 3.6, dt);
    }
    cam.position.copy(tmp.camP);
    cam.lookAt(tmp.look);
    cam.updateMatrixWorld();

    // le vent du pointeur : fort dans la tempête, un souffle sur le champ
    const windS = R || !ptr.on ? 0 : 1 - calm;
    const windF = R || !ptr.on ? 0 : calm * (1 - clamp01(logo * 4)) * (S > LIFT ? 0.4 : 1);
    if (windS > 0 || windF > 0)
      tmp.ray.set(ptr.x, ptr.y, 0.5).unproject(cam).sub(cam.position).normalize();
    let gx = 0;
    let gz = 0;
    let gOn = false;
    if (windF > 0 && tmp.ray.y < -0.05) {
      const t = -cam.position.y / tmp.ray.y;
      gx = cam.position.x + tmp.ray.x * t;
      gz = cam.position.z + tmp.ray.z * t;
      gOn = true;
    }

    // l'axe du tourbillon : de la caméra de la tempête vers le titre, à l'écran
    const O = K.storm.p;
    const eye = p.narrow ? { x: 0, y: p.eye.current.y - 0.1 } : p.eye.current;
    tmp.axis.set(eye.x * TAN * K.asp, eye.y * TAN, -1).normalize();
    const A = tmp.axis;
    const sq = p.narrow ? 0.62 : 1.55; // le tourbillon s'étire dans la largeur de l'écran
    const te = p.narrow ? 0.13 : 0.3;
    const to = p.narrow ? 0.22 : 0.74;
    const deep = 17; // au-delà, l'œil ne s'élargit plus : les feuilles lointaines passent derrière le titre
    const simOn = !R && calm < 0.999;
    const spd = 1 - 0.8 * calm;
    const T = tmp.t * 0.3;
    const sp = lay.sp;
    const sv = lay.sv;
    const sr = lay.sr;
    const ss = lay.ss;
    const rnd0 = lay.seed;
    // première image : les feuilles naissent dans le tourbillon
    // trois profondeurs : quelques grandes feuilles floues tout près, une couronne de documents lisibles autour du
    // titre, et la masse au loin, petite, qui passe derrière lui
    if (!lay.placed) {
      const r = prng(19);
      const bands: [number, number, number][] = p.narrow
        ? [
            [3, 3.5, 6.5],
            [0.14, 6.5, 18],
            [1, 18, 44],
          ]
        : [
            [6, 5.5, 8.5],
            [0.12, 8.5, 24],
            [1, 24, 70],
          ];
      for (let i = 0; i < N; i++) {
        const u = r();
        const b = i < bands[0]![0] ? bands[0]! : u < bands[1]![0] ? bands[1]! : bands[2]!;
        const lo = b[1];
        const hi = b[2];
        lay.amin[i] = lo;
        lay.amax[i] = hi;
        if (R) {
          sr[i * 3] = (r() - 0.5) * 1.1;
          sr[i * 3 + 1] = (r() - 0.5) * 1.1;
        }
        const al = Math.cbrt(lo ** 3 + r() * (hi ** 3 - lo ** 3));
        const ang = r() * 6.283;
        const inner = Math.min(al, deep) * te;
        const rad = inner + Math.sqrt(r()) * (al * to - inner);
        sp[i * 3] = O[0] + A.x * al + Math.cos(ang) * rad;
        sp[i * 3 + 1] = O[1] + A.y * al + (Math.sin(ang) * rad) / sq;
        sp[i * 3 + 2] = O[2] + A.z * al;
        if (p.narrow && i < bands[0]![0])
          sp[i * 3 + 1] = Math.min(sp[i * 3 + 1]!, O[1] - (0.35 + 0.4 * r()) * al * TAN);
      }
      lay.placed = true;
    }
    const still = !simOn && (logo <= 0 || logo >= 1) && !gOn && !tmp.hiddenDirty;
    const key = logo >= 1 ? 2 : calm >= 1 ? 1 : 0;
    const arr = m.instanceMatrix.array as Float32Array;
    if (!(still && tmp.lastKey === key)) {
      tmp.lastKey = still ? key : -1;
      tmp.hiddenDirty = false;
      const D = tmp.ray;
      const C = cam.position;
      for (let i = 0; i < N; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        let x = sp[i3]!;
        let y = sp[i3 + 1]!;
        let z = sp[i3 + 2]!;
        let qx = 0;
        let qy = 0;
        let qz = 0;
        let qw = 1;
        if (calm < 1) {
          if (simOn) {
            // le champ de courants : le rotationnel d'un potentiel fait de sinus (donc sans divergence), deux octaves
            const ph = rnd0[i * 2]! * 6.283;
            const cx =
              0.13 * Math.cos(y * 0.13 + T * 1.3) -
              0.21 * Math.cos(z * 0.21 + T * 0.9) +
              0.37 * Math.cos(y * 0.37 + T * 1.7 + 1.3) -
              0.29 * Math.cos(z * 0.29 + T * 1.1 + 2.1);
            const cy =
              0.13 * Math.cos(z * 0.13 + T * 1.1) -
              0.21 * Math.cos(x * 0.21 + T * 0.8) +
              0.37 * Math.cos(z * 0.37 + T * 1.5 + 0.7) -
              0.29 * Math.cos(x * 0.29 + T * 1.3 + 2.9);
            const cz =
              0.13 * Math.cos(x * 0.13 + T * 0.7) -
              0.21 * Math.cos(y * 0.21 + T * 1.2) +
              0.37 * Math.cos(x * 0.37 + T * 1.9 + 4.1) -
              0.29 * Math.cos(y * 0.29 + T * 0.6 + 1.7);
            let fx = cx * 1.5;
            let fy = cy * 0.9;
            let fz = cz * 1.5;
            // le tourbillon autour de l'axe du titre, étiré en ellipse ; l'œil reste calme
            const qxv = x - O[0];
            const qyv = y - O[1];
            const qzv = z - O[2];
            const al = qxv * A.x + qyv * A.y + qzv * A.z;
            const rx = qxv - al * A.x;
            const ry = qyv - al * A.y;
            const rz = qzv - al * A.z;
            const e = Math.sqrt(rx * rx + ry * ry * sq * sq + rz * rz) + 1e-4;
            // plus vite près de l'œil et de la caméra : les profondeurs glissent les unes sur les autres
            const om = (0.12 + 0.04 * Math.sin(ph + T)) * Math.sqrt(12 / Math.max(al, 6));
            // tangente de l'ellipse, dans le plan perpendiculaire à l'axe (l'axe est presque face à la caméra)
            fx += -ry * sq * om * 1.15;
            fy += (rx / sq) * om * 1.15;
            const lo = Math.min(al, deep) * te;
            const hi = al * to;
            if (e < lo) {
              const f = (lo - e) * 2.4;
              fx += (rx / e) * f;
              fy += ((ry * sq) / e) * f;
            } else if (e > hi) {
              const f = (e - hi) * 0.5;
              fx -= (rx / e) * f;
              fy -= ((ry * sq) / e) * f;
            }
            // au téléphone, les grandes feuilles du premier plan restent sous les boutons
            if (p.narrow && i < 3) {
              const top = -(0.3 + 0.3 * rnd0[i * 2 + 1]!) * al * TAN;
              if (qyv > top) fy -= (qyv - top) * 2;
            }
            const a0 = lay.amin[i]!;
            const a1 = lay.amax[i]!;
            if (al < a0) {
              const f = (a0 - al) * 0.9;
              fx += A.x * f;
              fy += A.y * f;
              fz += A.z * f;
            } else if (al > a1) {
              const f = (al - a1) * 0.4;
              fx -= A.x * f;
              fy -= A.y * f;
              fz -= A.z * f;
            }
            // le vent du pointeur : les feuilles s'écartent et tournent autour de lui
            if (windS > 0) {
              const px = x - C.x;
              const py = y - C.y;
              const pz = z - C.z;
              const ad = px * D.x + py * D.y + pz * D.z;
              if (ad > 0) {
                const wx = px - ad * D.x;
                const wy = py - ad * D.y;
                const wz = pz - ad * D.z;
                const d2 = wx * wx + wy * wy + wz * wz;
                const rw = 1.6 + ad * 0.1;
                if (d2 < rw * rw) {
                  const d = Math.sqrt(d2) + 1e-4;
                  const f = (1 - d / rw) ** 2 * windS * dt;
                  sv[i3]! += ((wx / d) * 9 + ((D.y * wz - D.z * wy) / d) * 7) * f;
                  sv[i3 + 1]! += ((wy / d) * 9 + ((D.z * wx - D.x * wz) / d) * 7) * f;
                  sv[i3 + 2]! += ((wz / d) * 9 + ((D.x * wy - D.y * wx) / d) * 7) * f;
                  sr[i3]! += f * 7;
                  sr[i3 + 2]! += f * 5;
                }
              }
            }
            const kk = 1 - Math.exp(-dt * 1.5);
            sv[i3]! += (fx * spd - sv[i3]!) * kk;
            sv[i3 + 1]! += (fy * spd - sv[i3 + 1]!) * kk;
            sv[i3 + 2]! += (fz * spd - sv[i3 + 2]!) * kk;
            x += sv[i3]! * dt;
            y += sv[i3 + 1]! * dt;
            z += sv[i3 + 2]! * dt;
            sp[i3] = x;
            sp[i3 + 1] = y;
            sp[i3 + 2] = z;
            const vel = Math.sqrt(sv[i3]! ** 2 + sv[i3 + 1]! ** 2 + sv[i3 + 2]! ** 2);
            const rr = dt * spd * (0.25 + vel * 0.22);
            sr[i3]! += ss[i3]! * rr;
            sr[i3 + 1]! += ss[i3 + 1]! * rr;
            sr[i3 + 2]! += ss[i3 + 2]! * rr;
          }
          // les angles de la feuille, en quaternion (XYZ)
          const hx = sr[i3]! / 2;
          const hy = sr[i3 + 1]! / 2;
          const hz = sr[i3 + 2]! / 2;
          const c1 = Math.cos(hx),
            s1 = Math.sin(hx);
          const c2 = Math.cos(hy),
            s2 = Math.sin(hy);
          const c3 = Math.cos(hz),
            s3 = Math.sin(hz);
          qx = s1 * c2 * c3 + c1 * s2 * s3;
          qy = c1 * s2 * c3 - s1 * c2 * s3;
          qz = c1 * c2 * s3 + s1 * s2 * c3;
          qw = c1 * c2 * c3 - s1 * s2 * s3;
        }
        // vers le champ : chaque feuille se pose à son tour, du centre vers les bords
        const fx0 = lay.field[i * 2]!;
        const fz0 = lay.field[i * 2 + 1]!;
        const fqx = lay.fq[i4]!,
          fqy = lay.fq[i4 + 1]!,
          fqz = lay.fq[i4 + 2]!,
          fqw = lay.fq[i4 + 3]!;
        let X: number, Y: number, Z: number;
        let big = 1; // dans la tempête, les feuilles sont un peu plus grandes : on y lit des documents
        if (calm >= 1) {
          X = fx0;
          Y = 0.004;
          Z = fz0;
          qx = fqx;
          qy = fqy;
          qz = fqz;
          qw = fqw;
        } else {
          const ci = ease(clamp01((calm - lay.delay[i]!) / 0.5));
          big = 1 + (STORM_SCALE - 1) * (1 - ci);
          X = x + (fx0 - x) * ci;
          Y = y + (0.004 - y) * ci;
          Z = z + (fz0 - z) * ci;
          let dot = qx * fqx + qy * fqy + qz * fqz + qw * fqw;
          const sg = dot < 0 ? -1 : 1;
          qx += (sg * fqx - qx) * ci;
          qy += (sg * fqy - qy) * ci;
          qz += (sg * fqz - qz) * ci;
          qw += (sg * fqw - qw) * ci;
          dot = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
          qx /= dot;
          qy /= dot;
          qz /= dot;
          qw /= dot;
        }
        // un souffle sur le champ, sous le pointeur
        if (gOn) {
          const dx = X - gx;
          const dz = Z - gz;
          const d2 = dx * dx + dz * dz;
          if (d2 < 7) {
            const f = (1 - d2 / 7) ** 2 * windF;
            Y += f * 0.32;
            const tilt = f * 0.3 * (dx > 0 ? 1 : -1);
            // une petite bascule autour de l'axe z
            const s = Math.sin(tilt / 2);
            const c = Math.cos(tilt / 2);
            const nx = c * qx - s * qy;
            const ny = c * qy + s * qx;
            const nz = c * qz + s * qw;
            const nw = c * qw - s * qz;
            qx = nx;
            qy = ny;
            qz = nz;
            qw = nw;
          }
        }
        // vers le logo : la feuille s'envole, passe un peu plus haut, et se range
        if (logo > 0) {
          const li = ease(clamp01((logo - lay.order[i]!) / FLIGHT));
          if (li > 0) {
            X += (lay.logo[i3]! - X) * li;
            Y += (lay.logo[i3 + 1]! - Y) * li + Math.sin(Math.PI * li) * 2.4;
            Z += (lay.logo[i3 + 2]! - Z) * li + Math.sin(Math.PI * li) * 1.5;
            const lqx = lay.lq[i4]!,
              lqy = lay.lq[i4 + 1]!,
              lqz = lay.lq[i4 + 2]!,
              lqw = lay.lq[i4 + 3]!;
            let dot = qx * lqx + qy * lqy + qz * lqz + qw * lqw;
            const sg = dot < 0 ? -1 : 1;
            qx += (sg * lqx - qx) * li;
            qy += (sg * lqy - qy) * li;
            qz += (sg * lqz - qz) * li;
            qw += (sg * lqw - qw) * li;
            dot = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
            qx /= dot;
            qy /= dot;
            qz /= dot;
            qw /= dot;
          }
        }
        const j = kit.srcOf[i]!;
        if (j >= 0) {
          tmp.srcP[j * 3] = X;
          tmp.srcP[j * 3 + 1] = Y;
          tmp.srcP[j * 3 + 2] = Z;
          tmp.srcQ.set([qx, qy, qz, qw], j * 4);
        }
        // la matrice, écrite directement (aucune allocation)
        const sc = tmp.hidden[i] ? 0 : big;
        const x2 = qx + qx,
          y2 = qy + qy,
          z2 = qz + qz;
        const xx = qx * x2,
          xy = qx * y2,
          xz = qx * z2;
        const yy = qy * y2,
          yz = qy * z2,
          zz = qz * z2;
        const wx = qw * x2,
          wy = qw * y2,
          wz = qw * z2;
        const o = i * 16;
        arr[o] = (1 - (yy + zz)) * sc;
        arr[o + 1] = (xy + wz) * sc;
        arr[o + 2] = (xz - wy) * sc;
        arr[o + 3] = 0;
        arr[o + 4] = (xy - wz) * sc;
        arr[o + 5] = (1 - (xx + zz)) * sc;
        arr[o + 6] = (yz + wx) * sc;
        arr[o + 7] = 0;
        arr[o + 8] = (xz + wy) * sc;
        arr[o + 9] = (yz - wx) * sc;
        arr[o + 10] = (1 - (xx + yy)) * sc;
        arr[o + 11] = 0;
        arr[o + 12] = X;
        arr[o + 13] = Y;
        arr[o + 14] = Z;
        arr[o + 15] = 1;
      }
      m.instanceMatrix.needsUpdate = true;
    }

    // les sources en haute définition : levées devant la caméra, ou collées à leur feuille du champ
    const sc = p.scenario;
    const KN = W.kalia.scenarios[sc]!.sources.length;
    let fanD = 0;
    let actD = 0; // la source que montre un drapeau : elle avance, la mise au point la suit
    kit.hd.forEach((h, j) => {
      const mine = h.d.s === sc;
      const lt =
        mine && back < 0.5
          ? R
            ? S >= 1
              ? 1
              : 0
            : clamp01((S - (LIFT + h.d.k * LIFT_STEP)) / LIFT_DUR)
          : 0;
      const lifted = lt > 0;
      h.on = lifted;
      tmp.ip.set(tmp.srcP[j * 3]!, tmp.srcP[j * 3 + 1]!, tmp.srcP[j * 3 + 2]!);
      tmp.iq.set(
        tmp.srcQ[j * 4]!,
        tmp.srcQ[j * 4 + 1]!,
        tmp.srcQ[j * 4 + 2]!,
        tmp.srcQ[j * 4 + 3]!,
      );
      if (lifted) {
        fanD = fan(h.d.k, KN, p.active === h.d.n, cam, h.tp, h.tq);
        if (p.active === h.d.n) actD = fanD;
      } else {
        h.tp.copy(tmp.ip);
        h.tq.copy(tmp.iq);
      }
      if (!h.init || R || (!lifted && !h.was)) {
        h.p.copy(h.tp);
        h.q.copy(h.tq);
        h.v.set(0, 0, 0);
        h.init = true;
      } else {
        // un ressort : souple à l'aller, sec au retour
        const k = lifted ? 60 : 160;
        const z = lifted ? 0.66 : 1;
        h.v.x += ((h.tp.x - h.p.x) * k - h.v.x * 2 * Math.sqrt(k) * z) * dt;
        h.v.y += ((h.tp.y - h.p.y) * k - h.v.y * 2 * Math.sqrt(k) * z) * dt;
        h.v.z += ((h.tp.z - h.p.z) * k - h.v.z * 2 * Math.sqrt(k) * z) * dt;
        h.p.addScaledVector(h.v, dt);
        h.q.slerp(h.tq, 1 - Math.exp(-dt * (lifted ? 6.5 : 14)));
      }
      const away = h.p.distanceToSquared(tmp.ip) > 4e-6 || 1 - Math.abs(h.q.dot(tmp.iq)) > 4e-6;
      const on = lifted || away;
      if (on !== !!tmp.hidden[h.idx]) {
        tmp.hidden[h.idx] = on ? 1 : 0;
        tmp.hiddenDirty = true;
      }
      const node = hdMesh.current[j];
      if (node) {
        node.visible = on || h.was;
        node.position.copy(h.p);
        node.quaternion.copy(h.q);
      }
      h.was = on;
      if (!on) return;
      // la face haute définition, peinte une fois à la première levée ; le surlignage avance dans le shader
      const hp = mine && lifted ? (R ? 1 : clamp01((S - (MARK + h.d.k * 0.045)) / 0.16)) : 0;
      if (!h.canvas) {
        h.canvas = document.createElement('canvas');
        h.canvas.width = RW;
        h.canvas.height = RH;
        const { segs, flag } = paint(ctx2d(h.canvas), h.d, images.get(h.d.tool) ?? null, 1);
        const total = segs.reduce((n, sg) => n + sg.w, 0);
        let at = 0;
        segs.forEach((sg, k) => {
          h.u.uSeg.value[k]!.set(
            (sg.x - 8) / RW,
            (sg.x + sg.w + 8) / RW,
            1 - (sg.y + 16) / RH,
            1 - (sg.y - 32) / RH,
          );
          h.u.uCum.value[k]!.set(at / total, sg.w / total);
          at += sg.w;
        });
        const [fx, fy, fw, fh] = flag;
        h.u.uFlag.value.set(
          (fx - 2) / RW,
          (fx + fw + 2) / RW,
          1 - (fy + fh + 2) / RH,
          1 - (fy - 2) / RH,
        );
        h.tex = new THREE.CanvasTexture(h.canvas);
        h.tex.colorSpace = THREE.SRGBColorSpace;
        h.tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
        h.mat.map = h.tex;
        h.mat.needsUpdate = true;
      }
      h.u.uHp.value = hp;
      h.u.uFlagA.value = Math.min(1, hp * 3);
      // la couleur du drapeau, prise au passage du surligneur, s'efface pendant le vol ; vers le logo, celle du trait
      h.mat.color.copy(WHITE).lerp(h.tone, 0.5 * (1 - smooth(lt)) * (lifted ? 1 : 0));
      if (logo > 0) {
        const lf =
          smooth(clamp01((clamp01((logo - lay.order[h.idx]!) / FLIGHT) - 0.45) / 0.55)) * 0.9;
        h.mat.color.lerp(STROKE_TONES[lay.stroke[h.idx]!]!, lf);
      }
      const dim = mine && p.active && p.active !== h.d.n ? 0.4 : 1;
      h.op = R ? dim : h.op + (dim - h.op) * (1 - Math.exp(-dt * 8));
      h.mat.opacity = h.op;
    });

    // le surligneur de la preuve balaie le champ visible, de gauche à droite
    const sw = clamp01((S - SWEEP[0]) / (SWEEP[1] - SWEEP[0]));
    const span = p.narrow ? 6 : 17;
    const began = S > SWEEP[0] ? 1 : 0;
    u.uSweep.value.set(
      -span + sw * 2 * span,
      p.narrow ? 3 : 6,
      R ? 0 : 0.5 * began * (1 - smooth(clamp01((S - SWEEP[1] + 0.04) / 0.12))),
      began * (1 - clamp01(logo * 4)),
    );
    u.uLogo.value = logo;
    const fog = state.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.near = 24 + 14 * ce + 400 * le;
      fog.far = 100 + 30 * ce + 400 * le;
    }
    if (hemi.current && sun.current) {
      const f = ce * (1 - le);
      hemi.current.intensity = 2.6 - 0.45 * f - 0.15 * le;
      sun.current.intensity = 1.25 - 0.2 * f;
    }
    // les ombres de contact ne servent qu'au champ : dans la tempête, elles grisaient le sol au loin
    const plane = p.ground.current?.children.find((c) => (c as THREE.Mesh).isMesh) as
      | THREE.Mesh
      | undefined;
    if (plane)
      (plane.material as THREE.MeshBasicMaterial).opacity =
        0.3 * smooth(clamp01((calm - 0.55) / 0.4));
    u.uFlex.value = R
      ? 0
      : 1 - calm + calm * 0.05 + Math.sin(Math.PI * lgRaw) * 0.6 + (lgRaw >= 1 ? 0.08 : 0);

    // la mise au point : le cœur de la tempête, le champ, les sources levées, puis le logo
    const dof = p.dof.current;
    if (dof) {
      const liftW = smooth(clamp01((S - LIFT) / 0.12)) * (1 - clamp01(logo * 6));
      let fd = tmp.camP.distanceTo(tmp.look);
      let fr = 7 + calm * 4 + le * 8;
      if (calm < 1) fd = fd * calm + 13 * (1 - calm);
      if (fanD > 0) {
        // la mise au point suit la source montrée, au rythme de son ressort
        tmp.fan = R || !tmp.fan ? actD || fanD : THREE.MathUtils.damp(tmp.fan, actD || fanD, 7, dt);
        fd += (tmp.fan - fd) * liftW;
        fr += (1.6 - fr) * liftW;
      } else tmp.fan = 0;
      dof.cocMaterial.focusDistance = fd;
      dof.cocMaterial.focusRange = fr;
    }

    // la page montre la scène quand l'atlas est dessiné et deux images rendues (en mode « demand » aussi)
    if (ready.current.atlas && !ready.current.sent) {
      if (++ready.current.frames > 2) {
        ready.current.sent = true;
        p.onReady();
      } else invalidate();
    }
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#ffffff', W.pal.hemi, 2.5]} />
      <directionalLight ref={sun} position={[-6, 14, 9]} intensity={1.25} />
      <directionalLight position={[9, 5, 12]} intensity={0.35} />
      <instancedMesh
        ref={mesh}
        args={[kit.geo, kit.mat, N]}
        frustumCulled={false}
        onUpdate={(self) => self.instanceMatrix.setUsage(THREE.DynamicDrawUsage)}
      />
      {kit.hd.map((h, j) => (
        <mesh
          key={h.d.where}
          ref={(node) => {
            hdMesh.current[j] = node;
          }}
          geometry={kit.plane}
          material={h.mat}
          visible={false}
          renderOrder={2}
          onPointerOver={(e) => {
            if (h.d.s !== p.scenario || !h.on) return;
            e.stopPropagation();
            p.onActive(h.d.n);
          }}
          onPointerOut={() => p.active === h.d.n && p.onActive(null)}
        />
      ))}
    </>
  );
}

export default function TempeteScene(p: Props) {
  setWorld(p.kalia, p.dark);
  const dof = useRef<DepthOfFieldEffect | null>(null);
  const ground = useRef<THREE.Group | null>(null);
  const post = !p.narrow;
  return (
    <Canvas
      flat
      dpr={p.narrow ? [1, 2] : [1, 1.75]}
      frameloop={p.reduce ? 'demand' : p.running ? 'always' : 'never'}
      camera={{ fov: FOV, position: [0, 8.5, 24], near: 0.3, far: 400 }}
      gl={{ antialias: !post, stencil: false, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={[W.pal.ground]} />
      <fog attach="fog" args={[W.pal.ground, 24, 100]} />
      <Paper {...p} dof={dof} ground={ground} />
      <ContactShadows
        ref={ground}
        position={[0, -0.01, 0]}
        scale={p.narrow ? [60, 44] : [120, 72]}
        resolution={p.narrow ? 512 : 1024}
        blur={3}
        far={12}
        opacity={W.pal.shade}
        color={W.pal.shadow}
      />
      {post && (
        <EffectComposer multisampling={4} stencilBuffer={false}>
          <N8AO
            halfRes
            quality="performance"
            aoRadius={0.7}
            distanceFalloff={0.8}
            intensity={1.6}
            color={W.pal.ao}
          />
          <DepthOfField
            ref={dof}
            focusDistance={20}
            focusRange={8}
            bokehScale={2.4}
            resolutionScale={0.5}
          />
        </EffectComposer>
      )}
    </Canvas>
  );
}
