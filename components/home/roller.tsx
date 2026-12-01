'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

const ALPHABET = ' 0123456789abcdefghijklmnopqrstuvwxyz-_./:+';

interface RollerProps {
  value: string;
  className?: string;
  step?: number;
  stagger?: number;
  cell?: string;
}

function wheelPath(from: string, to: string): string[] {
  const a = ALPHABET.indexOf(from.toLowerCase());
  const b = ALPHABET.indexOf(to.toLowerCase());
  if (a === -1 || b === -1) return [from, to];
  const distance = (b - a + ALPHABET.length) % ALPHABET.length;
  const ticks = Math.min(Math.max(distance, 2), 6);
  const out = [from];
  for (let i = 1; i < ticks; i++) {
    out.push(ALPHABET[(a + Math.round((distance * i) / ticks)) % ALPHABET.length]);
  }
  out.push(to);
  return out;
}

/** Odometer character-strip counter ported from fumadocs.dev ui/text.tsx (hydration-safe) */
export function Roller({ value, className, step = 42, stagger = 30, cell }: RollerProps) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const [rolling, setRolling] = useState(false);
  const hasPlayedRef = useRef(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || hasPlayedRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !hasPlayedRef.current) {
          hasPlayedRef.current = true;
          setRolling(true);
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const of = (char: string) => (cell && /\d/.test(char) ? cell : undefined);

  if (!rolling) {
    const chars: ReactNode[] = [];
    for (let i = 0; i < value.length; i++) {
      chars.push(
        <span key={i} className={of(value[i])}>
          {value[i]}
        </span>,
      );
    }
    return (
      <span ref={hostRef} className={cn('inline-flex whitespace-pre', className)}>
        {chars}
      </span>
    );
  }

  const from = value.replace(/\d/g, '0');
  const cells: ReactNode[] = [];
  let last = -1;
  let lands = -1;

  for (let i = 0; i < value.length; i++) {
    const was = from[i] ?? ' ';
    const to = value[i] ?? ' ';
    if (was === to) {
      cells.push(
        <span key={i} className={of(to)}>
          {to}
        </span>,
      );
      continue;
    }
    const strip = wheelPath(was, to);
    const ticks = strip.length - 1;
    if (i * stagger + ticks * step >= lands) {
      last = i;
      lands = i * stagger + ticks * step;
    }
    cells.push(
      <span key={i} className={cn('relative inline-block h-lh overflow-hidden', of(to))}>
        <span className="invisible">{to}</span>
        <span
          data-cell={i}
          className="absolute inset-x-0 top-0 text-center"
          style={{
            translate: `0 -${ticks}lh`,
            animation: `lp-roll ${ticks * step}ms steps(${ticks}) ${i * stagger}ms backwards running`,
          }}
        >
          {strip.join('\n')}
        </span>
      </span>,
    );
  }

  return (
    <span ref={hostRef} className={cn('inline-flex whitespace-pre', className)}>
      <span className="sr-only">{value}</span>
      <span
        aria-hidden
        className="inline-flex"
        onAnimationEnd={(event) => {
          if ((event.target as HTMLElement).dataset.cell === String(last)) {
            setRolling(false);
          }
        }}
      >
        {cells}
      </span>
    </span>
  );
}
