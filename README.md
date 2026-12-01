# FumaPulse — AI 与前沿科技资讯站

**FumaPulse** 是基于 **Next.js App Router + Fumadocs** 打造的 AI 与前沿科技深度资讯站：完整继承 Fumadocs 的高质感排版、动态 TOC、中英文静态 `Cmd+K` 检索与明暗双主题视觉体系，默认以纯静态模式（`output: 'export'` → `out/`）部署至 **Cloudflare Pages**，并由 **GitHub Actions + Google Jules API** 每小时全自动完成热点采编、MDX 写作、校验构建、PR 自动合并与多渠道简报推送。

---

## 核心架构与自动化链路

```text
GitHub Actions (每小时整点 cron: '0 * * * *' / 手动 workflow_dispatch)
   │
   ├─ 1. 校验存量内容基线 (`node scripts/validate-news.mjs`)
   ├─ 2. 调用 Google Jules REST API (`jules.googleapis.com/v1alpha/sessions`)
   │     └─ 聚焦知乎热榜 / 小红书 AI / 虎扑数码 / HN / GitHub Trending 真实高热议题 → 去重 → 撰写实战向中文 MDX → 本地验证 → AUTO_CREATE_PR
   ├─ 3. Actions 独立检出 PR 分支并执行 `npm ci && node scripts/validate-news.mjs && npm run build`
   ├─ 4. 校验与构建 0 报错后自动 Squash 合并至 `main`（支持 Auto-Merge / 直接合并降级）
   ├─ 5. 始终输出 GitHub Step Summary 简报，并按配置推送 Telegram / 飞书 / Resend 邮件
   └─ 6. `main` 更新后由 Cloudflare Pages 自动触发静态构建与全球边缘发布
```

---

## GitHub Secrets 与仓库权限配置清单

进入 GitHub 仓库的 **Settings → Secrets and variables → Actions → Repository secrets** 配置以下密钥：

