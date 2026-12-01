import Link from 'next/link';
import { GITHUB_REPO_URL } from '@/lib/layout.shared';
import { cn } from '@/lib/cn';
import { Command } from './command';
import { StartStage } from './crt/stage';
import { Figure, FigureHeader } from './figure';
import { SearchTriggerButton } from './search-button';
import { Wordmark } from './wordmark';

const FOOTER_LINKS = [
  { text: '全部资讯', href: '/news' },
  { text: '基础模型', href: '/news?category=基础模型' },
  { text: 'AI 基础设施', href: '/news?category=AI%20基础设施' },
  { text: '具身智能', href: '/news?category=具身智能' },
  { text: '芯片与算力', href: '/news?category=芯片与算力' },
  { text: 'GitHub', href: GITHUB_REPO_URL, external: true },
];

const BUTTON_CLASS =
  'inline-flex h-11 items-center justify-center border border-lp-line-strong px-4 text-sm font-medium transition-none hover:bg-lp-ink hover:text-lp-paper focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-lp-ink';

/**
 * Direct port of fumadocs.dev sections/start/index.tsx:
 * - Pinned 230svh WebGL2 3D Retro CRT Computer progressive zoom-out reveal (<StartStage>)
 * - CTA block smoothly revealing beside the 3D terminal as the camera pulls out of the glass
 * - Falling-glyph interactive sand-hourglass `FumaPulse` <Wordmark /> footer
 */
export function StartSection() {
  return (
    <Figure
      id="start"
      aria-label="3D 终端"
      status="awaiting input · scroll to zoom out of CRT terminal"
    >
      <StartStage>
        <FigureHeader
          title={[
            '把',
            { term: '全球 AI 热议' },
            '装进你的极简终端，每小时自动演进。',
          ]}
        />
        <Command
          command="npx fumapulse sync --trending"
          className="w-full"
        />
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:*:min-w-max sm:*:flex-1">
          <Link href="/news" className={cn(BUTTON_CLASS, 'bg-lp-yellow text-lp-on-yellow')}>
            浏览全部前沿资讯
          </Link>
          <SearchTriggerButton
            shortcut
            className={cn(BUTTON_CLASS, 'bg-lp-paper text-lp-ink')}
          >
            打开全文检索
          </SearchTriggerButton>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            className={cn(BUTTON_CLASS, 'bg-lp-paper text-lp-ink')}
          >
            Star on GitHub
          </a>
        </div>
      </StartStage>

      <footer className="border-t border-lp-line pt-10">
        <Wordmark />
        <div className="flex flex-wrap items-center justify-between gap-3 px-(--lp-gutter) pt-4 pb-8">
          <nav aria-label="页脚导航" className="-mx-2.5 flex flex-wrap text-sm text-lp-ink">
            {FOOTER_LINKS.map((link) => (
              <Link
                key={link.text}
                href={link.href}
                target={link.external ? '_blank' : undefined}
                rel={link.external ? 'noreferrer noopener' : undefined}
                className="inline-flex h-9 items-center px-2.5 transition-none hover:bg-lp-ink hover:text-lp-paper focus-visible:bg-lp-ink focus-visible:text-lp-paper focus-visible:outline-hidden"
              >
                {link.text}
              </Link>
            ))}
          </nav>
          <p className="text-sm text-lp-ink-2">
            FumaPulse · 基于{' '}
            <a
              href="https://www.fumadocs.dev/"
              target="_blank"
              rel="noreferrer noopener"
              className="underline decoration-lp-line-strong underline-offset-4 hover:text-lp-ink"
            >
              Fumadocs
            </a>{' '}
            设计语言构建，Cloudflare Pages 全球边缘分发。
          </p>
        </div>
      </footer>
    </Figure>
  );
}
