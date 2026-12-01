import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { DITHER_MASKS } from './dither';

/** Fumadocs striped title bar pattern: four 1px hairlines, 3px apart */
export const STRIPES =
  'my-auto h-2.75 bg-linear-to-b from-lp-line-strong from-[1px] to-transparent to-[1px] bg-size-[auto_3px]';

interface TitleBarProps {
  title?: ReactNode;
  actions?: ReactNode;
}

export function TitleBar({ title, actions }: TitleBarProps) {
  return (
    <div className="relative flex h-7 shrink-0 items-center gap-1.5 border-b border-lp-line-strong px-1.5">
      <div aria-hidden className={`absolute inset-x-1.5 inset-y-0 ${STRIPES}`} />
      <span aria-hidden className="relative size-3.5 border border-lp-line-strong bg-lp-paper" />
      <span className="relative mx-auto max-w-[78%] truncate bg-lp-paper px-2 font-mono text-xs leading-4 text-lp-ink">
        {title}
      </span>
      {actions ?? (
        <span aria-hidden className="relative size-3.5 border border-lp-line-strong bg-lp-paper" />
      )}
    </div>
  );
}

interface WindowProps extends Omit<ComponentProps<'div'>, 'title'>, TitleBarProps {}

/** Fumadocs architectural desktop window: 1px hairline border + striped TitleBar */
export function Window({ title, actions, children, className, ...props }: WindowProps) {
  return (
    <div
      {...props}
      className={cn('flex flex-col border border-lp-line-strong bg-lp-paper', className)}
    >
      <TitleBar title={title} actions={actions} />
      {children}
    </div>
  );
}

/** Bayer 4x4 dithered drop shadow (3px right, 4px down), place first inside an `isolate` box */
export function Shadow({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 -z-10 translate-x-0.75 translate-y-1 bg-lp-ink-2',
        className,
      )}
      style={{ maskImage: DITHER_MASKS[6] }}
    />
  );
}
