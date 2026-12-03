import type { ReactNode } from 'react';
import Link from 'fumadocs-core/link';
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import {
  NavbarMenu,
  NavbarMenuContent,
  NavbarMenuLink,
  NavbarMenuTrigger,
} from 'fumadocs-ui/layouts/home/navbar';
import {
  Bot,
  Cpu,
  Flame,
  FlaskConical,
  GitBranch,
  Newspaper,
  Server,
  Sparkles,
} from 'lucide-react';
import { baseOptions } from '@/lib/layout.shared';
import { StatusBar } from '@/components/home/status-bar';

export default function HomeRouteLayout({ children }: { children: ReactNode }) {
  const base = baseOptions();

  return (
    <HomeLayout
      {...base}
      links={[
        {
          type: 'menu',
          on: 'menu',
          text: '前沿资讯',
          items: [
            {
              text: '全部资讯索引',
              url: '/news',
              icon: <Newspaper className="size-4" />,
            },
            {
              text: '基础模型',
              url: '/news?category=基础模型',
              icon: <Sparkles className="size-4" />,
            },
            {
              text: 'AI 基础设施',
              url: '/news?category=AI%20基础设施',
              icon: <Server className="size-4" />,
            },
            {
              text: '具身智能',
              url: '/news?category=具身智能',
              icon: <Bot className="size-4" />,
            },
            {
              text: '芯片与算力',
              url: '/news?category=芯片与算力',
              icon: <Cpu className="size-4" />,
            },
          ],
        },
        {
          type: 'custom',
          on: 'nav',
          children: (
            <NavbarMenu>
              <NavbarMenuTrigger>
                <Link href="/news">前沿资讯</Link>
              </NavbarMenuTrigger>
              <NavbarMenuContent>
                <NavbarMenuLink href="/news" className="md:row-span-2">
                  <div className="mb-3 flex h-24 flex-col justify-between border border-lp-line-strong bg-lp-ink p-3 text-lp-paper dark:bg-lp-paper dark:text-lp-ink">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                      <span className="size-2 rounded-full bg-lp-sun" />
                      FUMAPULSE INDEX
                    </span>
                    <span className="font-pixel text-sm leading-tight text-lp-yellow dark:text-lp-orange">
                      每小时自动同步
                    </span>
                  </div>
                  <p className="font-medium">全部前沿资讯</p>
                  <p className="text-sm text-fd-muted-foreground">
                    按分类频道与标签实时筛选，支持中英文 Cmd+K 静态检索。
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink href="/news?category=基础模型" className="lg:col-start-2">
                  <Sparkles className="mb-2 size-6 rounded-md bg-fd-primary p-1 text-fd-primary-foreground" />
                  <p className="font-medium">基础模型</p>
                  <p className="text-sm text-fd-muted-foreground">
                    旗舰大模型真刀真枪实测、选型横评与社区高赞深挖。
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink href="/news?category=AI%20基础设施" className="lg:col-start-2">
                  <Server className="mb-2 size-6 rounded-md bg-fd-primary p-1 text-fd-primary-foreground" />
                  <p className="font-medium">AI 基础设施</p>
                  <p className="text-sm text-fd-muted-foreground">
                    AI 编程工具、本地部署实操、API 成本拆解与工程避坑。
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink
                  href="/news?category=具身智能"
                  className="lg:col-start-3 lg:row-start-1"
                >
                  <Bot className="mb-2 size-6 rounded-md bg-fd-primary p-1 text-fd-primary-foreground" />
                  <p className="font-medium">具身智能</p>
                  <p className="text-sm text-fd-muted-foreground">
                    人形机器人出圈名场面、智能硬件新品与量产落地实况。
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink
                  href="/news?category=芯片与算力"
                  className="lg:col-start-3 lg:row-start-2"
                >
                  <Cpu className="mb-2 size-6 rounded-md bg-fd-primary p-1 text-fd-primary-foreground" />
                  <p className="font-medium">芯片与算力</p>
                  <p className="text-sm text-fd-muted-foreground">
                    消费级显卡选购争议、本地跑大模型性价比与算力真账。
                  </p>
                </NavbarMenuLink>

                <NavbarMenuLink
                  href="/news?category=开源生态"
                  className="flex-row items-center gap-3 md:col-span-2 lg:col-span-3"
                >
                  <GitBranch className="size-6 shrink-0 rounded-md bg-fd-primary p-1 text-fd-primary-foreground" />
                  <div>
                    <p className="font-medium">开源生态与前沿科研</p>
                    <p className="text-sm text-fd-muted-foreground">
                      GitHub 爆火开源 Agent、MCP 实战工作流与破圈科学新突破。
                    </p>
                  </div>
                  <FlaskConical className="ms-auto hidden size-4 text-fd-muted-foreground sm:block" />
                </NavbarMenuLink>
              </NavbarMenuContent>
            </NavbarMenu>
          ),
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
          text: 'MDX 排版',
          url: '/#mdx-press',
          active: 'none',
        },
        {
          text: '前沿频道',
          url: '/#channels',
          active: 'none',
        },
      ]}
      className="landing overflow-x-clip selection:bg-lp-yellow selection:text-lp-on-yellow sheet:[--fd-layout-width:calc(var(--lp-max)-2px-2*var(--lp-gutter)+32px)]"
    >
      <div
        data-sheet=""
        className="mx-auto w-full max-w-(--lp-max) flex-1 border-lp-line pb-(--lp-status-h) sheet:border-x"
      >
        {children}
      </div>
      <StatusBar />
    </HomeLayout>
  );
}
