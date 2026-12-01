'use client';

import { type ReactNode, useEffect, useRef } from 'react';
import { createStart } from './engine';

/**
 * Direct port of fumadocs.dev sections/start/stage.tsx:
 * Pinned 230svh sticky WebGL2 stage where the camera starts inside the curved 3D CRT glass
 * watching the animated terminal session, then smoothly pulls out on scroll to reveal the
 * full 3D retro computer, mountain ridges, cast shadow, rising moon, and CTA column.
 */
export function StartStage({ children }: { children: ReactNode }) {
  const pinRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const pin = pinRef.current;
    if (!pin) return;

    let destroy: (() => void) | undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[entries.length - 1]?.isIntersecting) return;
        io.disconnect();
        destroy = createStart(pin);
      },
      { rootMargin: '100% 0px' },
    );
    io.observe(pin);

    return () => {
      io.disconnect();
      destroy?.();
    };
  }, []);

  return (
    <div ref={pinRef} className="relative md:h-[230svh] md:motion-reduce:h-auto">
      <div
        data-stage=""
        className="relative flex flex-col bg-lp-paper md:sticky md:top-(--lp-menu-h) md:min-h-[calc(100svh-var(--lp-menu-h)-var(--lp-status-h))]"
      >
        <canvas aria-hidden className="absolute inset-0 size-full" />
        <div className="relative grid flex-1 gap-8 px-(--lp-gutter) pt-10 pb-12 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:gap-8 md:pt-[10svh] md:pb-[14svh]">
          <div data-slot="" aria-hidden className="aspect-4/3 min-h-[250px] md:aspect-auto md:min-h-0" />
          {/* Hidden while camera is zoomed inside the CRT glass, never hidden when focused */}
          <div
            data-cta=""
            className="relative flex min-w-0 flex-col justify-center gap-6 transition-opacity duration-250 data-hidden:not-focus-within:pointer-events-none data-hidden:not-focus-within:opacity-0 data-hidden:not-focus-within:transition-none"
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
