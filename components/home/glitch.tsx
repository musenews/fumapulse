'use client';

import { useCallback, useEffect, useRef } from 'react';

const SLICE_CLASS =
  'pointer-events-none invisible absolute inset-y-0 -inset-x-[0.08em] bg-lp-paper px-[0.08em]';

function frame(top: number, bottom: number, shift: number, inverted = false): Keyframe {
  return {
    visibility: 'visible',
    clipPath: `inset(${top}% 0 ${bottom}% 0)`,
    transform: `translateX(${shift}em)`,
    backgroundColor: inverted ? 'var(--lp-ink)' : 'var(--lp-paper)',
    color: inverted ? 'var(--lp-paper)' : 'var(--lp-ink)',
    easing: 'step-end',
  };
}

const KEYFRAMES: Keyframe[][] = [
  [frame(14, 58, 0.06), frame(46, 38, -0.09, true), frame(70, 10, 0.07), { visibility: 'hidden' }],
  [frame(62, 20, -0.05), frame(20, 70, 0.04), frame(0, 100, 0), { visibility: 'hidden' }],
];

/** Slice-offset mechanical glitch highlight ported from fumadocs.dev hero/glitch.tsx */
export function Glitch({ children }: { children: string }) {
  const rootRef = useRef<HTMLSpanElement>(null);

  const trigger = useCallback(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layers = root.querySelectorAll<HTMLSpanElement>('[data-glitch-layer]');
    layers.forEach((layer, idx) => {
      if (KEYFRAMES[idx]) {
        layer.animate(KEYFRAMES[idx], { duration: 180 });
      }
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(trigger, 680);
    return () => window.clearTimeout(timer);
  }, [trigger]);

  return (
    <span ref={rootRef} onMouseEnter={trigger} className="relative inline-block">
      {children}
      <span aria-hidden data-glitch-layer="" className={SLICE_CLASS}>
        {children}
      </span>
      <span aria-hidden data-glitch-layer="" className={SLICE_CLASS}>
        {children}
      </span>
    </span>
  );
}
