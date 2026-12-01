'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { onStatus, useActive, useFigures } from './status-store';

/** Fixed 28px bottom architectural status bar ported from fumadocs.dev ui/status-bar.tsx */
export function StatusBar() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 h-(--lp-status-h) border-t border-lp-line-strong bg-lp-paper text-xs font-medium">
      <div className="mx-auto flex h-full max-w-(--lp-max) items-stretch">
        <p
          aria-hidden
          className="flex min-w-0 flex-1 items-center gap-2 ps-(--lp-gutter) pe-(--lp-gutter) font-pixel text-pixel font-normal text-lp-ink tabular-nums antialiased md:pe-3"
        >
          <span className="size-2 shrink-0 rounded-full border border-lp-ink bg-lp-sun" />
          <StatusLine />
        </p>
        <FigureNav />
      </div>
    </div>
  );
}

function StatusLine() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return onStatus((text) => {
      if (el.textContent === text) return;
      el.textContent = text;
      if (reduced || typeof el.animate !== 'function') return;
      try {
        el.animate(
          { translate: ['0', '100%'] },
          { duration: 300, easing: 'steps(12)', pseudoElement: '::after' },
        );
      } catch {
        // Ignore browsers without pseudoElement WAAPI support
      }
    });
  }, []);

  return (
    <span
      ref={ref}
      className="relative truncate after:absolute after:inset-0 after:translate-x-full after:bg-lp-paper motion-safe:after:animate-lp-print"
    >
      system ready · hourly jules sync active
    </span>
  );
}

function FigureNav() {
  const figures = useFigures();
  const active = useActive();

  return (
    <nav aria-label="页面章节" className="flex items-stretch pe-(--lp-gutter) max-md:hidden">
      {figures.map((figure) => (
        <a
          key={figure.id}
          href={`#${figure.id}`}
          aria-current={active === figure.id ? 'location' : undefined}
          className={cn(
            'flex items-center border-s border-lp-line-strong px-2 text-lp-ink transition-none last:border-e hover:bg-lp-ink hover:text-lp-paper lg:px-2.5',
            active === figure.id && 'bg-lp-yellow text-lp-on-yellow',
          )}
        >
          {figure.label}
        </a>
      ))}
    </nav>
  );
}
