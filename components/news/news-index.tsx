'use client';

import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSearchContext } from 'fumadocs-ui/contexts/search';
import {
  ArrowUpRight,
  Clock,
  ExternalLink,
  Filter,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import type { CategorySummary, NewsItem, TagSummary } from '@/lib/news';
import { cn } from '@/lib/cn';

const URL_EVENT = 'fumapulse:url-filter';

function subscribeUrlSearch(listener: () => void) {
  window.addEventListener('popstate', listener);
  window.addEventListener(URL_EVENT, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(URL_EVENT, listener);
  };
}

function getUrlSearchSnapshot() {
  return window.location.search;
}

function getServerUrlSearchSnapshot() {
  return '';
}

/**
 * Isolated Suspense leaf subscribing to Next.js App Router soft navigations
 * (e.g. clicking `<Link href="/news">` while on `/news?category=...`) without
 * bailing out `NewsIndexClient` static SSR HTML.
 */
function UrlSearchSync() {
  const searchParams = useSearchParams();
  const serialized = searchParams.toString();

  useEffect(() => {
    window.dispatchEvent(new Event(URL_EVENT));
  }, [serialized]);

  return null;
}

interface NewsIndexClientProps {
  articles: NewsItem[];
  categories: CategorySummary[];
  tags: TagSummary[];
}

export function NewsIndexClient({ articles, categories, tags }: NewsIndexClientProps) {
  const { setOpenSearch } = useSearchContext();
  const urlSearch = useSyncExternalStore(
    subscribeUrlSearch,
    getUrlSearchSnapshot,
    getServerUrlSearchSnapshot,
  );
  const [query, setQuery] = useState<string>('');

  const { selectedCategory, selectedTag } = useMemo(() => {
    const params = new URLSearchParams(urlSearch);
    const rawCat = params.get('category');
    const rawTag = params.get('tag');
    return {
      selectedCategory:
        rawCat && categories.some((c) => c.name === rawCat) ? rawCat : '全部',
      selectedTag: rawTag && tags.some((t) => t.name === rawTag) ? rawTag : null,
    };
  }, [urlSearch, categories, tags]);

  const syncUrl = (nextCat: string, nextTag: string | null) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (nextCat && nextCat !== '全部') url.searchParams.set('category', nextCat);
    else url.searchParams.delete('category');

    if (nextTag) url.searchParams.set('tag', nextTag);
    else url.searchParams.delete('tag');

    window.history.replaceState(null, '', url.toString());
    window.dispatchEvent(new Event(URL_EVENT));
  };

  const handleCategoryChange = (cat: string) => {
    syncUrl(cat, selectedTag);
  };

  const handleTagToggle = (tag: string) => {
    const next = selectedTag === tag ? null : tag;
    syncUrl(selectedCategory, next);
  };

  const resetFilters = () => {
    setQuery('');
    syncUrl('全部', null);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((item) => {
      if (selectedCategory !== '全部' && item.category !== selectedCategory) return false;
      if (selectedTag && !item.tags.includes(selectedTag)) return false;
      if (q) {
        const haystack =
          `${item.title} ${item.description} ${item.category} ${item.tags.join(' ')} ${item.sourceName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [articles, selectedCategory, selectedTag, query]);

  const isFiltered = selectedCategory !== '全部' || selectedTag !== null || query.trim() !== '';
  const spotlight = !isFiltered ? filtered.find((item) => item.featured) ?? filtered[0] : undefined;
  const gridItems = spotlight ? filtered.filter((item) => item.slug !== spotlight.slug) : filtered;

  const PAGE_SIZE = 12;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedCategory, selectedTag, query]);
  const visibleItems = gridItems.slice(0, visibleCount);
  const latestDate = articles[0]?.date ?? '2026-12-02';

  return (
    <div className="flex flex-col gap-6 pb-8">
      <Suspense fallback={null}>
        <UrlSearchSync />
      </Suspense>
      {/* Editorial Hub Banner */}
      <div className="fp-dot-grid relative overflow-hidden rounded-xl border border-fd-border bg-fd-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-fd-border bg-fd-background px-2.5 py-1 font-mono text-xs text-fd-muted-foreground">
              <span className="size-1.5 shrink-0 rounded-full bg-lp-sun" />
              <span className="whitespace-nowrap">FUMAPULSE ARCHIVE</span>
              <span aria-hidden>·</span>
              <span className="whitespace-nowrap">最新同步 {latestDate}</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-fd-foreground sm:text-3xl">
              前沿 AI 与硬核科技资讯库
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-fd-muted-foreground sm:text-base">
              共收录 {articles.length} 篇深度技术报道，覆盖 {categories.length}{' '}
              大前沿赛道。支持静态分类筛选、标签联动与毫秒级全文检索。
            </p>
          </div>

          <button
            type="button"
            onClick={() => setOpenSearch(true)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-fd-border bg-fd-background px-3.5 text-sm font-medium text-fd-foreground shadow-xs transition-colors hover:bg-fd-accent"
          >
            <Search className="size-4 text-fd-muted-foreground" />
            <span>全局全文搜索</span>
            <kbd className="ms-1 rounded border border-fd-border bg-fd-muted px-1.5 py-0.5 font-mono text-[11px] text-fd-muted-foreground">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Local Instant Filter Input */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[240px] flex-1">
            <Filter className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fd-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="过滤标题、摘要、标签或来源..."
              aria-label="快速过滤当前列表"
              className="h-9 w-full rounded-lg border border-fd-border bg-fd-background ps-9 pe-3 text-sm text-fd-foreground outline-hidden placeholder:text-fd-muted-foreground focus:border-fd-primary"
            />
          </div>
          {isFiltered && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-fd-border bg-fd-background px-3 text-xs font-medium text-fd-foreground transition-colors hover:bg-fd-accent"
            >
              <X className="size-3.5" />
              重置筛选 ({filtered.length}/{articles.length})
            </button>
          )}
        </div>
      </div>

      {/* Interactive Category Tabs */}
      <div className="flex flex-col gap-3">
        <div
          role="tablist"
          aria-label="按分类频道筛选"
          className="flex flex-wrap gap-1.5 border-b border-fd-border pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === '全部'}
            onClick={() => handleCategoryChange('全部')}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
              selectedCategory === '全部'
                ? 'border-fd-primary bg-fd-primary text-fd-primary-foreground'
                : 'border-fd-border bg-fd-card text-fd-foreground hover:bg-fd-accent',
            )}
          >
            <span>全部频道</span>
            <span className="font-mono text-xs opacity-75">{articles.length}</span>
          </button>

          {categories.map((cat) => {
            const active = selectedCategory === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleCategoryChange(cat.name)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
                  active
                    ? 'border-fd-primary bg-fd-primary text-fd-primary-foreground'
                    : 'border-fd-border bg-fd-card text-fd-foreground hover:bg-fd-accent',
                )}
              >
                <span
                  aria-hidden
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: active ? 'currentColor' : cat.meta.accent }}
                />
                <span>{cat.name}</span>
                <span className="font-mono text-xs opacity-75">{cat.count}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Tag Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="me-1 inline-flex items-center gap-1 font-mono text-xs text-fd-muted-foreground">
            <Tag className="size-3.5" />
            热门标签:
          </span>
          {tags.map((t) => {
            const active = selectedTag === t.name;
            return (
              <button
                key={t.name}
                type="button"
                aria-pressed={active}
                onClick={() => handleTagToggle(t.name)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs transition-colors',
                  active
                    ? 'border-fd-primary bg-fd-primary text-fd-primary-foreground'
                    : 'border-fd-border bg-fd-secondary/50 text-fd-muted-foreground hover:border-fd-foreground/30 hover:text-fd-foreground',
                )}
              >
                <span>#{t.name}</span>
                <span className="opacity-65">{t.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Spotlight Featured Story (Default unfiltered view) */}
      {spotlight && (
        <article className="group relative overflow-hidden rounded-xl border border-fd-border bg-fd-card p-6 transition-colors hover:border-fd-primary/60 sm:p-7">
          <div className="mb-3 flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="inline-flex items-center gap-1 rounded-md bg-fd-primary px-2 py-0.5 font-medium text-fd-primary-foreground">
              <Sparkles className="size-3" />
              精选头条
            </span>
            <span className="rounded-md border border-fd-border bg-fd-background px-2 py-0.5 text-fd-foreground">
              {spotlight.category}
            </span>
            <span className="inline-flex items-center gap-1 text-fd-muted-foreground">
              <Clock className="size-3.5" />
              {spotlight.date} · {spotlight.readingTime}
            </span>
          </div>

          <Link
            href={spotlight.url}
            className="block text-xl leading-snug font-semibold tracking-tight text-fd-foreground group-hover:text-fd-primary sm:text-2xl"
          >
            {spotlight.title}
          </Link>

          <p className="mt-2.5 max-w-3xl text-sm leading-relaxed text-fd-muted-foreground sm:text-base">
            {spotlight.description}
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-fd-border pt-4">
            <div className="flex flex-wrap gap-1.5">
              {spotlight.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleTagToggle(tag)}
                  className="cursor-pointer rounded-md border border-fd-border bg-fd-background px-2 py-0.5 font-mono text-xs text-fd-muted-foreground hover:text-fd-foreground"
                >
                  #{tag}
                </button>
              ))}
            </div>
            <Link
              href={spotlight.url}
              className="inline-flex items-center gap-1.5 rounded-lg bg-fd-primary px-3.5 py-1.5 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90"
            >
              阅读完整解析
              <ArrowUpRight className="size-4" />
            </Link>
          </div>
        </article>
      )}

      {/* Article Cards Grid */}
      {gridItems.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleItems.map((article) => (
            <article
              key={article.slug}
              className="group flex flex-col justify-between rounded-xl border border-fd-border bg-fd-card p-5 transition-colors hover:border-fd-primary/50 hover:bg-fd-accent/40"
            >
              <div>
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-fd-muted-foreground">
                  <button
                    type="button"
                    onClick={() => handleCategoryChange(article.category)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-fd-border bg-fd-background px-2 py-0.5 font-medium text-fd-foreground hover:border-fd-primary"
                  >
                    <span className="size-1.5 rounded-full bg-fd-primary" />
                    {article.category}
                  </button>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    {article.date} · {article.readingTime}
                  </span>
                </div>

                <Link
                  href={article.url}
                  className="block text-base leading-snug font-semibold tracking-tight text-fd-foreground group-hover:text-fd-primary sm:text-lg"
                >
                  {article.title}
                </Link>

                <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-fd-muted-foreground">
                  {article.description}
                </p>
              </div>

              <div className="mt-4 flex flex-col gap-3 border-t border-fd-border pt-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {article.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleTagToggle(tag)}
                      className="cursor-pointer rounded border border-fd-border bg-fd-background px-1.5 py-0.5 font-mono text-[11px] text-fd-muted-foreground hover:text-fd-foreground"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <a
                    href={article.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 font-mono text-fd-muted-foreground hover:text-fd-foreground"
                  >
                    <ExternalLink className="size-3" />
                    <span className="max-w-[160px] truncate">{article.sourceName}</span>
                  </a>

                  <Link
                    href={article.url}
                    className="inline-flex items-center gap-1 font-medium text-fd-primary hover:underline"
                  >
                    阅读全文
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-fd-border bg-fd-card/50 px-6 py-12 text-center">
          <p className="text-base font-medium text-fd-foreground">暂无匹配的资讯条目</p>
          <p className="mt-1 text-sm text-fd-muted-foreground">
            可以尝试清除筛选条件，或使用 ⌘K 全文检索正文内容。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="cursor-pointer rounded-lg border border-fd-border bg-fd-background px-3.5 py-1.5 text-sm font-medium text-fd-foreground hover:bg-fd-accent"
            >
              查看全部资讯
            </button>
            <button
              type="button"
              onClick={() => setOpenSearch(true)}
              className="cursor-pointer rounded-lg bg-fd-primary px-3.5 py-1.5 text-sm font-medium text-fd-primary-foreground"
            >
              打开 ⌘K 全文检索
            </button>
          </div>
        </div>
      )}

      {gridItems.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <span className="font-mono text-xs text-fd-muted-foreground">
            已显示 {visibleItems.length} / {gridItems.length} 篇
          </span>
          {visibleCount < gridItems.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="inline-flex h-10 cursor-pointer items-center rounded-lg bg-fd-primary px-4 text-sm font-medium text-fd-primary-foreground hover:opacity-90"
            >
              加载更多（还剩 {gridItems.length - visibleItems.length} 篇）
            </button>
          )}
          {visibleCount > PAGE_SIZE && (
            <button
              type="button"
              onClick={() => setVisibleCount(PAGE_SIZE)}
              className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-fd-border bg-fd-background px-4 text-sm font-medium text-fd-foreground hover:bg-fd-accent"
            >
              收起
            </button>
          )}
        </div>
      )}
    </div>
  );
}
