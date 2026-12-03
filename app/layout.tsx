import './global.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Geist, Geist_Pixel, JetBrains_Mono, Noto_Sans_SC } from 'next/font/google';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { CATEGORY_ORDER } from '@/lib/source';
import { SITE_DESCRIPTION, SITE_NAME } from '@/lib/layout.shared';
import { LunarAIDrawer } from '@/components/ai/lunar-ai-drawer';

const geist = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const notoSansSC = Noto_Sans_SC({
  variable: '--font-noto-sc',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const mono = JetBrains_Mono({
  variable: '--font-mono',
  subsets: ['latin'],
});

const pixel = Geist_Pixel({
  variable: '--font-geist-pixel',
  subsets: ['latin'],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: {
    template: `%s | ${SITE_NAME}`,
    default: `${SITE_NAME} — AI 与前沿科技深度资讯`,
  },
  description: SITE_DESCRIPTION,
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }],
    shortcut: '/favicon.svg',
  },
  keywords: [
    'AI 新闻',
    '前沿科技',
    '大模型',
    '具身智能',
    'AI 基础设施',
    '开源生态',
    '芯片与算力',
    'FumaPulse',
  ],
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f2f0ea' },
    { media: '(prefers-color-scheme: dark)', color: '#0d0d0c' },
  ],
};

const searchCategoryTags = CATEGORY_ORDER.map((category) => ({
  name: category,
  value: category,
}));

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="zh-CN"
      className={`${geist.variable} ${notoSansSC.variable} ${mono.variable} ${pixel.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col antialiased">
        <RootProvider
          theme={{
            attribute: 'class',
            defaultTheme: 'system',
            enableSystem: true,
            hotKey: 'd',
          }}
          search={{
            links: [
              ['全部前沿资讯', '/news'],
              ['返回首页', '/'],
            ],
            options: {
              type: 'static',
              api: '/api/search',
              allowClear: true,
              tags: searchCategoryTags,
            },
          }}
          i18n={{
            locale: 'zh-CN',
            translations: {
              search: '搜索 AI 前沿资讯、模型、算力...',
              searchNoResult: '未找到匹配资讯，试试换个关键词',
              toc: '本文目录',
              tocNoHeadings: '暂无章节目录',
              lastUpdate: '最后更新',
              chooseLanguage: '选择语言',
              nextPage: '下一篇',
              previousPage: '上一篇',
              chooseTheme: '切换主题',
              editOnGithub: '在 GitHub 上查看',
            },
          }}
        >
          {children}
          <LunarAIDrawer />
        </RootProvider>
      </body>
    </html>
  );
}
