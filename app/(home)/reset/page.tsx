import type { Metadata } from 'next';
import { ResetRadar } from '@/components/home/reset-radar';
import { ResetCalculator } from '@/components/reset/calculator';
import {
  RESET_LAST_CHECKED,
  RESET_TRACKS,
  eventGaps,
  formatBeijingDate,
  type ResetTrack,
} from '@/lib/resets';

export const metadata: Metadata = {
  title: '额度重置雷达 · GPT / Gemini 下一次重置预测',
  description:
    'GPT Codex 与 Gemini Antigravity 全局额度重置的下一次预测日期、历史记录与概率窗口，附个人 5 小时 / 周窗口计算器和 Gemini API 每日重置倒计时。预测基于公开重置历史的节奏统计，非官方排期。',
};

function TrackSection({ track }: { track: ResetTrack }) {
  const gaps = eventGaps(track.events);
  const maxGap = Math.max(...gaps, 1);
  return (
    <section id={track.id} className="scroll-mt-24 border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight text-lp-ink">{track.name} 全局重置</h2>
        <span className="font-mono text-xs text-lp-ink-2">
          上次 {formatBeijingDate(new Date(track.lastReset))} · {track.paceNote}
        </span>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-130 border-collapse text-sm">
          <thead>
            <tr className="border-b border-lp-line-strong text-left text-lp-ink-2">
              <th className="py-2 pe-4 font-medium">日期（北京）</th>
              <th className="py-2 pe-4 font-medium">距上次</th>
              <th className="py-2 pe-4 font-medium">间隔</th>
              <th className="py-2 font-medium">说明</th>
            </tr>
          </thead>
          <tbody>
            {track.events.map((event, i) => (
              <tr key={event.date} className="border-b border-lp-line text-lp-ink">
                <td className="py-2 pe-4 font-mono">{event.date}</td>
                <td className="py-2 pe-4 font-mono">{i === 0 ? '—' : `${gaps[i - 1]} 天`}</td>
                <td className="py-2 pe-4">
                  {i > 0 && (
                    <span className="block h-2 w-28 bg-lp-ink/10">
                      <span
                        className="block h-full bg-lp-orange"
                        style={{ width: `${Math.max(4, Math.round((gaps[i - 1] / maxGap) * 100))}%` }}
                      />
                    </span>
                  )}
                </td>
                <td className="py-2 text-lp-ink-2">{event.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-4 text-sm text-lp-ink-2">
        数据来源：
        <a
          href={track.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="text-lp-ink underline decoration-lp-line-strong underline-offset-4 hover:text-lp-orange"
        >
          {track.sourceName}
        </a>
        。全局重置指官方对所有用户统一补满额度，与个人窗口滚动重置不是一回事。
      </p>
    </section>
  );
}

export default function ResetPage() {
  const checked = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(RESET_LAST_CHECKED));

  return (
    <main className="px-(--lp-gutter) py-(--lp-section)">
      <div className="mx-auto flex max-w-5xl flex-col gap-8">
        <header>
          <p className="font-mono text-xs text-lp-ink-2">RESET RADAR · 数据核对于 {checked}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-lp-ink sm:text-4xl">
            额度重置雷达
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-lp-ink-2">
            GPT 与 Gemini 的全局额度重置没有官方排期，但有节奏：官方在发布、扩容或运营节点后对所有用户统一补满。
            这里按公开的重置历史算下一次大概在几天后，并给出高概率窗口。预测非官方，实际以官方公告为准。
          </p>
        </header>

        <ResetRadar />

        {RESET_TRACKS.map((track) => (
          <TrackSection key={track.id} track={track} />
        ))}

        <section id="gemini-api" className="scroll-mt-24 border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6">
          <h2 className="text-xl font-semibold tracking-tight text-lp-ink">Gemini API 免费额度</h2>
          <p className="mt-3 text-sm leading-relaxed text-lp-ink-2">
            这一项不用预测：免费层每日请求额度（RPD）在太平洋午夜重置，冬令时为北京时间 16:00、夏令时 15:00，
            上方卡片的倒计时即下一次重置。额度按 Google Cloud 项目计算，不按 API key 数量叠加。
          </p>
        </section>

        <ResetCalculator />

        <section className="border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6">
          <h2 className="text-xl font-semibold tracking-tight text-lp-ink">预测怎么算</h2>
          <ol className="mt-3 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-lp-ink-2">
            <li>记录每一次已核实的全局重置日期（官方公开帖与社区追踪站交叉确认）。</li>
            <li>节奏天数取近期间隔的代表值：Codex 约 8 天，Antigravity 近 5 次间隔中位 3.4 天。</li>
            <li>预测日 = 上次重置 + 节奏天数；高概率窗口 = 上次 + 节奏×0.5 至上次 + 节奏×1.75。</li>
            <li>概率等级按已走完节奏的比例粗分：低 / 中 / 中高 / 高。进入窗口后随时可能重置，官方也可能因发布提前或推迟。</li>
            <li>本站每小时巡检核对新的重置信号，核实后更新本页数据与上方预测。</li>
          </ol>
        </section>
      </div>
    </main>
  );
}
