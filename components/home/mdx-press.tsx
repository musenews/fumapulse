'use client';

import { type ReactNode, useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Info } from 'lucide-react';
import type { NewsItem } from '@/lib/news';
import { cn } from '@/lib/cn';
import { Figure, FigureHeader } from './figure';
import { Window } from './window';
import { createPress } from './write/engine';
import { RailBed, RailColumn } from './write/rail';
import { BED } from './write/scene';

const TONES = ['text-lp-ink', 'text-lp-ink-2', 'text-lp-orange'];

/** Corner rivet ring background ported verbatim from fumadocs.dev sections/write/stage.tsx */
const RIVET =
  'radial-gradient(circle, var(--lp-paper) 1.5px, var(--lp-ink-2) 2px 2.75px, transparent 3.25px)';
const RIVETS = `${RIVET} 0 0 / 7px 7px no-repeat, ${RIVET} 100% 0 / 7px 7px no-repeat, ${RIVET} 0 100% / 7px 7px no-repeat, ${RIVET} 100% 100% / 7px 7px no-repeat`;

/** Source type scale shared by [data-src] and [data-caret] so the caret matches one glyph by one line */
const SOURCE = 'font-mono text-[13px]/5 md:text-xs/4.5';

/** Syntax tokens in ink-2, numbers in orange, rest in ink */
const SYNTAX =
  /(---|^#{1,6}(?= )|```\w*|<\/?|\/?>|[{}[\]()=:;,"'|]|\/\/.*$|\/\*.*?\*\/|\b(?:import|from|const|export|async|function|await|return|interface|if)\b)|(\b\d+(?:\.\d+)?\b)/g;

/**
 * 2 rows around the central horizontal rail band from `md` up;
 * top plates place their nameplate button at the foot facing the rail, bottom plates at the top.
 */
const PLATES = [
  { place: 'md:col-start-1 md:row-start-1 md:border-r md:before:-right-px', foot: true },
  { place: 'md:col-start-2 md:row-start-1', foot: true },
  { place: 'md:col-start-1 md:row-start-3 md:border-r md:before:-right-px', foot: false },
  { place: 'md:col-start-2 md:row-start-3', foot: false },
] as const;

interface PressStep {
  tab: string;
  status: string;
  source: string;
  slot: ReactNode;
}

/** Splits a source line into syntax-toned words so long lines wrap cleanly without breaking hyphens */
function words(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  let word: ReactNode[] = [];
  function end() {
    if (word.length > 0) {
      out.push(
        <span key={out.length} className="inline-block">
          {word}
        </span>,
      );
      word = [];
    }
  }
  function add(text: string, tone: number) {
    for (const part of text.split(/( +)/)) {
      if (part === '') continue;
      if (part.startsWith(' ')) {
        end();
        out.push(part);
      } else {
        word.push(
          <span key={word.length} className={TONES[tone]}>
            {part}
          </span>,
        );
      }
    }
  }
  let last = 0;
  for (const match of line.matchAll(SYNTAX)) {
    if (match.index > last) add(line.slice(last, match.index), 0);
    add(match[0], match[1] ? 1 : 2);
    last = match.index + match[0].length;
  }
  if (last < line.length) add(line.slice(last), 0);
  end();
  return out;
}

interface MdxPressProps {
  article?: NewsItem;
}

/**
 * Full 1:1 port of fumadocs.dev `sections/write/`:
 * - 4 riveted MDX plates around a central mechanical drag-chain RailBed (desktop) / right RailColumn (mobile)
 * - WebGL2 3D articulated robotic pencil arm + elbow hydraulic ram + pressure gauge + pixel mascot on carriage
 * - Auto-types and presses each plate on scroll arrival, then tracks the mouse cursor smoothly across the bed
 * - Clicking any nameplate drives the carriage & 3D pencil over to toggle between MDX source and rendered UI
 */
export function MdxPress({ article }: MdxPressProps) {
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    return createPress(stage);
  }, []);

  const slug =
    article?.slug ?? '2026-12-02-flagship-llm-showdown-deepseek-claude-gemini-qwen';
  const file = `content/news/${slug}.mdx`;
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
  const tags = article?.tags?.slice(0, 3) ?? ['知乎热议', '大模型横评', 'DeepSeek'];

  const steps: readonly PressStep[] = [
    {
      tab: 'Frontmatter',
      status: 'rendering <NewsHeader> & Zod frontmatter',
      source: [
        '---',
        `title: "${title.slice(0, 36)}${title.length > 36 ? '...' : ''}"`,
        `date: "${date}"`,
        `category: "${category}"`,
        `tags: ${JSON.stringify(tags)}`,
        `readingTime: "${readingTime}"`,
        '---',
      ].join('\n'),
      slot: (
        <div className="not-prose flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-lp-orange">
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
      tab: 'Callout',
      status: 'rendering <Callout type="info">',
      source: [
        '<Callout type="info" title="实测核心结论速览">',
        '  写复杂代码与长程 Agent 首选 **Claude 5.5**；',
        '  高频 API 走量无脑 **DeepSeek V4.1 Flash**',
        '  （空闲缓存低至 ¥0.02 / 百万 Token）；',
        '  本地离线认准 **Qwen3-30B-A3B**。',
        '</Callout>',
      ].join('\n'),
      slot: (
        <div className="not-prose flex gap-3 rounded-lg border border-lp-line-strong/30 bg-lp-paper-2 p-3.5 text-sm">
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
      tab: 'Shiki Code',
      status: 'highlighting model-router.ts',
      source: [
        '```ts title="model-router.ts"',
        'export function pickModel(task: TaskType) {',
        '  if (task === "complex_code") return "claude-5-5";',
        '  if (task === "high_volume") return "deepseek-v4";',
        '  return "qwen3:30b-a3b"; // 本地隐私兜底',
        '}',
        '```',
      ].join('\n'),
      slot: (
        <div className="not-prose overflow-hidden border border-lp-line-strong/35 bg-lp-paper-2 font-mono text-xs">
          <div className="flex items-center justify-between border-b border-lp-line px-3 py-1.5 text-[11px] text-lp-ink-2">
            <span>model-router.ts</span>
            <span>TypeScript</span>
          </div>
          <pre className="w-full wrap-anywhere whitespace-pre-wrap p-3 leading-5 text-lp-ink">
            <code>
              <span className="text-lp-orange">export function</span> pickModel(task: TaskType) {'{'}
              {'\n'}
              {'  '}if (task === <span className="text-lp-ink-2">&quot;complex_code&quot;</span>) return{' '}
              <span className="text-lp-orange">&quot;claude-5-5&quot;</span>;{'\n'}
              {'  '}if (task === <span className="text-lp-ink-2">&quot;high_volume&quot;</span>) return{' '}
              <span className="text-lp-orange">&quot;deepseek-v4&quot;</span>;{'\n'}
              {'  '}return <span className="text-lp-orange">&quot;qwen3:30b-a3b&quot;</span>;{'\n'}
              {'}'}
            </code>
          </pre>
        </div>
      ),
    },
    {
      tab: '选型对比表',
      status: 'rendering GFM price & cache table',
      source: [
        '| 旗舰模型 | 缓存命中 | 输出单价 | 最稳场景 |',
        '| :--- | :---: | :---: | :--- |',
        '| DeepSeek V4.1 | ¥0.02/M | ¥4.00/M | 高频中文 |',
        '| Claude 5.5 | $0.10/M | $10.0/M | 复杂重构 |',
        '| Gemini 2.5 | $0.15/M | $10.0/M | 百万财报 |',
      ].join('\n'),
      slot: (
        <div className="not-prose overflow-x-auto border border-lp-line">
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
                <td className="px-2.5 py-1.5 text-lp-ink-2">Claude 5.5</td>
                <td className="px-2.5 py-1.5">$0.10 / M</td>
                <td className="px-2.5 py-1.5">$10.00 / M</td>
                <td className="px-2.5 py-1.5">复杂工程重构</td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 text-lp-ink-2">Gemini 2.5</td>
                <td className="px-2.5 py-1.5">$0.15 / M</td>
                <td className="px-2.5 py-1.5">$10.00 / M</td>
                <td className="px-2.5 py-1.5">百万财报视频</td>
              </tr>
            </tbody>
          </table>
        </div>
      ),
    },
  ];

  return (
    <Figure id="mdx-press" aria-label="MDX 排版" status={`compiled ${file}`}>
      <div className="flex flex-wrap items-end justify-between gap-4 px-(--lp-gutter) pt-(--lp-section) pb-10 md:pb-12">
        <FigureHeader
          title={['一篇 MDX 即是一份', { term: '交互式硬核实测' }, '。']}
        />
        <Link
          href={href}
          className="inline-flex h-10 items-center gap-1.5 border border-lp-line-strong bg-lp-paper px-3.5 text-sm font-medium text-lp-ink transition-none hover:bg-lp-ink hover:text-lp-paper"
        >
          体验完整阅读器
          <ArrowUpRight className="size-4" />
        </Link>
      </div>

      <div className="px-(--lp-gutter) pb-(--lp-section)">
        {/* Clip keeps composited WebGL2 arm, mascot, and drag-chain layers strictly inside the press stage */}
        <div ref={stageRef} data-file={file} className="relative flex overflow-clip">
          <Window data-doc title={file} className="min-w-0 flex-1">
            <div className="flex flex-col gap-8 px-4 py-6 md:grid md:grid-cols-2 md:gap-0 md:p-0">
              {steps.map((step, i) => (
                <div
                  key={step.tab}
                  data-block
                  data-status={step.status}
                  className={cn(
                    'relative -m-2 grid min-w-0 grid-cols-1 gap-3 border-lp-line bg-lp-paper p-2 before:pointer-events-none before:absolute before:inset-0 data-framed:before:outline data-framed:before:-outline-offset-5 data-framed:before:outline-lp-line-strong md:m-0 md:gap-5 md:p-6 xl:p-8',
                    PLATES[i].place,
                    PLATES[i].foot
                      ? 'md:grid-rows-[minmax(0,1fr)_auto]'
                      : 'md:grid-rows-[auto_minmax(0,1fr)]',
                  )}
                >
                  {/* 4-corner riveted mechanical plate markers */}
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-1 max-md:hidden"
                    style={{ background: RIVETS }}
                  />

                  {/* Nameplate hardware trigger facing the rail: lamp lights in Markdown mode, blinks while queued */}
                  <button
                    type="button"
                    data-tab
                    aria-label={`${step.tab} Markdown`}
                    aria-pressed="false"
                    className={cn(
                      'group/tab relative flex h-8 cursor-pointer justify-self-start border border-lp-ink-2 bg-lp-paper font-pixel text-sm whitespace-pre text-lp-ink-2 transition-none after:absolute after:inset-x-0 after:-inset-y-2 hover:bg-lp-ink hover:text-lp-paper focus-visible:bg-lp-ink focus-visible:text-lp-paper focus-visible:outline-hidden data-inverted:bg-lp-ink data-inverted:text-lp-paper aria-pressed:bg-lp-yellow aria-pressed:text-lp-on-yellow',
                      PLATES[i].foot && 'md:row-start-2',
                    )}
                  >
                    <span
                      aria-hidden
                      className="flex aspect-square items-center justify-center border-e border-current"
                    >
                      <span className="relative size-2.5 rounded-full border border-current before:absolute before:inset-0 before:hidden before:rounded-full before:bg-lp-sun group-aria-pressed/tab:before:block group-data-queued/tab:before:block group-data-queued/tab:before:animate-lp-caret motion-reduce:before:animate-none" />
                    </span>
                    <span className="flex items-center px-2.5">{step.tab}</span>
                  </button>

                  {/* Overlapping MDX Source & Compiled Output slots so height never jumps during press wipe */}
                  <div
                    className={cn(
                      'grid min-w-0 grid-cols-1 *:col-start-1 *:row-start-1',
                      PLATES[i].foot && 'md:row-start-1',
                    )}
                  >
                    <div
                      data-src
                      className={`invisible min-w-0 ${SOURCE} [font-variant-ligatures:none]`}
                    >
                      {step.source.split('\n').map((line, j) => (
                        <div
                          key={j}
                          data-line
                          className="min-h-lh wrap-anywhere whitespace-break-spaces"
                        >
                          {words(line)}
                        </div>
                      ))}
                    </div>
                    <div data-out className="isolate min-w-0">
                      <div className="h-full bg-lp-paper *:first:mt-0 *:last:mb-0">{step.slot}</div>
                    </div>
                  </div>
                </div>
              ))}

              {/* Central horizontal mechanical rail bed with drag-chain & station detents (md+) */}
              <div
                data-bay
                className="relative max-md:hidden md:col-span-2 md:row-start-2 md:border-y md:border-lp-line"
                style={{ height: BED.height }}
              >
                <RailBed stops={steps.length} />
              </div>
            </div>
          </Window>

          {/* Right-hand vertical rail column for mobile screens (< md) */}
          <div data-bay-phone className="relative w-18 shrink-0 md:hidden">
            <RailColumn id="mdx-press" />
          </div>

          {/* Paper veil masking untyped characters ahead of the live caret */}
          <div
            data-veil
            aria-hidden
            className="pointer-events-none invisible absolute overflow-clip *:absolute *:inset-0 *:bg-lp-paper"
          >
            <span />
            <span />
          </div>

          {/* Bayer-dithered paper cover & ink scanline dragged by the 3D pencil tip */}
          <div
            data-cover
            aria-hidden
            className="pointer-events-none invisible absolute z-1 bg-lp-paper"
          />
          <span
            data-scan
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 z-1 h-px bg-lp-ink"
          />
          <span
            data-caret
            aria-hidden
            className={`pointer-events-none invisible absolute top-0 left-0 h-lh w-[1ch] bg-lp-ink motion-reduce:animate-none ${SOURCE}`}
          />

          {/* Pixel anime mascot standing on the carriage operating her remote control */}
          <canvas
            data-mate
            aria-hidden
            className="pointer-events-none invisible absolute top-0 left-0 z-3 [image-rendering:pixelated]"
          />
          <p data-voice aria-live="polite" className="sr-only" />
        </div>
      </div>
    </Figure>
  );
}
