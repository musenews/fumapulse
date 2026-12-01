'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Info } from 'lucide-react';
import type { NewsItem } from '@/lib/news';
import { cn } from '@/lib/cn';
import { Figure, FigureHeader } from './figure';
import { Shadow, Window } from './window';
import { setStatus } from './status-store';

/** Corner rivet ring background ported directly from fumadocs.dev sections/write/stage.tsx */
const RIVET =
  'radial-gradient(circle, var(--lp-paper) 1.5px, var(--lp-ink-2) 2px 2.75px, transparent 3.25px)';
const RIVETS = `${RIVET} 0 0 / 7px 7px no-repeat, ${RIVET} 100% 0 / 7px 7px no-repeat, ${RIVET} 0 100% / 7px 7px no-repeat, ${RIVET} 100% 100% / 7px 7px no-repeat`;

interface PlateDef {
  id: string;
  label: string;
  statusMsg: string;
  source: string;
  renderPreview: () => React.ReactNode;
}

interface MdxPressProps {
  article?: NewsItem;
}

/**
 * Port of fumadocs.dev Write section:
 * Riveted 4-plate press Window allowing visitors to click hardware toggle switches
 * to inspect MDX source vs compiled Fumadocs components live.
 */
export function MdxPress({ article }: MdxPressProps) {
  const [sourceOpen, setSourceOpen] = useState<Record<string, boolean>>({
    code: true,
  });

  const slug =
    article?.slug ?? '2026-12-02-flagship-llm-showdown-deepseek-claude-gemini-qwen';
  const href = article?.url ?? `/news/${slug}`;
  const title =
    article?.title ??
    '知乎万赞横评：DeepSeek V4、Claude 5.5、GPT-5 与 Qwen3 到底怎么选？一张表终结选型内耗';
  const description =
    article?.description ??
    '写代码首选 Claude 5.5，高频 API 走量无脑 DeepSeek V4.1 Flash，整本财报丢给 Gemini，本地离线认准 Qwen3-30B-A3B。';
  const date = article?.date ?? '2026-12-02';
  const category = article?.category ?? '基础模型';
  const readingTime = article?.readingTime ?? '8 分钟';
  const tags = article?.tags?.slice(0, 4) ?? ['知乎热议', '大模型横评', 'DeepSeek', 'Claude'];

  const plates: readonly PlateDef[] = [
    {
      id: 'frontmatter',
      label: 'Frontmatter',
      statusMsg: 'inspecting YAML frontmatter schema (zod validated)',
      source: `---
title: "${title}"
date: "${date}"
category: "${category}"
tags: ${JSON.stringify(tags)}
readingTime: "${readingTime}"
featured: true
---`,
      renderPreview: () => (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2 font-mono text-xs text-lp-orange">
            <span>{category}</span>
            <span>·</span>
            <span>{date}</span>
            <span>·</span>
            <span>{readingTime}</span>
          </div>
          <h3 className="text-lg leading-snug font-semibold text-lp-ink">{title}</h3>
          <p className="line-clamp-3 text-sm leading-relaxed text-lp-ink-2">{description}</p>
        </div>
      ),
    },
    {
      id: 'callout',
      label: 'Callout',
      statusMsg: 'rendering Fumadocs <Callout type="info"> component',
      source: `<Callout type="info" title="实测核心结论速览">
  写复杂代码与长程 Agent 首选 **Claude 5.5**；
  高频 API 走量无脑 **DeepSeek V4.1 Flash**
  （空闲缓存命中低至 **¥0.02 / 百万 Token**）；
  本地离线认准 **Qwen3-30B-A3B**。
</Callout>`,
      renderPreview: () => (
        <div className="flex gap-3 rounded-lg border border-lp-line-strong/30 bg-lp-paper-2 p-3.5 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-lp-orange" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold text-lp-ink">实测核心结论速览</p>
            <p className="text-xs leading-relaxed text-lp-ink-2">
              写复杂代码与长程 Agent 首选{' '}
              <strong className="font-semibold text-lp-ink">Claude 5.5</strong>；高频 API 走量无脑{' '}
              <strong className="font-semibold text-lp-ink">DeepSeek V4.1 Flash</strong>
              （空闲缓存命中低至{' '}
              <strong className="font-semibold text-lp-ink">¥0.02 / 百万 Token</strong>
              ）；本地离线认准{' '}
              <strong className="font-semibold text-lp-ink">Qwen3-30B-A3B</strong>。
            </p>
          </div>
        </div>
      ),
    },
    {
      id: 'code',
      label: 'Shiki Code',
      statusMsg: 'highlighting model-router.ts with Shiki',
      source: `\`\`\`ts title="model-router.ts"
export function pickModel(task: TaskType) {
  if (task === "complex_code") return "claude-sonnet-5-5";
  if (task === "high_volume_cn") return "deepseek-flash";
  return "qwen3:30b-a3b"; // 本地 Ollama 零成本隐私兜底
}
\`\`\``,
      renderPreview: () => (
        <div className="overflow-hidden border border-lp-line-strong/35 bg-lp-paper-2 font-mono text-xs">
          <div className="flex items-center justify-between border-b border-lp-line px-3 py-1.5 text-[11px] text-lp-ink-2">
            <span>model-router.ts</span>
            <span>TypeScript</span>
          </div>
          <pre className="overflow-x-auto p-3 leading-5 text-lp-ink">
            <code>
              <span className="text-lp-orange">export function</span> pickModel(task: TaskType) {'{'}
              {'\n'}
              {'  '}if (task === <span className="text-lp-ink-2">&quot;complex_code&quot;</span>) return{' '}
              <span className="text-lp-orange">&quot;claude-sonnet-5-5&quot;</span>;{'\n'}
              {'  '}if (task === <span className="text-lp-ink-2">&quot;high_volume_cn&quot;</span>) return{' '}
              <span className="text-lp-orange">&quot;deepseek-flash&quot;</span>;{'\n'}
              {'  '}return <span className="text-lp-orange">&quot;qwen3:30b-a3b&quot;</span>;{'\n'}
              {'}'}
            </code>
          </pre>
        </div>
      ),
    },
    {
      id: 'benchmark',
      label: '选型对比表',
      statusMsg: 'rendering GFM flagship LLM price & cache comparison table',
      source: `| 旗舰模型 | 未命中输入 | 缓存命中输入 | 输出单价 |
| :--- | :---: | :---: | :---: |
| **DeepSeek V4.1 Flash** | ¥2.00 / ¥1.00 | **¥0.04 / ¥0.02** | ¥8.00 / ¥4.00 |
| **Claude Sonnet 5.5** | $2.00 | **$0.10–$0.20** | $10.00 |
| **Gemini 2.5 Pro** | $1.25 / $2.50 | ~$0.10–$0.20 | $10 / $15 |`,
      renderPreview: () => (
        <div className="overflow-x-auto border border-lp-line">
          <table className="w-full border-collapse text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-lp-line bg-lp-paper-2 text-lp-ink-2">
                <th className="px-2.5 py-1.5 font-medium">旗舰模型</th>
                <th className="px-2.5 py-1.5 font-medium">缓存命中</th>
                <th className="px-2.5 py-1.5 font-medium">输出单价</th>
                <th className="px-2.5 py-1.5 font-medium">最稳场景</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-lp-line text-lp-ink">
              <tr className="bg-lp-yellow/35 font-semibold">
                <td className="px-2.5 py-1.5">DeepSeek V4.1</td>
                <td className="px-2.5 py-1.5 text-lp-orange">¥0.02 / M</td>
                <td className="px-2.5 py-1.5">¥4.00 / M</td>
                <td className="px-2.5 py-1.5">高频中文走量</td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 text-lp-ink-2">Claude Sonnet 5.5</td>
                <td className="px-2.5 py-1.5">$0.10 / M</td>
                <td className="px-2.5 py-1.5">$10.00 / M</td>
                <td className="px-2.5 py-1.5">复杂工程重构</td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 text-lp-ink-2">Gemini 2.5 Pro</td>
                <td className="px-2.5 py-1.5">~$0.15 / M</td>
                <td className="px-2.5 py-1.5">$10.00 / M</td>
                <td className="px-2.5 py-1.5">百万字财报视频</td>
              </tr>
            </tbody>
          </table>
        </div>
      ),
    },
  ];

  const togglePlate = (plate: PlateDef) => {
    setSourceOpen((prev) => {
      const next = !prev[plate.id];
      setStatus(next ? `source view: ${plate.label}` : plate.statusMsg);
      return { ...prev, [plate.id]: next };
    });
  };

  return (
    <Figure
      id="mdx-press"
      aria-label="MDX 排版"
      status={`compiled content/news/${slug}.mdx`}
      className="px-(--lp-gutter) py-(--lp-section)"
    >
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4 md:mb-12">
        <FigureHeader
          title={[
            '一篇 MDX 即是一份',
            { term: '交互式硬核实测' },
            '。',
          ]}
        />
        <Link
          href={href}
          className="inline-flex h-10 items-center gap-1.5 border border-lp-line-strong bg-lp-paper px-3.5 text-sm font-medium text-lp-ink transition-none hover:bg-lp-ink hover:text-lp-paper"
        >
          体验完整阅读器
          <ArrowUpRight className="size-4" />
        </Link>
      </div>

      <div className="relative isolate">
        <Shadow />
        <Window title={`content/news/${slug}.mdx`}>
          <div className="grid grid-cols-1 divide-y divide-lp-line md:grid-cols-2 md:divide-y-0">
            {plates.map((plate, idx) => {
              const isSource = Boolean(sourceOpen[plate.id]);
              return (
                <div
                  key={plate.id}
                  className={cn(
                    'relative flex min-w-0 flex-col justify-between gap-5 bg-lp-paper p-4 sm:p-6 xl:p-8',
                    idx % 2 === 0 && 'md:border-r md:border-lp-line',
                    idx >= 2 && 'md:border-t md:border-lp-line',
                  )}
                >
                  {/* 4-corner brass/ink mechanical rivets (exact port of write/stage.tsx) */}
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-1.5 max-md:hidden"
                    style={{ background: RIVETS }}
                  />

                  <div className="relative flex items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-pressed={isSource}
                      onClick={() => togglePlate(plate)}
                      className={cn(
                        'group/tab flex h-8 cursor-pointer items-stretch border border-lp-ink-2 bg-lp-paper font-pixel text-pixel whitespace-nowrap text-lp-ink-2 antialiased transition-none hover:bg-lp-ink hover:text-lp-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-orange',
                        isSource && 'border-lp-ink bg-lp-yellow text-lp-on-yellow',
                      )}
                    >
                      <span
                        aria-hidden
                        className="flex aspect-square items-center justify-center border-e border-current"
                      >
                        <span
                          className={cn(
                            'size-2.5 rounded-full border border-current',
                            isSource && 'bg-lp-sun',
                          )}
                        />
                      </span>
                      <span className="flex items-center px-2.5">{plate.label}</span>
                    </button>

                    <span className="font-mono text-[11px] uppercase text-lp-ink-2">
                      {isSource ? 'MDX SOURCE' : 'RENDERED UI'}
                    </span>
                  </div>

                  <div className="relative min-h-[126px]">
                    {isSource ? (
                      <pre className="overflow-x-auto border border-lp-line bg-lp-paper-2 p-3.5 font-mono text-xs leading-5 text-lp-ink">
                        <code>{plate.source}</code>
                      </pre>
                    ) : (
                      plate.renderPreview()
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Window>
      </div>
    </Figure>
  );
}
