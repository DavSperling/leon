import { isInstant } from '@/lib/verre/instant';

type Options = {
  particleCount: number;
  spread: number;
  startVelocity: number;
  origin: { x: number; y: number };
  colors: string[];
};

/**
 * Une poignée de confettis tirés d'un point de la fenêtre, sur un canevas posé par-dessus puis retiré : l'effet de
 * canvas-confetti (mêmes réglages : nombre, ouverture en degrés, vitesse de départ, origine en fraction de la fenêtre),
 * sans la dépendance. Rien sous le mouvement réduit.
 */
export function confetti({ particleCount, spread, startVelocity, origin, colors }: Options): void {
  if (typeof window === 'undefined' || isInstant()) return;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '100',
  });
  const ratio = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * ratio;
  canvas.height = window.innerHeight * ratio;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  ctx.scale(ratio, ratio);

  const up = -Math.PI / 2;
  const parts = Array.from({ length: particleCount }, (_, i) => {
    const angle = up + ((Math.random() - 0.5) * spread * Math.PI) / 180;
    const v = startVelocity * (0.5 + Math.random() * 0.5);
    return {
      x: origin.x * window.innerWidth,
      y: origin.y * window.innerHeight,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v,
      tilt: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.4,
      color: colors[i % colors.length] ?? '#ffd48f',
    };
  });
  const frames = 200;
  let frame = 0;
  const tick = () => {
    frame += 1;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.globalAlpha = Math.max(0, 1 - frame / frames);
    for (const p of parts) {
      p.vx *= 0.9;
      p.vy = p.vy * 0.9 + 3 * 0.3; // le frottement et la pesanteur de canvas-confetti (decay 0,9, gravity 1)
      p.x += p.vx * 0.5;
      p.y += p.vy * 0.5;
      p.tilt += p.spin;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 5, Math.abs(Math.cos(p.tilt)) * 5 + 1, p.tilt, 0, Math.PI * 2);
      ctx.fill();
    }
    if (frame < frames) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}
