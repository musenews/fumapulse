import {
  CATEGORY_META,
  CATEGORY_ORDER,
  categoryRank,
  source,
  type CategoryMeta,
  type NewsSourcePage,
} from './source';

export { CATEGORY_META, CATEGORY_ORDER, type CategoryMeta, type NewsSourcePage };

/**
 * Plain serializable news metadata object safe to pass from Server Components
 * into interactive Client Components (homepage showcase, filterable /news index).
 */
export interface NewsItem {
  slug: string;
  slugs: string[];
  url: string;
  title: string;
  description: string;
  date: string;
  category: string;
  tags: string[];
  readingTime: string;
  sourceUrl: string;
  sourceName: string;
  featured: boolean;
}

export interface CategorySummary {
  name: string;
  count: number;
  meta: CategoryMeta;
}

export interface TagSummary {
  name: string;
  count: number;
}

function toNewsItem(page: NewsSourcePage): NewsItem {
  return {
    slug: page.slugs.join('/'),
    slugs: page.slugs,
    url: page.url,
    title: page.data.title,
    description: page.data.description,
    date: page.data.date,
    category: page.data.category,
    tags: page.data.tags,
    readingTime: page.data.readingTime,
    sourceUrl: page.data.sourceUrl,
    sourceName: page.data.sourceName,
    featured: Boolean(page.data.featured),
  };
}

function compareNewsDesc(a: NewsItem, b: NewsItem): number {
  const dateDiff = b.date.localeCompare(a.date);
  if (dateDiff !== 0) return dateDiff;
  return b.slug.localeCompare(a.slug);
}

/**
 * Return all news articles sorted newest-first by `date` (YYYY-MM-DD).
 */
export function getAllNews(): NewsItem[] {
  return source.getPages().map(toNewsItem).sort(compareNewsDesc);
}

/**
 * Resolve the full Fumadocs MDX page object (with `data.body`, `data.toc`, etc.)
 * by slug string or slug segments array.
 */
export function getNewsBySlug(slug: string | string[] | undefined): NewsSourcePage | undefined {
  if (!slug) return undefined;
  const slugs = Array.isArray(slug) ? slug : slug.split('/').filter(Boolean);
  if (slugs.length === 0) return undefined;
  return source.getPage(slugs);
}

/**
 * Resolve plain serializable metadata for a single news article by slug.
 */
export function getNewsItemBySlug(slug: string | string[] | undefined): NewsItem | undefined {
  const page = getNewsBySlug(slug);
  return page ? toNewsItem(page) : undefined;
}

/**
 * Return all categories present across articles with counts and metadata,
 * ordered by canonical channel priority then alphabetically.
 */
export function getCategories(): CategorySummary[] {
  const counts = new Map<string, number>();
  for (const item of getAllNews()) {
    counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort(([a], [b]) => {
      const diff = categoryRank(a) - categoryRank(b);
      if (diff !== 0) return diff;
      return a.localeCompare(b, 'zh-CN');
    })
    .map(([name, count]) => ({
      name,
      count,
      meta: CATEGORY_META[name] ?? {
        name,
        enLabel: 'FRONTIER TECH',
        accent: 'var(--color-fd-primary)',
        description: `${name}领域前沿动态与深度工程洞察。`,
      },
    }));
}

/**
 * Return all tags across articles sorted by frequency descending, then name.
 */
export function getAllTags(): TagSummary[] {
  const counts = new Map<string, number>();
  for (const item of getAllNews()) {
    for (const tag of item.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .sort(([nameA, countA], [nameB, countB]) => {
      if (countB !== countA) return countB - countA;
      return nameA.localeCompare(nameB, 'zh-CN');
    })
    .map(([name, count]) => ({ name, count }));
}

/**
 * Return featured news articles sorted newest-first.
 * If `limit` is provided, caps the result count; falls back to latest non-featured
 * items only if no articles are marked `featured: true`.
 */
export function getFeaturedNews(limit?: number): NewsItem[] {
  const all = getAllNews();
  const featured = all.filter((item) => item.featured);
  const pool = featured.length > 0 ? featured : all;
  return typeof limit === 'number' ? pool.slice(0, limit) : pool;
}

/**
 * Return related articles scored by same category (+3) and shared tags (+2 each),
 * tie-broken by newest date.
 */
export function getRelatedNews(slug: string, limit = 3): NewsItem[] {
  const all = getAllNews();
  const current = all.find((item) => item.slug === slug);
  if (!current) return all.slice(0, limit);

  const tagSet = new Set(current.tags);

  return all
    .filter((item) => item.slug !== slug)
    .map((item) => {
      let score = item.category === current.category ? 3 : 0;
      for (const tag of item.tags) {
        if (tagSet.has(tag)) score += 2;
      }
      return { item, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return compareNewsDesc(a.item, b.item);
    })
    .slice(0, limit)
    .map((entry) => entry.item);
}

/**
 * Return previous (newer) and next (older) neighbours in chronological news order.
 */
export function getNewsNeighbours(slug: string): {
  previous?: NewsItem;
  next?: NewsItem;
} {
  const all = getAllNews();
  const index = all.findIndex((item) => item.slug === slug);
  if (index === -1) return {};
  return {
    previous: index > 0 ? all[index - 1] : undefined,
    next: index < all.length - 1 ? all[index + 1] : undefined,
  };
}
