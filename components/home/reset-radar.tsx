'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  RESET_LAST_CHECKED,
  RESET_TRACKS,
  forecast,
  formatBeijingDate,
  formatCountdown,
  nextPacificMidnight,
} from '@/lib/resets';

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function BigDays({ daysLater }: { daysLater: number }) {
  if (daysLater <= 0) {
    return (
      <span className="font-pixel text-[34px] leading-10 text-lp-sun antialiased sm:text-[46px] sm:leading-12">
        随时
      </span>
    );
  }
  return (
    <span className="flex items-baseline gap-2">
      <span className="font-pixel text-[46px] leading-12 text-lp-sun antialiased sm:text-[60px] sm:leading-14">
        {daysLater}
      </span>
      <span className="text-lg text-lp-paper dark:text-lp-ink">天后</span>
    </span>
  );
}

export function ResetRadar({ compact = false }: { compact?: boolean }) {
  const now = useNow();
  const apiReset = nextPacificMidnight(now);
  const apiMs = apiReset.getTime() - now.getTime();
  const apiHours = Math.ceil(apiMs / 3_600_000);
  const checked = new Date(RESET_LAST_CHECKED);
  const checkedLabel = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(checked);

  return (
    <div className="border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-tight text-lp-ink sm:text-3xl">
          下一次额度重置 <span className="text-lp-orange">预测</span>
        </h2>
        <span className="font-mono text-xs text-lp-ink-2">{checkedLabel} 更新</span>
      </div>

      <div className="mt-5 border border-lp-ink bg-lp-ink text-lp-paper dark:border-lp-line-strong dark:bg-lp-paper dark:text-lp-ink">
        <div className="grid grid-cols-1 sm:grid-cols-3">
          {RESET_TRACKS.map((track, i) => {
            const f = forecast(track, now);
            return (
              <Link
                key={track.id}
                href={`/reset#${track.id}`}
                className={
                  i > 0
                    ? 'flex flex-col gap-1.5 border-t border-lp-paper/15 px-5 py-4 transition-none hover:bg-lp-paper/5 sm:border-s sm:border-t-0 dark:border-lp-ink/15 dark:hover:bg-lp-ink/5'
                    : 'flex flex-col gap-1.5 px-5 py-4 transition-none hover:bg-lp-paper/5 dark:hover:bg-lp-ink/5'
                }
              >
                <span className="text-sm text-lp-paper/70 dark:text-lp-ink/70">{track.name}</span>
                <BigDays daysLater={f.daysLater} />
                <span className="text-sm">
                  {f.daysLater <= 0
                    ? '已进入高概率窗口'
                    : `约 ${formatBeijingDate(f.predicted)}`}
                </span>
                <span className="text-xs text-lp-paper/55 dark:text-lp-ink/55">
                  上次 {formatBeijingDate(new Date(track.lastReset))} · 概率{f.probabilityLabel}
                </span>
                {!compact && (
                  <>
                    <span className="mt-2 block h-1.5 w-full bg-lp-paper/15 dark:bg-lp-ink/15">
                      <span
                        className="block h-full bg-lp-sun"
                        style={{ width: `${Math.round(f.progress * 100)}%` }}
                      />
                    </span>
                    <span className="text-xs text-lp-paper/55 dark:text-lp-ink/55">
                      窗口 {formatBeijingDate(f.windowStart)} – {formatBeijingDate(f.windowEnd)}
                    </span>
                  </>
                )}
              </Link>
            );
          })}

          <Link
            href="/reset#gemini-api"
            className="flex flex-col gap-1.5 border-t border-lp-paper/15 px-5 py-4 transition-none hover:bg-lp-paper/5 sm:border-s sm:border-t-0 dark:border-lp-ink/15 dark:hover:bg-lp-ink/5"
          >
            <span className="text-sm text-lp-paper/70 dark:text-lp-ink/70">Gemini API · 免费额度</span>
            <span className="flex items-baseline gap-2">
              <span className="font-pixel text-[46px] leading-12 text-lp-sun antialiased sm:text-[60px] sm:leading-14">
                {apiHours}
              </span>
              <span className="text-lg text-lp-paper dark:text-lp-ink">小时后</span>
            </span>
            <span className="text-sm">
              {formatBeijingDate(apiReset)}{' '}
              {new Intl.DateTimeFormat('zh-CN', {
                timeZone: 'Asia/Shanghai',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              }).format(apiReset)}
            </span>
            <span className="text-xs text-lp-paper/55 dark:text-lp-ink/55">
              倒计时 {formatCountdown(apiMs)} · 每天重置
            </span>
            {!compact && (
              <>
                <span className="mt-2 block h-1.5 w-full bg-lp-paper/15 dark:bg-lp-ink/15">
                  <span
                    className="block h-full bg-lp-sun"
                    style={{ width: `${Math.round((1 - apiMs / 86_400_000) * 100)}%` }}
                  />
                </span>
                <span className="text-xs text-lp-paper/55 dark:text-lp-ink/55">
                  太平洋午夜重置 · 确定性
                </span>
              </>
            )}
          </Link>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-lp-ink-2">预测 · 非官方排期</span>
        <Link
          href="/reset"
          className="font-mono text-[11px] text-lp-ink underline decoration-lp-line-strong underline-offset-4 hover:text-lp-orange"
        >
          历史记录与个人计算器 →
        </Link>
      </div>
    </div>
  );
}
