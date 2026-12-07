/**
 * 羊毛雷达 · 真福利精选数据。
 * 数据由 ~/workspace/freebie-radar/sync_to_fumapulse.py 从本地 freebie-radar
 * 同步生成到 lib/freebies-data.json：AI 二审过滤假福利，按质量分与新鲜度排序。
 */
import data from './freebies-data.json';

export interface FreebieItem {
  title: string;
  url: string;
  summary: string;
  reason: string;
  category: string;
  obtain: string;
  quality: number | null;
  score: number | null;
  source: string;
  created_at: string | null;
  expires_at: string | null;
}

export const FREEBIES_GENERATED_AT: string = data.generated_at;
export const FREEBIES: FreebieItem[] = data.items as FreebieItem[];

/** 雷达 taxonomy 分类 → 站内展示分组（按此顺序渲染）。 */
const GROUP_ORDER: { label: string; keys: string[] }[] = [
  { label: '游戏', keys: ['game'] },
  { label: '云与算力', keys: ['cloud', 'vps', 'domain'] },
  { label: 'API 与 Token', keys: ['ai'] },
  { label: '软件与开发', keys: ['software', 'opensource', 'dev', 'design', 'security'] },
  { label: '影音会员', keys: ['media'] },
  { label: '网盘与课程', keys: ['pan', 'course'] },
  { label: '教育考试', keys: ['edu'] },
  { label: '硬件数码', keys: ['hardware'] },
  { label: '线下实物', keys: ['offline', 'goods'] },
  { label: '抽奖与邀请', keys: ['lottery', 'invite'] },
  { label: '其他', keys: [] },
];

export interface FreebieGroup {
  label: string;
  items: FreebieItem[];
}

export function groupFreebies(items: FreebieItem[]): FreebieGroup[] {
  const groups: FreebieGroup[] = GROUP_ORDER.map((g) => ({ label: g.label, items: [] }));
  const byKey = new Map<string, FreebieGroup>();
  GROUP_ORDER.forEach((g, i) => g.keys.forEach((k) => byKey.set(k, groups[i])));
  const fallback = groups[groups.length - 1];
  for (const item of items) {
    (byKey.get(item.category) ?? fallback).items.push(item);
  }
  return groups.filter((g) => g.items.length > 0);
}

export const OBTAIN_LABELS: Record<string, string> = {
  free: '直接领',
  conditional: '需注册/实名',
  lottery: '抽奖',
  trial: '试用',
  promo: '推广',
};

export function obtainLabel(obtain: string): string {
  return OBTAIN_LABELS[obtain] ?? obtain;
}

const beijingDay = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** 相对日期：以数据生成时间为基准（静态导出，构建时定格）。 */
export function relativeDay(iso: string | null): string {
  if (!iso) return '';
  const then = new Date(iso);
  const base = new Date(FREEBIES_GENERATED_AT);
  const dayMs = 86_400_000;
  const diff = Math.floor(
    (Date.parse(beijingDay.format(base)) - Date.parse(beijingDay.format(then))) / dayMs,
  );
  if (diff <= 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff < 7) return `${diff} 天前`;
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
  }).format(then);
}

export function expiryLabel(iso: string | null): string {
  if (!iso) return '';
  const when = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
  }).format(new Date(iso));
  return `${when} 截止`;
}

export function generatedLabel(): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(FREEBIES_GENERATED_AT));
}
