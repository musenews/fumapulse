'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Clock, ExternalLink, Layers } from 'lucide-react';
import type { CategorySummary, NewsItem } from '@/lib/news';
import { cn } from '@/lib/cn';
import { Figure, FigureHeader, StatusPlate } from './figure';
import { Shadow, Window } from './window';
import { LAYER_ICONS, type Layer } from './chip';
import { setStatus } from './status-store';

interface ChannelHubProps {
  articles: NewsItem[];
  categories: CategorySummary[];
}

interface StackLayer {
  id: Layer;
  role: string;
  title: string;
  spec: string;
  detail: string;
}

const STACK_LAYERS: readonly StackLayer[] = [
  {
    id: 'content',
    role: '采集层',
    title: 'Hourly Patrol',
    spec: 'cron: 0 * * * * · scrape → dedupe → write',
    detail: '每小时追踪知乎、小红书、虎扑、GitHub Trending 与 Hacker News 高热 AI 与科技议题，回溯一手来源核实后生成合规 MDX。',
  },
  {
    id: 'framework',
    role: '编排层',
    title: 'Validate → Build → Push',
    spec: 'validate-news → next build → main',
    detail: '推送前校验 Frontmatter 并实际运行本地构建，零报错后直推 main 分支，Cloudflare Pages 自动上线。',
  },
  {
    id: 'core',
    role: '引擎层',
    title: 'Fumadocs MDX + Search',
    spec: 'static export · CJK + EN Orama',
    detail: '编译期构建分类文档树与多语言静态检索索引（/api/search），无需后端数据库即可实现毫秒级 Cmd+K 搜索。',
  },
  {
    id: 'ui',
    role: '边缘层',
    title: 'Cloudflare Pages',
    spec: 'output: export → out/ global CDN',
    detail: '主分支合并即时触发全量静态部署，全球 300+ 边缘节点亚 50ms 响应。',
  },
];

/**
 * Port of fumadocs.dev Automate StatusPlate + Parts Stack Panel + Interactive Channel Bento Grid
 */
