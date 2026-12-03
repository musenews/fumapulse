'use client';

import { useEffect, useState } from 'react';
import { formatCountdown, nextPacificMidnight } from '@/lib/resets';

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function fmt(d: Date) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function Result({ label, at, now }: { label: string; at: Date | null; now: Date }) {
  if (!at) {
    return (
      <div className="border border-lp-line-strong bg-lp-paper p-4">
        <p className="text-sm text-lp-ink-2">{label}</p>
        <p className="mt-1 text-lg text-lp-ink">填入时间后显示</p>
      </div>
    );
  }
  const ms = at.getTime() - now.getTime();
  return (
    <div className="border border-lp-line-strong bg-lp-paper p-4">
      <p className="text-sm text-lp-ink-2">{label}</p>
      <p className="mt-1 text-lg font-medium text-lp-ink">{fmt(at)}</p>
      <p className="mt-1 font-mono text-sm text-lp-orange">
        {ms > 0 ? `还有 ${formatCountdown(ms)}` : '已到重置时间'}
      </p>
    </div>
  );
}

export function ResetCalculator() {
  const now = useNow();
  const [fiveHourStart, setFiveHourStart] = useState('');
  const [weeklyAnchor, setWeeklyAnchor] = useState('');

  const fiveHourReset = fiveHourStart
    ? new Date(new Date(fiveHourStart).getTime() + 5 * 3_600_000)
    : null;
  let weeklyReset: Date | null = null;
  if (weeklyAnchor) {
    weeklyReset = new Date(weeklyAnchor);
    while (weeklyReset.getTime() <= now.getTime()) {
      weeklyReset = new Date(weeklyReset.getTime() + 7 * 86_400_000);
    }
  }
  const apiReset = nextPacificMidnight(now);

  const inputCls =
    'mt-1.5 w-full border border-lp-line-strong bg-lp-paper px-3 py-2 text-sm text-lp-ink outline-none focus:border-lp-orange';

  return (
    <div className="border border-lp-line-strong bg-lp-paper-2 p-4 sm:p-6">
      <h2 className="text-xl font-semibold tracking-tight text-lp-ink">我的额度什么时候重置？</h2>
      <p className="mt-1.5 text-sm text-lp-ink-2">
        填你自己的窗口起点，只在本地计算，不上传。Codex 的 5 小时窗口从窗口内第一条消息起算；周窗口以账号 Usage
        页显示为准，这里按 7 天滚动估算。
      </p>

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-medium text-lp-ink">Codex 5 小时窗口 · 第一条消息时间</span>
          <input
            type="datetime-local"
            value={fiveHourStart}
            onChange={(e) => setFiveHourStart(e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-lp-ink">Codex 周窗口 · 上次重置时间</span>
          <input
            type="datetime-local"
            value={weeklyAnchor}
            onChange={(e) => setWeeklyAnchor(e.target.value)}
            className={inputCls}
          />
        </label>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Result label="5 小时窗口重置" at={fiveHourReset} now={now} />
        <Result label="周窗口下次重置（估算）" at={weeklyReset} now={now} />
        <Result label="Gemini API 免费额度重置" at={apiReset} now={now} />
      </div>
    </div>
  );
}
