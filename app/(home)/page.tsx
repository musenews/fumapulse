import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { getAllNews, getCategories, getFeaturedNews } from '@/lib/news';
import { Command } from '@/components/home/command';
import { Figure } from '@/components/home/figure';
import { Glitch } from '@/components/home/glitch';
import { HeroStage } from '@/components/home/hero-stage';
import { FeaturedDesk } from '@/components/home/featured-desk';
import { FreebieStrip } from '@/components/home/freebie-strip';
import { MdxPress } from '@/components/home/mdx-press';
import { ChannelHub } from '@/components/home/channel-hub';
import { StartSection } from '@/components/home/start-section';
import { SearchTriggerButton } from '@/components/home/search-button';

const INVERT =
  'transition-none hover:bg-lp-ink hover:text-lp-paper focus-visible:bg-lp-ink focus-visible:text-lp-paper focus-visible:outline-hidden';

export default function HomePage() {
  const articles = getAllNews();
  const featured = getFeaturedNews(3);
  const categories = getCategories();
  const latestDate = articles[0]?.date ?? '2026-12-02';

  return (
    <>
      {/* Figure 1: Hero Section — faithful port of fumadocs.dev sections/hero/index.tsx */}
      <Figure
        id="fumapulse"
        aria-label="FumaPulse"
        status={`ready · ${articles.length} verified briefings · synced ${latestDate}`}
        className="grid min-h-[calc(100svh-var(--lp-menu-h))] grid-rows-[auto_1fr_auto] gap-x-10 border-t-0 px-(--lp-gutter) pb-(--lp-status-h) @container lg:grid-cols-2 lg:grid-rows-[1fr_auto]"
      >
        <div className="min-w-0 py-8 lg:self-center lg:py-12">
          <div className="mb-5 inline-flex items-center gap-2 border border-lp-line-strong bg-lp-paper-2 px-2.5 py-1 font-mono text-xs text-lp-ink">
            <span className="size-2 rounded-full bg-lp-sun" />
            <span>AI &amp; FRONTIER TECH DISPATCH</span>
            <span className="text-lp-ink-2">· {latestDate}</span>
          </div>

          <h1 className="text-[clamp(2.25rem,5.4vw,4.35rem)] leading-[1.12] font-light tracking-tight text-lp-ink">
            追踪{' '}
            <span className="font-medium text-lp-orange">
              <Glitch>前沿 AI 脉搏</Glitch>
            </span>
            ，<br />
            每小时自动演进。
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-lp-ink-2 sm:text-lg">
            聚合知乎、小红书、虎扑与 GitHub 社区高赞热议的真实 AI 与科技情报。每小时自动追踪、去重并生成 Fumadocs 级深度长文，经 Cloudflare Pages 全球静态分发。
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/news"
              className={`inline-flex h-11 items-center justify-center border border-lp-line-strong bg-lp-yellow px-5 font-medium text-lp-on-yellow max-sm:w-full ${INVERT}`}
            >
              开始阅读前沿资讯
            </Link>
            <Command command="curl -s /api/search | jq ." className="max-sm:w-full" />
            <SearchTriggerButton
              shortcut
              className={`inline-flex h-11 items-center gap-1 whitespace-nowrap px-2.5 font-medium text-lp-ink underline decoration-lp-line-strong underline-offset-4 ${INVERT}`}
            >
              全文检索
              <ArrowUpRight aria-hidden className="size-4 shrink-0" />
            </SearchTriggerButton>
          </div>

          <p className="mt-6 text-sm leading-relaxed text-lp-ink-2">
            覆盖频道{' '}
            {categories.map((cat, i) => (
              <span key={cat.name}>
                {i > 0 && <> ·&nbsp;</>}
                <Link
                  href={`/news?category=${encodeURIComponent(cat.name)}`}
                  className={`whitespace-nowrap text-lp-ink ${INVERT}`}
                >
                  {cat.name}
                </Link>
              </span>
            ))}
          </p>
        </div>

        {/* Right: Bayer-8x8 Dithered Interactive Lunar Stage & Orbiting Category Satellites */}
        <HeroStage />

        {/* Bottom Horizon Precision Tick Ruler (exact port of fumadocs.dev hero/index.tsx) */}
        <div
          aria-hidden
          className="relative col-span-full -mx-(--lp-gutter) h-10 border-t border-lp-line-strong"
        >
          <div className="h-1.5 bg-[repeating-linear-gradient(to_right,var(--lp-line-strong)_0_1px,transparent_1px_24px)] bg-position-(--lp-gutter)" />
          <div className="absolute inset-x-0 top-0 h-2.5 bg-[repeating-linear-gradient(to_right,var(--lp-line-strong)_0_1px,transparent_1px_240px)] bg-position-(--lp-gutter)" />
        </div>
      </Figure>

      {/* Figure 2: Telemetry Console + Featured News Desktop Windows */}
      <FeaturedDesk
        featured={featured}
        totalArticles={articles.length}
        totalCategories={categories.length}
        latestDate={latestDate}
      />

      {/* Figure 2.5: Freebie Radar Picks */}
      <FreebieStrip />

      {/* Figure 3: Interactive Riveted MDX Press Showcase */}
      <MdxPress article={featured[0]} />

      {/* Figure 4: Filterable Channel Bento Grid + Auto-Ops Stack Window */}
      <ChannelHub articles={articles} categories={categories} />

      {/* Figure 5: Closing CTA + Falling-Glyph Interactive FumaPulse Wordmark Footer */}
      <StartSection />
    </>
  );
}