| Secret 名称 | 是否必填 | 说明 |
| --- | :---: | --- |
| `GEMINI_API_KEY` | **推荐（首选）** | Google AI Studio 免费 API Key（内置 Google Search Grounding 实时联网抓热榜；因 Google Jules 已于 2026-11-11 进入只读并将于 2026-12-31 停服，此项为最稳主力引擎） |
| `OPENAI_API_KEY` | 可选（备选引擎） | OpenAI / DeepSeek / 硅基流动 / OpenRouter 等兼容接口 Key（可配合 Repo Variables `OPENAI_BASE_URL` 与 `OPENAI_MODEL` 使用） |
| `JULES_API_KEY` | 兼容保留 | 原 Google Jules API Key（`jules.google.com` 于 2026-11-11 转为只读，工作流保留兼容并在配置 Gemini/OpenAI Key 时自动优先走新引擎） |
| `CLOUDFLARE_API_TOKEN` | 可选（自动部署） | 若未在 Cloudflare Dashboard 绑定 Git，可填具备 `Cloudflare Pages: Edit` 权限的 Token，每次 `main` 更新自动由 `.github/workflows/deploy-pages.yml` 部署至 `fumapulse.pages.dev` |
| `TELEGRAM_BOT_TOKEN` | 可选 | Telegram 机器人 Token（通过 `@BotFather` 获取）；未配置时自动跳过 |
| `TELEGRAM_CHAT_ID` | 可选 | 接收简报的 Telegram 会话 / 群组 / 频道 ID（与 `TELEGRAM_BOT_TOKEN` 成对配置） |
| `FEISHU_WEBHOOK_URL` | 可选 | 飞书自定义机器人 Webhook 地址，用于推送交互式卡片简报 |
| `FEISHU_WEBHOOK_SECRET` | 可选 | 飞书机器人安全设置中的签名密钥（配置后自动启用 `HMAC-SHA256` 加签校验） |
| `RESEND_API_KEY` | 可选 | Resend API Key（在 [resend.com](https://resend.com) 获取），用于发送 HTML + 纯文本邮件简报 |
| `RESEND_TO_EMAIL` | 可选 | 收件人邮箱地址（支持英文逗号分隔多个收件人；与 `RESEND_API_KEY` 成对配置） |
| `RESEND_FROM_EMAIL` | 可选 | 发件人地址（默认 `FumaPulse <onboarding@resend.dev>`；自定义域名需先在 Resend 验证） |

> **可选 Repository Variable**：在 **Settings → Secrets and variables → Actions → Variables** 中添加 `CLOUDFLARE_PAGES_URL`（如 `https://fumapulse.pages.dev`），通知简报会自动附带站点直达按钮。

### GitHub 仓库必选权限设置

为保证 Jules 自动创建 PR 且 GitHub Actions 能顺利启用 Auto-Merge / 自动合入 `main`，请开启以下两项设置：

1. **Settings → General → Pull Requests**：
   - 勾选 **Allow auto-merge**
   - 勾选 **Allow squash merging**
   - 建议勾选 **Automatically delete head branches**
2. **Settings → Actions → General → Workflow permissions**：
   - 选择 **Read and write permissions**
   - 勾选 **Allow GitHub Actions to create and approve pull requests**
3. **Google Jules 仓库授权**：
   - 登录 [jules.google.com](https://jules.google.com) 并连接本 GitHub 仓库，使 `/v1alpha/sources` 可自动发现该仓库。

---

## Cloudflare Pages 部署配置

在 Cloudflare Dashboard 中选择 **Workers & Pages → Create → Pages → Connect to Git**，关联本仓库的 `main` 分支并按如下参数配置：

| 配置项 | 推荐值 |
| --- | --- |
| **Framework preset** | `Next.js (Static HTML Export)` |
| **Production branch** | `main` |
| **Build command** | `npm run build` |
| **Build output directory** | `out` |
| **Environment variable** | `NODE_VERSION` = `20` |

> 本项目在 `next.config.*` 中启用了 `output: 'export'` 与 `images: { unoptimized: true }`，静态搜索索引与所有资讯页面均在构建期预生成到 `out/`，无需 Cloudflare Functions 或任何后端服务器。

---

## 本地开发与校验

环境要求：**Node.js 20+** 与 **npm**。

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器
npm run dev

# 3. 校验 content/news/*.mdx 格式、Frontmatter 与去重规则
node scripts/validate-news.mjs

# 4. 输出 JSON 格式的当前文章清单（供自动化流水线比对）
node scripts/validate-news.mjs --json

# 5. 执行生产级静态导出构建（产物输出至 out/）
npm run build

# 6. 本地演练通知简报与 Jules 触发（不发起真实 API 请求）
node scripts/trigger-jules.mjs --dry-run
node scripts/notify-sync.mjs --dry-run
```

---

## MDX 内容契约速查 (`content/news/`)

所有资讯文章均扁平存放于 `content/news/` 目录，**无需手动维护 `meta.json`**，侧边栏目录树与静态搜索会自动按分类和日期聚合。

- **文件命名**：`content/news/YYYY-MM-DD-<kebab-case-slug>.mdx`（小写字母、数字与连字符）
- **允许的 `category` 取值**：
  `基础模型` | `AI 基础设施` | `具身智能` | `开源生态` | `前沿科研` | `芯片与算力`

### 标准 Frontmatter 模板

```yaml
---
title: "文章标题"
description: "1–2 句精炼中文导语摘要，概括核心技术进展与影响"
date: "2026-12-02"
category: "基础模型"
tags: ["LLM", "推理优化", "开源"]
readingTime: "6 分钟"
sourceUrl: "https://example.com/original-announcement"
sourceName: "权威信源名称"
featured: false
---
```

正文支持多级标题（`##` / `###`，自动生成右侧滚动高亮 TOC）、语法高亮代码块、Markdown 对比表格以及 Fumadocs MDX 组件（`<Callout>`、`<Cards>`、`<Tabs>`、`<Steps>` 等）。

---

## 自动化运维文件一览

- [`.github/workflows/hourly-jules-sync.yml`](.github/workflows/hourly-jules-sync.yml)：每小时自动同步、PR 独立验证构建、自动合并与多渠道简报工作流（支持 `workflow_dispatch` 的 `dry_run` 与 `max_articles` 参数）。
- [`scripts/validate-news.mjs`](scripts/validate-news.mjs)：零依赖 MDX Frontmatter、去重与标签完整性校验器（支持 `--json` 与 `--allow-empty`）。
- [`scripts/trigger-jules.mjs`](scripts/trigger-jules.mjs)：零依赖 Google Jules API 触发与轮询脚本，自动匹配已连接仓库、注入高热社区采编指令（覆盖知乎热榜、小红书 AI 热门、虎扑数码科技、Hacker News 与 GitHub Trending，严禁枯燥编造学术黑话）并输出 PR 元数据。
- [`scripts/notify-sync.mjs`](scripts/notify-sync.mjs)：零依赖简报生成器，始终写入 `$GITHUB_STEP_SUMMARY`，并自动检测推送 Telegram、飞书卡片与 Resend 邮件（支持 `--dry-run`）。
