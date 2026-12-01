import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from 'fumadocs-ui/layouts/docs/page';
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Tag,
} from 'lucide-react';
import {
  CATEGORY_META,
  getAllNews,
  getAllTags,
  getCategories,
  getNewsBySlug,
  getNewsNeighbours,
  getRelatedNews,
} from '@/lib/news';
import { source } from '@/lib/source';
import { getMDXComponents } from '@/mdx-components';
import { NewsIndexClient } from '@/components/news/news-index';
import { ArticleActions } from '@/components/news/article-actions';

export const revalidate = false;

interface NewsPageProps {
  params: Promise<{ slug?: string[] }>;
}

export default async function NewsSlugPage({ params }: NewsPageProps) {
  const { slug } = await params;

  // Route: /news (Filterable News Hub Index)
  if (!slug || slug.length === 0) {
    const articles = getAllNews();
    const categories = getCategories();
    const tags = getAllTags();

    return (
      <DocsPage
        full
        tableOfContent={{ enabled: false }}
        tableOfContentPopover={{ enabled: false }}
        breadcrumb={{ enabled: false }}
        footer={{ enabled: false }}
      >
        <NewsIndexClient articles={articles} categories={categories} tags={tags} />
      </DocsPage>
    );
  }

  // Route: /news/[slug] (Fumadocs Article Reader)
  const page = getNewsBySlug(slug);
  if (!page) notFound();

  const Mdx = page.data.body;
  const slugKey = page.slugs.join('/');
  const categoryMeta = CATEGORY_META[page.data.category];
  const { previous, next } = getNewsNeighbours(slugKey);
  const related = getRelatedNews(slugKey, 3);

  return (
    <DocsPage
      toc={page.data.toc}
      tableOfContent={{ style: 'clerk' }}
      breadcrumb={{ enabled: false }}
      footer={{ enabled: false }}
    >
      {/* Top Back Navigation & Category Meta Strip */}
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
        <Link
          href="/news"
          className="inline-flex items-center gap-1.5 text-fd-muted-foreground transition-colors hover:text-fd-foreground"
        >
          <ArrowLeft className="size-3.5" />
          <span>全部前沿资讯</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2 font-mono text-fd-muted-foreground">
          <Link
            href={`/news?category=${encodeURIComponent(page.data.category)}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-fd-border bg-fd-card px-2 py-0.5 font-medium text-fd-foreground transition-colors hover:border-fd-primary"
          >
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: categoryMeta?.accent ?? 'var(--color-fd-primary)' }}
            />
            <span>{page.data.category}</span>
            {categoryMeta?.enLabel && (
              <span className="hidden text-[10px] text-fd-muted-foreground sm:inline">
                / {categoryMeta.enLabel}
              </span>
            )}
          </Link>
          <span className="inline-flex items-center gap-1">
            <Calendar className="size-3.5" />
            {page.data.date}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" />
            {page.data.readingTime}
          </span>
        </div>
      </div>

      {/* Article Title & Lead Summary */}
      <DocsTitle className="text-2xl leading-snug tracking-tight sm:text-3xl">
        {page.data.title}
      </DocsTitle>
      <DocsDescription className="mb-3 text-sm leading-relaxed sm:text-base">
        {page.data.description}
      </DocsDescription>

      {/* Tags & Source Action Bar */}
      <div className="mb-6 flex flex-col gap-3 border-y border-fd-border py-4">
        <ArticleActions
          sourceUrl={page.data.sourceUrl}
          sourceName={page.data.sourceName}
        />

        {page.data.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Tag className="size-3.5 text-fd-muted-foreground" />
            {page.data.tags.map((tag) => (
              <Link
                key={tag}
                href={`/news?tag=${encodeURIComponent(tag)}`}
                className="rounded-md border border-fd-border bg-fd-card px-2 py-0.5 font-mono text-xs text-fd-muted-foreground transition-colors hover:border-fd-primary hover:text-fd-foreground"
              >
                #{tag}
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* MDX Body with Full Fumadocs Components (Callout, Tabs, Steps, Cards, Shiki Code) */}
      <DocsBody className="min-w-0">
        <Mdx components={getMDXComponents()} />
      </DocsBody>

      {/* Chronological Previous / Next Navigation */}
      {(previous || next) && (
        <nav
          aria-label="上下篇资讯导航"
          className="mt-10 grid grid-cols-1 gap-3 border-t border-fd-border pt-6 sm:grid-cols-2"
        >
          {previous ? (
            <Link
              href={previous.url}
              className="group flex flex-col gap-1 rounded-xl border border-fd-border bg-fd-card p-4 transition-colors hover:border-fd-primary/60 hover:bg-fd-accent/40"
            >
              <span className="inline-flex items-center gap-1 font-mono text-xs text-fd-muted-foreground">
                <ChevronLeft className="size-3.5" />
                较新一篇 · {previous.date}
              </span>
              <span className="line-clamp-2 text-sm font-semibold text-fd-foreground group-hover:text-fd-primary">
                {previous.title}
              </span>
            </Link>
          ) : (
            <div className="hidden sm:block" />
          )}

          {next && (
            <Link
              href={next.url}
              className="group flex flex-col items-end gap-1 rounded-xl border border-fd-border bg-fd-card p-4 text-right transition-colors hover:border-fd-primary/60 hover:bg-fd-accent/40"
            >
              <span className="inline-flex items-center gap-1 font-mono text-xs text-fd-muted-foreground">
                {next.date} · 较早一篇
                <ChevronRight className="size-3.5" />
              </span>
              <span className="line-clamp-2 text-sm font-semibold text-fd-foreground group-hover:text-fd-primary">
                {next.title}
              </span>
            </Link>
          )}
        </nav>
      )}

      {/* Related Frontier Articles */}
      {related.length > 0 && (
        <section className="mt-8 border-t border-fd-border pt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-tight text-fd-foreground">
              相关前沿推荐
            </h2>
            <Link
              href="/news"
              className="inline-flex items-center gap-1 font-mono text-xs text-fd-muted-foreground hover:text-fd-primary"
            >
              查看全部
              <ArrowUpRight className="size-3" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {related.map((item) => (
              <Link
                key={item.slug}
                href={item.url}
                className="group flex flex-col justify-between rounded-xl border border-fd-border bg-fd-card p-3.5 transition-colors hover:border-fd-primary/50 hover:bg-fd-accent/40"
              >
                <div>
                  <span className="font-mono text-[11px] text-fd-primary">
                    {item.category}
                  </span>
                  <p className="mt-1 line-clamp-2 text-sm font-medium text-fd-foreground group-hover:text-fd-primary">
                    {item.title}
                  </p>
                </div>
                <span className="mt-2.5 font-mono text-[11px] text-fd-muted-foreground">
                  {item.date} · {item.readingTime}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </DocsPage>
  );
}

export function generateStaticParams() {
  return [{ slug: [] }, ...source.generateParams()];
}

export async function generateMetadata({ params }: NewsPageProps): Promise<Metadata> {
  const { slug } = await params;

  if (!slug || slug.length === 0) {
    return {
      title: '全部前沿资讯',
      description:
        '按基础模型、AI 基础设施、具身智能、开源生态、前沿科研与芯片与算力频道筛选 FumaPulse 深度资讯。',
    };
  }

  const page = getNewsBySlug(slug);
  if (!page) {
    return { title: '未找到资讯' };
  }

  return {
    title: page.data.title,
    description: page.data.description,
    keywords: [page.data.category, ...page.data.tags],
  };
}
