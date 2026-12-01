'use client';

import Link from 'next/link';
import { ArrowUpRight, Clock, ExternalLink } from 'lucide-react';
import type { NewsItem } from '@/lib/news';
import { Figure, FigureHeader } from './figure';
import { Roller } from './roller';
import { Shadow, Window } from './window';
import { setStatus } from './status-store';

interface FeaturedDeskProps {
  featured: NewsItem[];
  totalArticles: number;
  totalCategories: number;
  latestDate: string;
}

/**
 * Port of fumadocs.dev Proof section:
 * - Architectural telemetry console (`Machine`) with dark inverted display & rolling odometer counters
 * - Striped desktop `<Window>` cards over Bayer-dithered `<Shadow />` featuring top AI stories
 */
export function FeaturedDesk({
  featured,
  totalArticles,
  totalCategories,
  latestDate,
}: FeaturedDeskProps) {
  const readings = [
    {
      label: '深度前沿报道',
      source: 'content/news/*.mdx',
      value: String(totalArticles).padStart(2, '0'),
    },
    {
      label: '自动采编周期',
      source: 'cron: 0 * * * * (Jules)',
      value: '24/7',
    },
    {
      label: '覆盖前沿赛道',
      source: 'channels · zh-CN',
      value: String(totalCategories).padStart(2, '0'),
    },
  ];

  return (
    <Figure
      id="insights"
      aria-label="专题洞察"
      status={`featured desk · synced ${latestDate}`}
      className="px-(--lp-gutter) py-(--lp-section)"
    >
      {/* Hardware Telemetry Console (direct port of fumadocs.dev proof/stage.tsx Machine) */}
      <div className="flex flex-col">
        <div className="border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <FigureHeader
              title={[
                '拒绝信息噪音，只保留',
                { term: '工程级深度洞察' },
                '。',
              ]}
            />
            <span className="font-mono text-xs text-lp-ink-2">
              LAST SYNC // {latestDate}
            </span>
          </div>

          <div className="mt-6 border border-lp-ink bg-lp-ink text-lp-paper dark:border-lp-line-strong dark:bg-lp-paper dark:text-lp-ink">
            <dl className="grid grid-cols-1 lg:grid-cols-3">
              {readings.map((reading, i) => (
                <div
                  key={reading.label}
                  className={
                    i > 0
                      ? 'flex flex-col gap-2 border-t border-lp-paper/15 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-start lg:justify-start lg:border-s lg:border-t-0 lg:px-5 lg:py-4 dark:border-lp-ink/15'
                      : 'flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-start lg:justify-start lg:px-5 lg:py-4'
                  }
                >
                  <dt className="flex flex-col">
                    <span className="font-pixel text-pixel text-lp-paper/75 antialiased dark:text-lp-ink/75">
                      {reading.label}
                    </span>
                    <span className="font-mono text-xs leading-4 text-lp-paper/50 dark:text-lp-ink/50">
                      {reading.source}
                    </span>
                  </dt>
                  <dd className="font-pixel text-[28px] leading-8 text-lp-sun antialiased sm:text-[46px] sm:leading-12">
                    <Roller
                      value={reading.value}
                      cell="inline-block w-[0.65em] text-center"
                    />
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 truncate font-mono text-[10px] text-lp-ink-2 sm:text-[11px]">
              PIPELINE: GOOGLE JULES → VALIDATE → CLOUDFLARE PAGES
            </span>
            <span className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-lp-ink-2">
              <span>LIVE</span>
              <span aria-hidden className="size-1.5 bg-lp-sun" />
            </span>
          </div>
        </div>
        <span aria-hidden className="mx-6 h-px bg-lp-line" />
      </div>

      {/* Featured AI News Desktop Windows Grid */}
      <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {featured.map((article, idx) => (
          <div
            key={article.slug}
            className="group relative isolate flex min-w-0 flex-col"
            onMouseEnter={() => setStatus(`open ${article.slug}.mdx (${article.category})`)}
          >
            <Shadow />
            <Window
              title={`${article.date} · ${article.category}`}
              actions={
                <span className="relative border border-lp-line-strong bg-lp-paper px-1 font-mono text-[10px] leading-3.5 text-lp-ink">
                  0{idx + 1}
                </span>
              }
              className="flex-1 transition-transform duration-150 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5"
            >
              <div className="flex flex-1 flex-col p-5">
                <div className="mb-3 flex flex-wrap items-center gap-2 font-mono text-xs text-lp-ink-2">
                  <span className="inline-flex items-center gap-1.5 border border-lp-line-strong bg-lp-yellow px-2 py-0.5 font-medium text-lp-on-yellow">
                    <span className="size-1.5 rounded-full bg-lp-on-yellow" />
                    {article.category}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    {article.readingTime}
                  </span>
                </div>

                <Link
                  href={article.url}
                  className="text-lg leading-snug font-semibold tracking-tight text-lp-ink decoration-lp-orange underline-offset-4 group-hover:underline"
                >
                  {article.title}
                </Link>

                <p className="mt-2.5 line-clamp-3 flex-1 text-sm leading-relaxed text-lp-ink-2">
                  {article.description}
                </p>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {article.tags.slice(0, 3).map((tag) => (
                    <Link
                      key={tag}
                      href={`/news?tag=${encodeURIComponent(tag)}`}
                      className="border border-lp-line bg-lp-paper-2 px-1.5 py-0.5 font-mono text-[11px] text-lp-ink-2 transition-none hover:border-lp-line-strong hover:bg-lp-ink hover:text-lp-paper"
                    >
                      #{tag}
                    </Link>
                  ))}
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-lp-line pt-3.5">
                  <a
                    href={article.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 font-mono text-xs text-lp-ink-2 hover:text-lp-ink"
                  >
                    <ExternalLink className="size-3" />
                    <span className="max-w-[140px] truncate">{article.sourceName}</span>
                  </a>
                  <Link
                    href={article.url}
                    className="inline-flex items-center gap-1 border border-lp-line-strong bg-lp-paper px-2.5 py-1 text-xs font-medium text-lp-ink transition-none hover:bg-lp-ink hover:text-lp-paper"
                  >
                    阅读全文
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </div>
              </div>
            </Window>
          </div>
        ))}
      </div>
    </Figure>
  );
}
