import { news } from 'fumadocs-mdx:collections/server';
import { loader, type InferPageType, type LoaderPlugin } from 'fumadocs-core/source';
import type * as PageTree from 'fumadocs-core/page-tree';

export const CATEGORY_ORDER = [
  '基础模型',
  'AI 基础设施',
  '芯片与算力',
  '开源生态',
  '具身智能',
  '前沿科研',
] as const;

export type NewsCategory = (typeof CATEGORY_ORDER)[number] | (string & {});

export interface CategoryMeta {
  name: string;
  enLabel: string;
  accent: string;
  description: string;
}

export const CATEGORY_META: Record<string, CategoryMeta> = {
  基础模型: {
    name: '基础模型',
    enLabel: 'FOUNDATION MODELS',
    accent: 'var(--color-lp-orange, #af4204)',
    description: '稀疏架构、测试时推理扩展、多模态原生模型与长上下文前沿突破。',
  },
  'AI 基础设施': {
    name: 'AI 基础设施',
    enLabel: 'AI INFRASTRUCTURE',
    accent: 'var(--color-fd-info, #3b82f6)',
    description: '推理调度引擎、PD 分离、分布式训练框架与大规模 KV 缓存网络。',
  },
  芯片与算力: {
    name: '芯片与算力',
    enLabel: 'SILICON & COMPUTE',
    accent: 'var(--color-lp-sun, #f25c05)',
    description: '下一代 AI 加速器、HBM4、微缩放量化单元与共封装光学互联。',
  },
  开源生态: {
    name: '开源生态',
    enLabel: 'OPEN ECOSYSTEM',
    accent: 'var(--color-fd-success, #22c55e)',
    description: '开放智能体协议、工具互操作标准、权重开源社区与安全沙箱实践。',
  },
  具身智能: {
    name: '具身智能',
    enLabel: 'EMBODIED AI',
    accent: 'var(--color-fd-warning, #eab308)',
    description: 'VLA 视觉-语言-动作模型、物理世界模型与高频灵巧操作闭环控制。',
  },
  前沿科研: {
    name: '前沿科研',
    enLabel: 'AI FOR SCIENCE',
    accent: 'var(--color-fd-idea, #a855f7)',
    description: '形式化定理证明、科学扩散生成模型与自动化实验室材料发现。',
  },
};

export function categoryRank(category: string): number {
  const idx = CATEGORY_ORDER.indexOf(category as (typeof CATEGORY_ORDER)[number]);
  return idx === -1 ? CATEGORY_ORDER.length : idx;
}

function newsCategoryTreePlugin(): LoaderPlugin {
  return {
    name: 'fumapulse-category-tree',
    transformPageTree: {
      root(root) {
        const entries: Array<{
          item: PageTree.Item;
          date: string;
          category: string;
          url: string;
        }> = [];

        const collect = (nodes: PageTree.Node[]) => {
          for (const node of nodes) {
            if (node.type === 'page') {
              const file = node.$ref ? this.storage.read(node.$ref) : undefined;
              const data =
                file && file.format === 'page'
                  ? (file.data as {
                      title?: string;
                      date?: string;
                      category?: string;
                    })
                  : undefined;

              entries.push({
                item: {
                  ...node,
                  name: data?.title ?? node.name,
                },
                date: data?.date ?? '1970-01-01',
                category: data?.category ?? '前沿动态',
                url: node.url,
              });
            } else if (node.type === 'folder') {
              if (node.index) collect([node.index]);
              collect(node.children);
            }
          }
        };

        collect(root.children);

        const grouped = new Map<string, typeof entries>();
        for (const entry of entries) {
          const list = grouped.get(entry.category) ?? [];
          list.push(entry);
          grouped.set(entry.category, list);
        }

        const sortedCategories = Array.from(grouped.keys()).sort((a, b) => {
          const diff = categoryRank(a) - categoryRank(b);
          if (diff !== 0) return diff;
          return a.localeCompare(b, 'zh-CN');
        });

        const children: PageTree.Node[] = [
          {
            type: 'page',
            $id: 'news:index',
            name: '全部资讯 / 索引',
            url: '/news',
          },
          {
            type: 'separator',
            $id: 'news:channels',
            name: '前沿频道',
          },
          ...sortedCategories.map((category): PageTree.Folder => {
            const list = grouped.get(category) ?? [];
            list.sort((a, b) => {
              const dateDiff = b.date.localeCompare(a.date);
              if (dateDiff !== 0) return dateDiff;
              return b.url.localeCompare(a.url);
            });

            return {
              type: 'folder',
              $id: `news:category:${category}`,
              name: category,
              defaultOpen: true,
              collapsible: false,
              children: list.map((entry) => entry.item),
            };
          }),
        ];

        return {
          ...root,
          $id: root.$id ?? 'news:root',
          name: 'FumaPulse 资讯',
          children,
        };
      },
    },
  };
}

export const source = loader({
  baseUrl: '/news',
  source: news.toFumadocsSource(),
  plugins: [newsCategoryTreePlugin()],
});

export type NewsSourcePage = InferPageType<typeof source>;

export function getNewsPageTree(): PageTree.Root {
  return source.getPageTree();
}
