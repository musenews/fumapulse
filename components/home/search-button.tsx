'use client';

import type { ReactNode } from 'react';
import { useSearchContext } from 'fumadocs-ui/contexts/search';
import { Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { setStatus } from './status-store';

interface SearchTriggerButtonProps {
  className?: string;
  children?: ReactNode;
  shortcut?: boolean;
}

export function SearchTriggerButton({
  className,
  children = 'Cmd+K 全文检索',
  shortcut = false,
}: SearchTriggerButtonProps) {
  const { setOpenSearch } = useSearchContext();

  return (
    <button
      type="button"
      onClick={() => {
        setStatus('opening static search index (/api/search)');
        setOpenSearch(true);
      }}
      className={cn(
        'inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap transition-none',
        className,
      )}
    >
      <Search className="size-4 shrink-0" aria-hidden />
      <span className="inline-flex items-center gap-1 whitespace-nowrap">{children}</span>
      {shortcut && (
        <kbd className="ms-1 hidden shrink-0 border border-current/35 px-1.5 py-0.5 font-mono text-[11px] leading-none opacity-75 sm:inline-block">
          ⌘K
        </kbd>
      )}
    </button>
  );
}
