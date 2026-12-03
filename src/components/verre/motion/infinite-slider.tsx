'use client';

import { animate, motion, useMotionValue } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/verre/cn';

export type InfiniteSliderProps = {
  children: React.ReactNode;
  gap?: number;
  speed?: number;
  className?: string;
};

/** Une bande qui défile sans fin, ses enfants deux fois (motion-primitives, MIT ; la mesure par ResizeObserver). */
export function InfiniteSlider({
  children,
  gap = 16,
  speed = 100,
  className,
}: InfiniteSliderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const translation = useMotionValue(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const to = -(width + gap) / 2;
    const controls = animate(translation, [0, to], {
      ease: 'linear',
      duration: Math.abs(to) / speed,
      repeat: Infinity,
      repeatType: 'loop',
      repeatDelay: 0,
      onRepeat: () => translation.set(0),
    });
    return controls.stop;
  }, [translation, speed, width, gap]);

  return (
    <div className={cn('overflow-hidden', className)}>
      <motion.div
        className="flex w-max"
        style={{ x: translation, gap: `${gap}px`, flexDirection: 'row' }}
        ref={ref}
      >
        {children}
        {children}
      </motion.div>
    </div>
  );
}
