import type { BaseLayoutProps, LinkItemType } from 'fumadocs-ui/layouts/shared';
import { Compass, Flame, Gift, Newspaper } from 'lucide-react';
import type { SVGProps } from 'react';

export const SITE_NAME = 'FumaPulse';
export const SITE_DESCRIPTION =
  '面向 AI 工程师与科研人员的前沿科技深度资讯平台，每小时自动追踪、校验并同步全球突破。';
export const GITHUB_REPO_URL =
  process.env.NEXT_PUBLIC_GITHUB_URL ?? 'https://github.com/fuma-nama/fumadocs';

/**
 * Fumadocs-inspired signature circular orbital brand mark.
 * Uses CSS variables (--color-fd-background / --color-fd-primary) so it adapts
 * cleanly across both the paper/ink landing palette and the docs reader theme.
 */
export function FumaPulseMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 180 180"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <circle
        cx="90"
        cy="90"
        r="86"
        fill="url(#fumapulse-orb-grad)"
        stroke="var(--color-fd-primary)"
        strokeWidth="6"
      />
      <path
        d="M36 96H64L78 60L102 122L116 86H144"
        stroke="var(--color-fd-foreground)"
        strokeWidth="10"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <defs>
        <linearGradient
          id="fumapulse-orb-grad"
          x1="24"
          y1="24"
          x2="156"
          y2="156"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="35%" stopColor="var(--color-fd-background)" />
          <stop offset="100%" stopColor="var(--color-fd-primary)" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export const navLinks: LinkItemType[] = [
  {
    text: '首页',
    url: '/',
    icon: <Compass className="size-4" />,
    active: 'url',
  },
  {
    text: '前沿资讯',
    url: '/news',
    icon: <Newspaper className="size-4" />,
    active: 'nested-url',
  },
  {
    text: '专题洞察',
    url: '/#insights',
    icon: <Flame className="size-4" />,
    active: 'none',
  },
  {
    text: '重置雷达',
    url: '/reset',
    icon: <Flame className="size-4" />,
    active: 'nested-url',
  },
  {
    text: '羊毛',
    url: '/freebies',
    icon: <Gift className="size-4" />,
    active: 'nested-url',
  },
];

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      url: '/',
      title: (
        <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
          <FumaPulseMark className="size-5 shrink-0" />
          <span>{SITE_NAME}</span>
        </span>
      ),
    },
    links: navLinks,
    githubUrl: GITHUB_REPO_URL,
  };
}
