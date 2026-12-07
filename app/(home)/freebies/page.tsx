import type { Metadata } from 'next';
import { ArrowUpRight, Gift } from 'lucide-react';
import {
  FREEBIES,
  expiryLabel,
  generatedLabel,
  groupFreebies,
  obtainLabel,
  relativeDay,
  type FreebieItem,
} from '@/lib/freebies';

export const metadata: Metadata = {
  title: '羊毛雷达 · 真福利精选',
  description:
    '全网福利聚合雷达：限免游戏、免费云与算力、API 额度、软件授权与抽奖活动，经 AI 二审过滤假福利，只留真能领到的。',
};

function QualityStars({ quality }: { quality: number }) {
  return (
    <span aria-label={`质量 ${quality} / 5`} className="font-mono text-xs text-lp-sun">
      {'★'.repeat(quality)}
      <span className="text-lp-ink-2/40">{'★'.repeat(Math.max(0, 5 - quality))}</span>
    </span>
  );
}

function FreebieRow({ item }: { item: FreebieItem }) {
  const blurb = item.reason || item.summary;
  const expiry = expiryLabel(item.expires_at);
  const day = relativeDay(item.created_at);
  return (
    <li className="border-b border-lp-line py-4 last:border-b-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="group inline-flex items-baseline gap-1 font-medium text-lp-ink underline decoration-lp-line-strong underline-offset-4 hover:text-lp-orange"
        >
          {item.title}
          <ArrowUpRight aria-hidden className="size-3.5 shrink-0 translate-y-0.5" />
        </a>
        <span className="border border-lp-line-strong bg-lp-paper px-1.5 py-0.5 font-mono text-[11px] text-lp-ink">
          {obtainLabel(item.obtain)}
        </span>
        {expiry && <span className="font-mono text-[11px] text-lp-orange">{expiry}</span>}
        {item.quality != null && <QualityStars quality={item.quality} />}
      </div>
      {blurb && <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-lp-ink-2">{blurb}</p>}
      <p className="mt-1.5 font-mono text-xs text-lp-ink-2">
        {item.source}
        {day && <> · {day}</>}
      </p>
    </li>
  );
}

export default function FreebiesPage() {
  const groups = groupFreebies(FREEBIES);

  return (
    <main className="px-(--lp-gutter) py-(--lp-section)">
      <div className="mx-auto flex max-w-5xl flex-col gap-8">
        <header>
          <p className="font-mono text-xs text-lp-ink-2">
            FREEBIE RADAR · 数据更新于 {generatedLabel()}
          </p>
          <h1 className="mt-2 inline-flex items-center gap-3 text-3xl font-semibold tracking-tight text-lp-ink sm:text-4xl">
            <Gift aria-hidden className="size-8 text-lp-orange" />
            羊毛雷达
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-lp-ink-2">
            全网福利聚合：限免游戏、免费云与算力、API 额度、软件授权与抽奖活动。
            每条都经过规则初筛与 AI 二审，假福利、求助帖与推广噪音已被过滤，只留真能领到的。
          </p>
        </header>

        {groups.length === 0 ? (
          <section className="border border-lp-line-strong bg-lp-paper-2 p-6 text-sm leading-relaxed text-lp-ink-2">
            雷达暂时没有抓到新的真福利，过一会儿再来看看。
          </section>
        ) : (
          groups.map((group) => (
            <section
              key={group.label}
              className="border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-xl font-semibold tracking-tight text-lp-ink">{group.label}</h2>
                <span className="font-mono text-xs text-lp-ink-2">{group.items.length} 条</span>
              </div>
              <ul className="mt-2">
                {group.items.map((item) => (
                  <FreebieRow key={item.url} item={item} />
                ))}
              </ul>
            </section>
          ))
        )}

        <section className="border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6">
          <h2 className="text-xl font-semibold tracking-tight text-lp-ink">这页怎么来的</h2>
          <ol className="mt-3 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-lp-ink-2">
            <li>雷达每小时从开发者社区、游戏平台与限免站采集福利信息。</li>
            <li>规则初筛先挡掉求助帖、拼车与二手交易，再由 AI 语义审核判断是不是真福利、怎么领、值不值。</li>
            <li>纯白嫖专源（Epic、Steam 限免等）经证据校验后直接入选，不送 AI。</li>
            <li>本页按质量分与新鲜度排序，过期活动自动下架；领取条件以来源页面为准。</li>
          </ol>
        </section>
      </div>
    </main>
  );
}
