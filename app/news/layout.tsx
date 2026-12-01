import type { ReactNode } from 'react';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { baseOptions, navLinks } from '@/lib/layout.shared';
import { source } from '@/lib/source';

export default function NewsLayout({ children }: { children: ReactNode }) {
  const base = baseOptions();

  return (
    <DocsLayout
      {...base}
      tree={source.getPageTree()}
      links={navLinks.filter((item) => !('url' in item && item.url === '/news'))}
      sidebar={{
        defaultOpenLevel: 2,
        banner: (
          <div className="rounded-lg border border-fd-border bg-fd-card/70 px-3 py-2 text-xs">
            <div className="flex items-center gap-1.5 font-mono font-medium text-fd-foreground">
              <span className="size-1.5 rounded-full bg-lp-sun" />
              <span>HOURLY JULES SYNC</span>
            </div>
            <p className="mt-1 leading-relaxed text-fd-muted-foreground">
              每小时自动追踪全球 AI 与前沿科技突破，点击频道展开历史归档。
            </p>
          </div>
        ),
      }}
    >
      {children}
    </DocsLayout>
  );
}
