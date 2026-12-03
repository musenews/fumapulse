'use client';

import { useCopyButton } from 'fumadocs-ui/utils/use-copy-button';
import { useSearchContext } from 'fumadocs-ui/contexts/search';
import { Check, ExternalLink, Link2, Search, Sparkles } from 'lucide-react';
import { openLunarAI } from '@/components/ai/lunar-ai-bus';

interface ArticleActionsProps {
  sourceUrl: string;
  sourceName: string;
}

export function ArticleActions({ sourceUrl, sourceName }: ArticleActionsProps) {
  const { setOpenSearch } = useSearchContext();
  const [copied, onCopy] = useCopyButton(async () => {
    await navigator.clipboard.writeText(window.location.href);
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={sourceUrl}
        target="_blank"
        rel="noreferrer noopener"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-fd-border bg-fd-secondary/60 px-2.5 text-xs font-medium text-fd-foreground transition-colors hover:bg-fd-accent"
      >
        <ExternalLink className="size-3.5 text-fd-primary" />
        <span>原文来源：{sourceName}</span>
      </a>

      <button
        type="button"
        onClick={onCopy}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-fd-border bg-fd-background px-2.5 text-xs font-medium text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground"
      >
        {copied ? (
          <>
            <Check className="size-3.5 text-fd-primary" />
            <span>已复制链接</span>
          </>
        ) : (
          <>
            <Link2 className="size-3.5" />
            <span>复制链接</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={() => setOpenSearch(true)}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-fd-border bg-fd-background px-2.5 text-xs font-medium text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground"
      >
        <Search className="size-3.5" />
        <span>检索站内情报</span>
        <kbd className="rounded border border-fd-border bg-fd-muted px-1 font-mono text-[10px]">
          ⌘K
        </kbd>
      </button>
      <button
        type="button"
        onClick={() => openLunarAI({ source: 'article' })}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-fd-border bg-fd-background px-2.5 text-xs font-medium text-fd-foreground transition-colors hover:border-fd-primary hover:bg-fd-accent"
      >
        <Sparkles className="size-3.5 text-fd-primary" />
        <span>问月球小人</span>
        <kbd className="rounded border border-fd-border bg-fd-muted px-1 font-mono text-[10px]">
          ⌘I
        </kbd>
      </button>
    </div>
  );
}
