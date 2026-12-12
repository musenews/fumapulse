/**
 * 额度重置雷达数据与预测口径。
 * 由每小时巡检维护：核实到新的全局重置后，追加 events、更新 lastReset 与 lastChecked。
 * 预测 = 上次重置 + 节奏天数（paceDays）；窗口 = 上次 + 节奏×0.5 至上次 + 节奏×1.75。
 * 节奏口径：Codex 取追踪站「近 4 次间隔 + 等待」约 8 天；Antigravity 取近 5 次间隔中位 3.4 天。
 * 均为社区预测，非官方排期。
 */

export interface ResetEvent {
  /** 北京时间日期 YYYY-MM-DD */
  date: string;
  note: string;
}

export interface ResetTrack {
  id: 'codex' | 'antigravity';
  name: string;
  /** 上次全局重置（ISO，北京时间） */
  lastReset: string;
  paceDays: number;
  paceNote: string;
  sourceName: string;
  sourceUrl: string;
  events: ResetEvent[];
}

export const RESET_LAST_CHECKED = '2026-12-12T19:00:00+08:00';

export const RESET_TRACKS: ResetTrack[] = [
  {
    id: 'codex',
    name: 'GPT · Codex',
    lastReset: '2026-12-12T12:09:00+08:00',
    paceDays: 9.8,
    paceNote: '近期节奏约 9.8 天（追踪站近 4 次间隔 + 等待口径，2026-12-11 核查）',
    sourceName: 'Codex Reset 追踪站（源自 @thsottiaux 公开帖）',
    sourceUrl: 'https://codex-reset.com/timeline',
    events: [
      { date: '2026-10-07', note: '28 天 ship-or-reset 系列 · 社区投票重置' },
      { date: '2026-10-11', note: '28 天系列第 6 天全局重置' },
      { date: '2026-10-13', note: '28 天系列第 8 天全局重置' },
      { date: '2026-10-15', note: '28 天系列第 10 天全局重置' },
      { date: '2026-10-17', note: '28 天系列第 13 天全局重置' },
      { date: '2026-10-20', note: '28 天系列第 15 天全局重置' },
      { date: '2026-10-22', note: '28 天系列第 17 天全局重置' },
      { date: '2026-10-23', note: '全局重置（随小发布）' },
      { date: '2026-10-25', note: '全局重置' },
      { date: '2026-10-26', note: '28 天系列第 21 天全局重置' },
      { date: '2026-10-28', note: '全局重置' },
      { date: '2026-12-02', note: '全局重置（预告次日再重置）' },
      { date: '2026-12-03', note: '全局重置完成' },
      { date: '2026-12-12', note: '全局重置完成（GPT-6.3 Astra 上线 + OpenAI 11 周年，北京时间 12:09 @thsottiaux 确认落地）' },
    ],
  },
  {
    id: 'antigravity',
    name: 'Gemini · Antigravity',
    lastReset: '2026-12-06T06:05:00+08:00',
    paceDays: 3.4,
    paceNote: '近 5 次间隔中位 3.4 天（全时中位约 7 天）',
    sourceName: 'Antigravity Reset 追踪站（源自 @_mohansolo 公开帖）',
    sourceUrl: 'https://resetwhen.com/forecast',
    events: [
      { date: '2026-11-07', note: '全体 Gemini 额度重置' },
      { date: '2026-11-08', note: '全体 Gemini 额度重置' },
      { date: '2026-11-14', note: '全体 Gemini 额度重置' },
      { date: '2026-11-18', note: '全体 Gemini 额度重置' },
      { date: '2026-11-21', note: '缓存改进后全体重置' },
      { date: '2026-11-24', note: '跨层级模型升级时重置' },
      { date: '2026-11-26', note: '感恩节全体重置' },
      { date: '2026-12-01', note: '全体重置（3.8 Flash / Argon 下线）' },
      { date: '2026-12-06', note: '全体重置（500 万周活）' },
    ],
  },
];

const DAY = 86_400_000;

function beijingDateKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function calendarDaysBetween(from: Date, to: Date): number {
  const a = Date.parse(`${beijingDateKey(from)}T00:00:00Z`);
  const b = Date.parse(`${beijingDateKey(to)}T00:00:00Z`);
  return Math.round((b - a) / DAY);
}

export function formatBeijingDate(d: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
  }).format(d);
}

export interface Forecast {
  predicted: Date;
  /** 北京时间日历天数差：0 = 今天，负数 = 已过预测日 */
  daysLater: number;
  windowStart: Date;
  windowEnd: Date;
  /** 0–1，已走完节奏的比例 */
  progress: number;
  probabilityLabel: '低' | '中' | '中高' | '高';
  elapsedDays: number;
}

export function forecast(track: ResetTrack, now: Date): Forecast {
  const last = new Date(track.lastReset);
  const predicted = new Date(last.getTime() + track.paceDays * DAY);
  const elapsedDays = (now.getTime() - last.getTime()) / DAY;
  const progress = Math.min(1, Math.max(0, elapsedDays / track.paceDays));
  const probabilityLabel =
    progress >= 0.9 ? '高' : progress >= 0.65 ? '中高' : progress >= 0.35 ? '中' : '低';
  return {
    predicted,
    daysLater: calendarDaysBetween(now, predicted),
    windowStart: new Date(last.getTime() + track.paceDays * 0.5 * DAY),
    windowEnd: new Date(last.getTime() + track.paceDays * 1.75 * DAY),
    progress,
    probabilityLabel,
    elapsedDays,
  };
}

/** Gemini API 每日额度：太平洋午夜重置，返回下一个重置时刻。 */
export function nextPacificMidnight(now: Date): Date {
  const ptKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [y, m, d] = ptKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const ny = next.getUTCFullYear();
  const nm = next.getUTCMonth() + 1;
  const nd = next.getUTCDate();
  for (const offsetHours of [8, 7]) {
    const candidate = new Date(Date.UTC(ny, nm - 1, nd, offsetHours, 0, 0));
    const check = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Los_Angeles',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(candidate);
    if (check.startsWith('00:00')) return candidate;
  }
  return new Date(Date.UTC(ny, nm - 1, nd, 8, 0, 0));
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function eventGaps(events: ResetEvent[]): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < events.length; i++) {
    const a = Date.parse(`${events[i - 1].date}T00:00:00Z`);
    const b = Date.parse(`${events[i].date}T00:00:00Z`);
    gaps.push(Math.round((b - a) / DAY));
  }
  return gaps;
}
