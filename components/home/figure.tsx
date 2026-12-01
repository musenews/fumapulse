'use client';

import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { registerFigure } from './status-store';
import { Shadow } from './window';

export type TitleRun = string | { term: string };

interface FigureProps extends ComponentProps<'section'> {
  id: string;
  /** Default status bar line while this figure is in view */
  status?: string;
}

/** One sheet of the architectural drawing set: top hairline seam + corner `+` registration marks */
export function Figure({ status, className, children, ...props }: FigureProps) {
  return (
    <section
      {...props}
      ref={registerFigure}
      data-figure=""
      data-status={status}
      className={cn('relative scroll-mt-(--lp-menu-h) border-t border-lp-line', className)}
    >
      <Mark className="left-0 -translate-x-1/2" />
      <Mark className="right-0 translate-x-1/2" />
      {children}
    </section>
  );
}

function Mark({ className }: { className: string }) {
  return (
    <svg
      aria-hidden
      data-mark=""
      viewBox="0 0 11 11"
      className={cn(
        'pointer-events-none absolute top-0 z-10 size-2.75 -translate-y-1/2 text-lp-line-strong max-sheet:hidden',
        className,
      )}
    >
      <path d="M5.5 0v11M0 5.5h11" stroke="currentColor" />
    </svg>
  );
}

/** Fumadocs hardware status plate over a section header: lit sun lamp + pixel label + Bayer shadow */
export function StatusPlate({ children }: { children: ReactNode }) {
  return (
    <span className="relative isolate mb-4 flex h-8 w-fit font-pixel text-pixel font-normal tracking-normal text-lp-ink antialiased">
      <Shadow />
      <span
        aria-hidden
        className="relative flex aspect-square h-full items-center justify-center border border-lp-ink bg-lp-paper"
      >
        <span className="size-2 rounded-full border border-lp-ink bg-lp-sun" />
      </span>
      <span className="relative flex items-center border border-s-0 border-lp-ink bg-lp-paper px-3">
        <span>{children}</span>
      </span>
    </span>
  );
}

export function Terms({ runs }: { runs: readonly TitleRun[] }) {
  const out: ReactNode[] = [];
  for (let idx = 0; idx < runs.length; idx++) {
    const run = runs[idx];
    if (typeof run !== 'string') {
      out.push(
        <span key={`${run.term}-${idx}`} className="font-medium text-lp-orange">
          {run.term}
        </span>,
      );
      continue;
    }
    const lines = run.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) out.push(<br key={`br-${idx}-${i}`} />);
      out.push(<span key={`txt-${idx}-${i}`}>{lines[i]}</span>);
    }
  }
  return <>{out}</>;
}

interface FigureHeaderProps extends Omit<ComponentProps<'h2'>, 'title' | 'children'> {
  lead?: ReactNode;
  title: readonly TitleRun[];
}

export function FigureHeader({ lead, title, className, ...props }: FigureHeaderProps) {
  return (
    <div className={cn('max-w-3xl', className)}>
      {lead}
      <h2
        {...props}
        className="text-[clamp(1.625rem,1rem+2vw,2.5rem)] leading-tight font-light tracking-tight text-balance text-lp-ink"
      >
        <Terms runs={title} />
      </h2>
    </div>
  );
}
