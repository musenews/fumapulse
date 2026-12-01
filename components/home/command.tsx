'use client';

import type { ComponentProps, ReactNode } from 'react';
import { Check, Clipboard } from 'lucide-react';
import { useCopyButton } from 'fumadocs-ui/utils/use-copy-button';
import { cn } from '@/lib/cn';
import { setStatus } from './status-store';

interface CommandProps extends ComponentProps<'div'> {
  command: string;
}

/** Sharp hairline-bordered shell command box with copy trigger ported from fumadocs.dev */
export function Command({ command, className, ...props }: CommandProps) {
  const [copied, onCopy] = useCopyButton(async () => {
    await navigator.clipboard.writeText(command);
    setStatus(`copied ${command}`);
  });

  const words: ReactNode[] = [];
  const parts = command.split(' ');
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) words.push(' ');
    words.push(
      <span key={i} className="whitespace-nowrap">
        {parts[i]}
      </span>,
    );
  }

  return (
    <div
      {...props}
      className={cn(
        'flex min-h-11 w-fit max-w-full items-stretch border border-lp-line-strong bg-lp-paper text-lp-ink',
        className,
      )}
    >
      <code className="flex min-w-0 flex-1 items-baseline gap-2 self-center overflow-x-auto px-3 py-2.5 font-mono text-xs leading-5 sm:text-sm">
        <span aria-hidden className="shrink-0 text-lp-ink-2 select-none">
          $
        </span>
        <span className="whitespace-nowrap">{words}</span>
      </code>
      <button
        type="button"
        onClick={onCopy}
        aria-label={copied ? '已复制命令' : `复制 "${command}"`}
        className="flex w-11 shrink-0 cursor-pointer items-center justify-center border-s border-lp-line-strong transition-none hover:bg-lp-ink hover:text-lp-paper focus-visible:bg-lp-ink focus-visible:text-lp-paper focus-visible:outline-hidden"
      >
        {copied ? <Check className="size-4" /> : <Clipboard className="size-4" />}
      </button>
    </div>
  );
}