export function ChannelHub({ articles, categories }: ChannelHubProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('全部');
  const [activeLayer, setActiveLayer] = useState<Layer>('content');

  const filtered =
    selectedCategory === '全部'
      ? articles
      : articles.filter((item) => item.category === selectedCategory);

  const PAGE_SIZE = 10;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const visible = filtered.slice(0, visibleCount);

  const selectCategory = (name: string) => {
    setSelectedCategory(name);
    setVisibleCount(PAGE_SIZE);
  };

  const currentLayer = STACK_LAYERS.find((l) => l.id === activeLayer) ?? STACK_LAYERS[0];

  return (
    <Figure
      id="channels"
      aria-label="前沿频道"
      status="auto-sync active · 6 frontier channels"
      className="px-(--lp-gutter) py-(--lp-section)"
    >
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <FigureHeader
          lead={<StatusPlate>HOURLY AUTO-SYNC</StatusPlate>}
          title={[
            '六大前沿赛道与',
            { term: '全自动采编架构' },
            '。',
          ]}
        />
        <Link
          href="/news"
          className="inline-flex h-10 items-center gap-1.5 border border-lp-line-strong bg-lp-yellow px-4 text-sm font-medium text-lp-on-yellow transition-none hover:bg-lp-ink hover:text-lp-paper"
        >
          进入完整资讯库
          <ArrowUpRight className="size-4" />
        </Link>
      </div>

      {/* Interactive Category Radio Chips (exact fumadocs.dev parts/stage.tsx chip styling) */}
      <div
        role="radiogroup"
        aria-label="按前沿频道筛选"
        className="mb-8 flex flex-wrap gap-1.5"
      >
        <button
          type="button"
          role="radio"
          aria-checked={selectedCategory === '全部'}
          onClick={() => {
            selectCategory('全部');
            setStatus(`filter: 全部频道 (${articles.length} articles)`);
          }}
          className={cn(
            'cursor-pointer border border-lp-line-strong px-2.5 py-1 font-pixel text-xs antialiased transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-orange sm:px-3 sm:py-1.5 sm:text-pixel',
            selectedCategory === '全部'
              ? 'bg-lp-ink text-lp-paper'
              : 'bg-lp-paper text-lp-ink hover:bg-lp-yellow hover:text-lp-on-yellow',
          )}
        >
          全部 ({articles.length})
        </button>

        {categories.map((cat) => {
          const checked = selectedCategory === cat.name;
          return (
            <button
              key={cat.name}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => {
                selectCategory(cat.name);
                setStatus(`filter: ${cat.name} (${cat.count} articles)`);
              }}
              className={cn(
                'cursor-pointer border border-lp-line-strong px-2.5 py-1 font-pixel text-xs antialiased transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-orange sm:px-3 sm:py-1.5 sm:text-pixel',
                checked
                  ? 'bg-lp-ink text-lp-paper'
                  : 'bg-lp-paper text-lp-ink hover:bg-lp-yellow hover:text-lp-on-yellow',
              )}
            >
              {cat.name} ({cat.count})
            </button>
          );
        })}
      </div>

      {/* Main Split: Live Article Bento Grid + Fumadocs "Your stack" 4-Layer Architecture Window */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
        {/* Left: Crisp Hairline Bento Feed */}
        <div className="min-w-0">
        <div className="grid grid-cols-1 gap-px border border-lp-line-strong bg-lp-line-strong sm:grid-cols-2">
          {visible.map((item) => (
            <article
              key={item.slug}
              onMouseEnter={() => setStatus(`read: ${item.title}`)}
              className="group flex min-w-0 flex-col justify-between bg-lp-paper p-4 transition-colors hover:bg-lp-paper-2 sm:p-5"
            >
              <div>
                <div className="mb-2.5 flex items-center justify-between gap-2 font-mono text-[11px] text-lp-ink-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-lp-orange">
                    <span className="size-1.5 bg-lp-sun" />
                    {item.category}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    {item.date} · {item.readingTime}
                  </span>
                </div>

                <Link
                  href={item.url}
                  className="block text-base leading-snug font-semibold tracking-tight text-lp-ink group-hover:text-lp-orange"
                >
                  {item.title}
                </Link>

                <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-lp-ink-2">
                  {item.description}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-lp-line pt-3">
                <div className="flex flex-wrap gap-1">
                  {item.tags.slice(0, 2).map((tag) => (
                    <span
                      key={tag}
                      className="border border-lp-line px-1.5 py-0.5 font-mono text-[10px] text-lp-ink-2"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
                <Link
                  href={item.url}
                  className="inline-flex items-center gap-1 font-mono text-xs font-medium text-lp-ink group-hover:text-lp-orange"
                >
                  阅读
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            </article>
          ))}
        </div>

        {/* Pagination controls for the article grid */}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs text-lp-ink-2">
            已显示 {visible.length} / {filtered.length} 篇
          </span>
          {visibleCount < filtered.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="inline-flex h-10 cursor-pointer items-center border border-lp-line-strong bg-lp-yellow px-4 text-sm font-medium text-lp-on-yellow transition-none hover:bg-lp-ink hover:text-lp-paper"
            >
              加载更多（还剩 {filtered.length - visible.length} 篇）
            </button>
          )}
          {visibleCount > PAGE_SIZE && (
            <button
              type="button"
              onClick={() => setVisibleCount(PAGE_SIZE)}
              className="inline-flex h-10 cursor-pointer items-center border border-lp-line-strong bg-lp-paper px-4 text-sm font-medium text-lp-ink transition-none hover:bg-lp-paper-2"
            >
              收起
            </button>
          )}
          <Link
            href="/news"
            className="font-mono text-xs text-lp-ink underline decoration-lp-line-strong underline-offset-4 hover:text-lp-orange"
          >
            去资讯库搜索全部 →
          </Link>
        </div>
        </div>

        {/* Right: Fumadocs "Your stack" Striped Window with 4 Interactive Layers */}
        <div className="relative isolate self-start">
          <Shadow />
          <Window
            title={
              <span className="inline-flex items-center gap-1.5 font-pixel text-pixel antialiased">
                <Layers className="size-3" />
                Auto-Ops Stack
              </span>
            }
          >
            <div className="divide-y divide-lp-line">
              {STACK_LAYERS.map((layer) => {
                const isSelected = layer.id === activeLayer;
                return (
                  <button
                    key={layer.id}
                    type="button"
                    onClick={() => {
                      setActiveLayer(layer.id);
                      setStatus(`stack://${layer.id} · ${layer.spec}`);
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-none',
                      isSelected
                        ? 'bg-lp-yellow text-lp-on-yellow'
                        : 'bg-lp-paper text-lp-ink hover:bg-lp-paper-2',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'mt-0.5 flex size-7 shrink-0 items-center justify-center border',
                        isSelected
                          ? 'border-lp-on-yellow bg-lp-on-yellow text-lp-yellow'
                          : 'border-lp-line-strong bg-lp-ink text-lp-sun dark:bg-lp-paper dark:text-lp-orange',
                      )}
                    >
                      <svg
                        viewBox="0 0 8 8"
                        shapeRendering="crispEdges"
                        className="size-3 fill-current"
                      >
                        <path d={LAYER_ICONS[layer.id]} />
                      </svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-pixel text-pixel antialiased">{layer.title}</span>
                        <span
                          className={cn(
                            'font-mono text-[11px]',
                            isSelected ? 'text-lp-on-yellow/75' : 'text-lp-ink-2',
                          )}
                        >
                          {layer.role}
                        </span>
                      </span>
                      <span
                        className={cn(
                          'mt-0.5 block truncate font-mono text-[11px]',
                          isSelected ? 'text-lp-on-yellow/80' : 'text-lp-ink-2',
                        )}
                      >
                        {layer.spec}
                      </span>
                    </span>
                  </button>
                );
              })}

              <div className="bg-lp-paper-2 p-4">
                <p className="font-mono text-[11px] uppercase text-lp-orange">
                  LAYER DETAIL // {currentLayer.role}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-lp-ink-2">
                  {currentLayer.detail}
                </p>
                <Link
                  href="/news"
                  className="mt-3 inline-flex items-center gap-1 font-mono text-xs font-medium text-lp-ink underline decoration-lp-line-strong underline-offset-4 hover:text-lp-orange"
                >
                  <ExternalLink className="size-3" />
                  查看实时归档索引
                </Link>
              </div>
            </div>
          </Window>
        </div>
      </div>
    </Figure>
  );
}
