import { cubicBezier } from 'motion/react';

/** Direct port of fumadocs.dev app/[lang]/(landing)/lib/motion.ts */

export const BEAT = 500;
export const TICK = BEAT / 4;

export const easeOut = cubicBezier(0.16, 1, 0.3, 1);
export const easeInOut = cubicBezier(0.65, 0, 0.35, 1);

export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(a: number, b: number, t: number): number {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rectIn(el: Element, origin: DOMRect): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
}

export function steer(el: Element): () => void {
  const animation = el.animate(
    { transform: ['none', 'none'], opacity: [0, 0] },
    { duration: 1, composite: 'add' },
  );
  animation.pause();
  return () => animation.cancel();
}
