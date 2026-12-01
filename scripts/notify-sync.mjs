#!/usr/bin/env node
/**
 * FumaPulse Sync Briefing & Multi-Channel Notifier
 *
 * Always writes a structured Markdown briefing to `$GITHUB_STEP_SUMMARY` (when set),
 * and automatically pushes to any configured notification channels:
 *   - Telegram Bot  (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID)
 *   - 飞书 Webhook   (FEISHU_WEBHOOK_URL + optional FEISHU_WEBHOOK_SECRET)
 *   - Resend Email  (RESEND_API_KEY + RESEND_TO_EMAIL + optional RESEND_FROM_EMAIL)
 *
 * Pure Node.js 20+ (zero external npm dependencies).
 *
 * Usage:
 *   node scripts/notify-sync.mjs
 *   node scripts/notify-sync.mjs --dry-run
 *   node scripts/notify-sync.mjs --dry-run --summary-file /tmp/summary.md
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseFrontmatter, scanNewsDirectory } from './validate-news.mjs';

const HTTP_TIMEOUT_MS = 15_000;
const DEFAULT_REPORT_PATH = '/tmp/.jules-sync-report.json';
const DEFAULT_RESEND_FROM = 'FumaPulse <onboarding@resend.dev>';

function isTruthy(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

function readJsonSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.warn(`⚠️  Failed to parse JSON file ${filePath}: ${err.message}`);
    return null;
  }
}

function formatTimestamps(date = new Date()) {
  const formatTz = (timeZone) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const hour = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second}`;
  };

  return {
    utc: `${formatTz('UTC')} UTC`,
    shanghai: `${formatTz('Asia/Shanghai')} CST (Asia/Shanghai)`,
    iso: date.toISOString(),
  };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseFileList(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[\r\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parse a single MDX news article from disk for title, description, and metadata.
 */
function parseNewsFile(relOrAbsPath) {
  const fullPath = path.isAbsolute(relOrAbsPath)
    ? relOrAbsPath
    : path.resolve(process.cwd(), relOrAbsPath);
  if (!fs.existsSync(fullPath)) return null;

  try {
    const raw = fs.readFileSync(fullPath, 'utf8');
    const { data } = parseFrontmatter(raw);
    const filename = path.basename(fullPath);
    return {
      filename,
      slug: filename.replace(/\.mdx$/, ''),
      path: path.relative(process.cwd(), fullPath).replace(/\\/g, '/'),
      title: typeof data.title === 'string' ? data.title.trim() : filename,
      description: typeof data.description === 'string' ? data.description.trim() : '',
      date: typeof data.date === 'string' ? data.date.trim() : '',
      category: typeof data.category === 'string' ? data.category.trim() : '',
      tags: Array.isArray(data.tags) ? data.tags.map((t) => String(t).trim()).filter(Boolean) : [],
      readingTime: typeof data.readingTime === 'string' ? data.readingTime.trim() : '',
      sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl.trim() : '',
      sourceName: typeof data.sourceName === 'string' ? data.sourceName.trim() : '',
      featured: Boolean(data.featured),
    };
  } catch (err) {
    console.warn(`⚠️  Could not parse frontmatter of ${relOrAbsPath}: ${err.message}`);
    return null;
  }
}

/**
 * Collect changed files and newly added articles from workflow artifacts or disk.
 */
function collectChangedAndAddedArticles({ dryRun, changedFilesArg, baselinePath, currentPath }) {
  const changedSet = new Set();

  for (const item of parseFileList(changedFilesArg || process.env.CHANGED_FILES)) {
    changedSet.add(item.replace(/\\/g, '/'));
  }

  const changedFilesFile = process.env.CHANGED_FILES_PATH || '/tmp/pr-changed-files.txt';
  if (fs.existsSync(changedFilesFile)) {
    const content = fs.readFileSync(changedFilesFile, 'utf8');
    for (const item of parseFileList(content)) {
      changedSet.add(item.replace(/\\/g, '/'));
    }
  }

  const baseline = readJsonSafe(baselinePath || process.env.BASELINE_INVENTORY_JSON);
  const current = readJsonSafe(currentPath || process.env.CURRENT_INVENTORY_JSON);
  const baselineFilenames = new Set(
    Array.isArray(baseline?.articles) ? baseline.articles.map((a) => a.filename) : []
  );

  const addedMap = new Map();

  // 1. Parse MDX files explicitly listed in changed files directly from disk
  for (const filePath of changedSet) {
    if (filePath.startsWith('content/news/') && filePath.endsWith('.mdx')) {
      const parsed = parseNewsFile(filePath);
      if (parsed) {
        addedMap.set(parsed.filename, parsed);
      }
    }
  }

  // 2. Also diff current inventory against baseline inventory (catches newly added articles)
  const currentArticles = Array.isArray(current?.articles)
    ? current.articles
    : baseline
      ? scanNewsDirectory()
      : [];

  if (baseline) {
    for (const article of currentArticles) {
      if (!baselineFilenames.has(article.filename)) {
        const fromDisk = parseNewsFile(article.path || path.join('content/news', article.filename));
        const finalArticle = fromDisk || article;
        addedMap.set(finalArticle.filename, finalArticle);
        changedSet.add(finalArticle.path || `content/news/${finalArticle.filename}`);
      }
    }
  }

  // 3. In bare `--dry-run` mode with no PR diff supplied, preview up to 2 real articles from `content/news/`
  let isDryRunPreviewSample = false;
  if (dryRun && addedMap.size === 0 && changedSet.size === 0) {
    const existing = scanNewsDirectory();
    if (existing.length > 0) {
      isDryRunPreviewSample = true;
      for (const sample of existing.slice(0, 2)) {
        addedMap.set(sample.filename, sample);
        changedSet.add(sample.path || `content/news/${sample.filename}`);
      }
    }
  }

  return {
    changedFiles: Array.from(changedSet).sort(),
    addedArticles: Array.from(addedMap.values()),
    isDryRunPreviewSample,
  };
}

/**
 * Resolve overall status and human-readable Chinese labels.
 */
function buildStatusSummary(ctx) {
  const validateMap = {
    passed: '✅ 通过 (`node scripts/validate-news.mjs`)',
    failed: '❌ 校验失败',
    skipped: '⏭️ 未触发（无新增 PR 或演练模式）',
  };
  const buildMap = {
    passed: '✅ 构建成功 (`npm run build` → `out/`)',
    failed: '❌ 构建失败',
    skipped: '⏭️ 未触发（无新增 PR 或演练模式）',
  };
  const mergeMap = {
    auto_merged: '🔀 已开启 Auto-Merge（状态检查通过后自动 Squash 合并至 `main`）',
    merged: '✅ 已自动 Squash 合并至 `main` 并清理分支',
    failed: '❌ 自动合并失败（请人工检查 PR 状态）',
    skipped: '⏭️ 已跳过合并（演练模式或未通过前置校验）',
    none: 'ℹ️ 本次无新建 PR，无需合并',
  };

  let overallCode = 'success';
  let overallLabel = '✅ 同步成功';
  let cardTemplate = 'green';

  if (ctx.dryRun) {
    overallCode = 'dry_run';
    overallLabel = '🧪 演练模式 (Dry Run)';
    cardTemplate = 'blue';
  } else if (
    ctx.julesStatus === 'failed' ||
    ctx.validateStatus === 'failed' ||
    ctx.buildStatus === 'failed' ||
    ctx.mergeStatus === 'failed' ||
    ctx.jobStatus === 'failure' ||
    ctx.jobStatus === 'cancelled'
  ) {
    overallCode = 'failed';
    overallLabel = '❌ 同步异常（需要关注）';
    cardTemplate = 'red';
  } else if (!ctx.prUrl && ctx.addedArticles.length === 0) {
    overallCode = 'no_changes';
    overallLabel = 'ℹ️ 同步完成（本时段无新增热点）';
    cardTemplate = 'turquoise';
  }

  let cloudflareNote = '未触发部署（`main` 分支无新增提交）';
  if (ctx.dryRun) {
    cloudflareNote = '演练模式未合入 `main`，不触发 Cloudflare Pages 部署';
  } else if (ctx.mergeStatus === 'merged') {
    cloudflareNote = ctx.siteUrl
      ? `已合入 \`main\` 分支，Cloudflare Pages 自动构建发布中 → ${ctx.siteUrl}`
      : '已合入 `main` 分支，Cloudflare Pages 将自动触发静态导出与全球边缘部署';
  } else if (ctx.mergeStatus === 'auto_merged') {
    cloudflareNote = '已启用 Auto-Merge，PR 合入 `main` 后 Cloudflare Pages 将自动触发部署';
  } else if (overallCode === 'failed') {
    cloudflareNote = '构建或合并未成功，已阻止不健康变更合入 `main`，线上站点不受影响';
  }

  return {
    overallCode,
    overallLabel,
    cardTemplate,
    validateLabel: validateMap[ctx.validateStatus] || ctx.validateStatus,
    buildLabel: buildMap[ctx.buildStatus] || ctx.buildStatus,
    mergeLabel: mergeMap[ctx.mergeStatus] || ctx.mergeStatus,
    cloudflareNote,
  };
}

/**
 * Render the canonical GitHub Step Summary Markdown briefing.
 */
export function renderMarkdownSummary(ctx, status) {
  const lines = [];

  lines.push(`# FumaPulse 每小时 AI 资讯同步简报`);
  lines.push('');
  lines.push(`> **同步状态**：${status.overallLabel}`);
  if (ctx.repository) {
    lines.push(`> **目标仓库**：\`${ctx.repository}\``);
  }
  lines.push('');

  // 1. 【执行时间】
  lines.push('## 【执行时间】');
  lines.push('');
  lines.push(`- **北京时间 (CST)**：\`${ctx.timestamps.shanghai}\``);
  lines.push(`- **标准时间 (UTC)**：\`${ctx.timestamps.utc}\``);
  if (ctx.durationSeconds > 0) {
    lines.push(`- **Jules 耗时**：\`${ctx.durationSeconds}s\``);
  }
  lines.push('');

  // 2. 【新增新闻标题与摘要】
  lines.push('## 【新增新闻标题与摘要】');
  lines.push('');
  if (ctx.isDryRunPreviewSample) {
    lines.push('> ℹ️ 当前为本地 `--dry-run` 演练预览，以下展示从 `content/news/` 实时解析的最新文章样例。');
    lines.push('');
  }

  if (ctx.addedArticles.length === 0) {
    lines.push('_本次同步未产生新增 MDX 新闻文章。_');
  } else {
    ctx.addedArticles.forEach((article, idx) => {
      const metaParts = [];
      if (article.category) metaParts.push(`分类：\`${article.category}\``);
      if (article.date) metaParts.push(`日期：\`${article.date}\``);
      if (article.readingTime) metaParts.push(`阅读：${article.readingTime}`);
      if (article.sourceName) {
        metaParts.push(
          article.sourceUrl
            ? `来源：[${article.sourceName}](${article.sourceUrl})`
            : `来源：${article.sourceName}`
        );
      }

      lines.push(`### ${idx + 1}. ${article.title || article.filename}`);
      if (metaParts.length > 0) {
        lines.push(`- ${metaParts.join(' · ')}`);
      }
      if (article.description) {
        lines.push(`- **摘要**：${article.description}`);
      }
      lines.push(`- **文件**：\`${article.path || `content/news/${article.filename}`}\``);
      lines.push('');
    });
  }

  // 3. 【变更文件列表】
  lines.push('## 【变更文件列表】');
  lines.push('');
  if (ctx.changedFiles.length === 0) {
    lines.push('- _无文件变更_');
  } else {
    for (const file of ctx.changedFiles) {
      lines.push(`- \`${file}\``);
    }
  }
  lines.push('');

  // 4. 【构建与合并结果】
  lines.push('## 【构建与合并结果】');
  lines.push('');
  lines.push('| 检查项 | 结果 |');
  lines.push('| --- | --- |');
  lines.push(`| 整体结果 | ${status.overallLabel} |`);
  lines.push(`| 内容规范校验 | ${status.validateLabel} |`);
  lines.push(`| 静态导出构建 | ${status.buildLabel} |`);
  lines.push(`| PR 与自动合并 | ${status.mergeLabel} |`);
  lines.push(
    `| Pull Request | ${
      ctx.prUrl
        ? `[#${ctx.prNumber || 'PR'} ${ctx.prTitle || '查看详情'}](${ctx.prUrl})`
        : '_无新建 PR_'
    } |`
  );
  if (ctx.julesSessionUrl) {
    lines.push(`| Google Jules 会话 | [查看 Jules Session](${ctx.julesSessionUrl}) |`);
  }
  if (ctx.workflowRunUrl) {
    lines.push(`| GitHub Actions 日志 | [查看本次运行](${ctx.workflowRunUrl}) |`);
  }
  lines.push(`| Cloudflare Pages | ${status.cloudflareNote} |`);

  if (ctx.errorMessage) {
    lines.push('');
    lines.push('### 错误详情');
    lines.push('```text');
    lines.push(ctx.errorMessage);
    lines.push('```');
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Render Telegram HTML message (<= 4000 chars).
 */
function renderTelegramHtml(ctx, status) {
  const parts = [];
  parts.push(`<b>FumaPulse 每小时 AI 资讯同步简报</b>`);
  parts.push(`${escapeHtml(status.overallLabel)}`);
  parts.push('');
  parts.push(`<b>【执行时间】</b>`);
  parts.push(`• 北京时间：<code>${escapeHtml(ctx.timestamps.shanghai)}</code>`);
  parts.push(`• UTC 时间：<code>${escapeHtml(ctx.timestamps.utc)}</code>`);
  parts.push('');
  parts.push(`<b>【新增新闻标题与摘要】</b>`);

  if (ctx.addedArticles.length === 0) {
    parts.push('• 本次同步无新增新闻文章');
  } else {
    ctx.addedArticles.forEach((article, idx) => {
      const cat = article.category ? `[${escapeHtml(article.category)}] ` : '';
      parts.push(`${idx + 1}. ${cat}<b>${escapeHtml(article.title)}</b>`);
      if (article.description) {
        parts.push(`   ${escapeHtml(article.description)}`);
      }
      if (article.sourceUrl) {
        parts.push(
          `   来源：<a href="${escapeHtml(article.sourceUrl)}">${escapeHtml(article.sourceName || article.sourceUrl)}</a>`
        );
      }
    });
  }

  parts.push('');
  parts.push(`<b>【变更文件列表】</b>`);
  if (ctx.changedFiles.length === 0) {
    parts.push('• 无文件变更');
  } else {
    for (const file of ctx.changedFiles.slice(0, 15)) {
      parts.push(`• <code>${escapeHtml(file)}</code>`);
    }
    if (ctx.changedFiles.length > 15) {
      parts.push(`• ...共 ${ctx.changedFiles.length} 个文件`);
    }
  }

  parts.push('');
  parts.push(`<b>【构建与合并结果】</b>`);
  parts.push(`• 校验：${escapeHtml(status.validateLabel.replace(/`/g, ''))}`);
  parts.push(`• 构建：${escapeHtml(status.buildLabel.replace(/`/g, ''))}`);
  parts.push(`• 合并：${escapeHtml(status.mergeLabel.replace(/`/g, ''))}`);
  parts.push(`• 部署：${escapeHtml(status.cloudflareNote.replace(/`/g, ''))}`);
  if (ctx.prUrl) {
    parts.push(`• PR：<a href="${escapeHtml(ctx.prUrl)}">#${escapeHtml(ctx.prNumber || 'PR')} ${escapeHtml(ctx.prTitle || '查看 PR')}</a>`);
  }
  if (ctx.workflowRunUrl) {
    parts.push(`• 日志：<a href="${escapeHtml(ctx.workflowRunUrl)}">GitHub Actions Run</a>`);
  }
  if (ctx.errorMessage) {
    parts.push(`• 错误：<code>${escapeHtml(ctx.errorMessage.slice(0, 300))}</code>`);
  }

  const text = parts.join('\n');
  return text.length > 3950 ? `${text.slice(0, 3920)}\n...（内容已截断）` : text;
}

/**
 * Render Feishu Interactive Card payload with optional HMAC-SHA256 signature.
 */
function buildFeishuPayload(ctx, status, secret) {
  const articlesMd =
    ctx.addedArticles.length === 0
      ? '本次同步无新增新闻文章。'
      : ctx.addedArticles
          .map((a, idx) => {
            const cat = a.category ? `\`${a.category}\` ` : '';
            const desc = a.description ? `\n> ${a.description}` : '';
            return `**${idx + 1}. ${cat}${a.title}**${desc}`;
          })
          .join('\n\n');

  const filesMd =
    ctx.changedFiles.length === 0
      ? '无文件变更'
      : ctx.changedFiles
          .slice(0, 15)
          .map((f) => `- \`${f}\``)
          .join('\n') +
        (ctx.changedFiles.length > 15 ? `\n- ...共 ${ctx.changedFiles.length} 个文件` : '');

  const buildMd = [
    `**整体状态**：${status.overallLabel}`,
    `**内容校验**：${status.validateLabel}`,
    `**静态构建**：${status.buildLabel}`,
    `**PR 合并**：${status.mergeLabel}`,
    `**Cloudflare Pages**：${status.cloudflareNote}`,
    ctx.errorMessage ? `**错误信息**：\`${ctx.errorMessage.slice(0, 300)}\`` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const actions = [];
  if (ctx.prUrl) {
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: `查看 PR #${ctx.prNumber || ''}`.trim() },
      type: 'primary',
      url: ctx.prUrl,
    });
  }
  if (ctx.workflowRunUrl) {
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: 'Actions 运行日志' },
      type: 'default',
      url: ctx.workflowRunUrl,
    });
  }
  if (ctx.siteUrl) {
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '访问 FumaPulse' },
      type: 'default',
      url: ctx.siteUrl,
    });
  }

  const elements = [
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**【执行时间】**\n北京时间：${ctx.timestamps.shanghai}\nUTC 时间：${ctx.timestamps.utc}`,
      },
    },
    { tag: 'hr' },
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**【新增新闻标题与摘要】**\n${articlesMd}`,
      },
    },
    { tag: 'hr' },
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**【变更文件列表】**\n${filesMd}`,
      },
    },
    { tag: 'hr' },
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**【构建与合并结果】**\n${buildMd}`,
      },
    },
  ];

  if (actions.length > 0) {
    elements.push({ tag: 'action', actions });
  }

  const payload = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        title: {
          tag: 'plain_text',
          content: `FumaPulse 资讯同步简报 · ${status.overallLabel}`,
        },
        template: status.cardTemplate,
      },
      elements,
    },
  };

  if (secret) {
    // Official Feishu custom bot webhook signature:
    // HmacSHA256(key = `${timestamp}\n${secret}`, message = "") -> Base64
    const timestamp = String(Math.floor(Date.now() / 1000));
    const stringToSign = `${timestamp}\n${secret}`;
    const sign = crypto
      .createHmac('sha256', stringToSign)
      .update('')
      .digest('base64');
    payload.timestamp = timestamp;
    payload.sign = sign;
  }

  return payload;
}

/**
 * Render clean HTML & plain-text email digest for Resend.
 */
function buildResendPayload(ctx, status, { from, toList }) {
  const subject = `[FumaPulse] 资讯同步简报 (${ctx.timestamps.shanghai.slice(0, 16)}) - ${
    ctx.addedArticles.length > 0
      ? `新增 ${ctx.addedArticles.length} 篇`
      : status.overallLabel.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+\s*/, '')
  }`;

  const articlesHtml =
    ctx.addedArticles.length === 0
      ? '<p style="color:#6b7280;margin:0;">本次同步未产生新增新闻文章。</p>'
      : ctx.addedArticles
          .map(
            (a, idx) => `
          <div style="border:1px solid #e5e7eb;border-radius:8px;padding:12px 16px;margin-bottom:10px;background:#fafafa;">
            <div style="font-size:15px;font-weight:600;color:#111827;margin-bottom:4px;">
              ${idx + 1}. ${a.category ? `<span style="display:inline-block;background:#eef2ff;color:#3730a3;font-size:12px;padding:2px 8px;border-radius:999px;margin-right:6px;">${escapeHtml(a.category)}</span>` : ''}${escapeHtml(a.title)}
            </div>
            ${a.description ? `<p style="font-size:13px;color:#374151;line-height:1.6;margin:6px 0;">${escapeHtml(a.description)}</p>` : ''}
            <div style="font-size:12px;color:#6b7280;">
              ${a.date ? `日期：${escapeHtml(a.date)}` : ''}
              ${a.readingTime ? ` · 阅读：${escapeHtml(a.readingTime)}` : ''}
              ${a.sourceUrl ? ` · 来源：<a href="${escapeHtml(a.sourceUrl)}" style="color:#2563eb;text-decoration:none;">${escapeHtml(a.sourceName || a.sourceUrl)}</a>` : ''}
            </div>
          </div>`
          )
          .join('');

  const filesHtml =
    ctx.changedFiles.length === 0
      ? '<p style="color:#6b7280;margin:0;">无文件变更</p>'
      : `<ul style="margin:0;padding-left:18px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#374151;">${ctx.changedFiles
          .map((f) => `<li style="margin:3px 0;">${escapeHtml(f)}</li>`)
          .join('')}</ul>`;

  const html = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Noto Sans SC',sans-serif;color:#111827;">
  <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
    <div style="background:#0f172a;color:#ffffff;padding:20px 24px;">
      <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;">FumaPulse · Automated Jules Ops</div>
      <h1 style="margin:6px 0 0;font-size:20px;font-weight:600;">每小时 AI 资讯同步简报</h1>
      <div style="margin-top:8px;font-size:13px;color:#cbd5e1;">${escapeHtml(status.overallLabel)}</div>
    </div>
    <div style="padding:20px 24px;">
      <h2 style="font-size:15px;margin:0 0 8px;color:#0f172a;">【执行时间】</h2>
      <p style="font-size:13px;color:#374151;margin:0 0 18px;line-height:1.6;">
        北京时间：<code>${escapeHtml(ctx.timestamps.shanghai)}</code><br/>
        UTC 时间：<code>${escapeHtml(ctx.timestamps.utc)}</code>
      </p>

      <h2 style="font-size:15px;margin:0 0 10px;color:#0f172a;">【新增新闻标题与摘要】</h2>
      <div style="margin-bottom:18px;">${articlesHtml}</div>

      <h2 style="font-size:15px;margin:0 0 8px;color:#0f172a;">【变更文件列表】</h2>
      <div style="margin-bottom:18px;">${filesHtml}</div>

      <h2 style="font-size:15px;margin:0 0 8px;color:#0f172a;">【构建与合并结果】</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
        <tr><td style="padding:6px 0;color:#6b7280;width:130px;">内容规范校验</td><td style="padding:6px 0;">${escapeHtml(status.validateLabel.replace(/`/g, ''))}</td></tr>
        <tr><td style="padding:6px 0;color:#6b7280;">静态导出构建</td><td style="padding:6px 0;">${escapeHtml(status.buildLabel.replace(/`/g, ''))}</td></tr>
        <tr><td style="padding:6px 0;color:#6b7280;">PR 与合并</td><td style="padding:6px 0;">${escapeHtml(status.mergeLabel.replace(/`/g, ''))}</td></tr>
        <tr><td style="padding:6px 0;color:#6b7280;">Cloudflare Pages</td><td style="padding:6px 0;">${escapeHtml(status.cloudflareNote.replace(/`/g, ''))}</td></tr>
        ${ctx.prUrl ? `<tr><td style="padding:6px 0;color:#6b7280;">Pull Request</td><td style="padding:6px 0;"><a href="${escapeHtml(ctx.prUrl)}" style="color:#2563eb;">#${escapeHtml(ctx.prNumber || 'PR')} ${escapeHtml(ctx.prTitle || ctx.prUrl)}</a></td></tr>` : ''}
        ${ctx.workflowRunUrl ? `<tr><td style="padding:6px 0;color:#6b7280;">Actions 日志</td><td style="padding:6px 0;"><a href="${escapeHtml(ctx.workflowRunUrl)}" style="color:#2563eb;">查看运行详情</a></td></tr>` : ''}
      </table>
      ${ctx.errorMessage ? `<pre style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:12px;border-radius:8px;font-size:12px;white-space:pre-wrap;">${escapeHtml(ctx.errorMessage)}</pre>` : ''}
    </div>
  </div>
</body>
</html>`;

  const text = renderMarkdownSummary(ctx, status);

  return {
    from,
    to: toList,
    subject,
    html,
    text,
  };
}

async function sendTelegram(ctx, status, dryRun) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();

  if (!token || !chatId) {
    console.log('⏭️  Telegram: skipped (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured)');
    return { channel: 'telegram', status: 'skipped' };
  }

  const text = renderTelegramHtml(ctx, status);
  if (dryRun) {
    console.log(`🧪 [DRY RUN] Telegram: would POST sendMessage to chat_id=${chatId} (${text.length} chars)`);
    return { channel: 'telegram', status: 'dry_run' };
  }

  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram API error (${res.status}): ${data.description || JSON.stringify(data)}`);
  }

  console.log('✅ Telegram notification delivered.');
  return { channel: 'telegram', status: 'sent' };
}

async function sendFeishu(ctx, status, dryRun) {
  const webhookUrl = (process.env.FEISHU_WEBHOOK_URL || '').trim();
  const secret = (process.env.FEISHU_WEBHOOK_SECRET || '').trim();

  if (!webhookUrl) {
    console.log('⏭️  Feishu: skipped (FEISHU_WEBHOOK_URL not configured)');
    return { channel: 'feishu', status: 'skipped' };
  }

  const payload = buildFeishuPayload(ctx, status, secret);
  if (dryRun) {
    console.log(
      `🧪 [DRY RUN] Feishu: would POST interactive card to webhook (${secret ? 'HMAC-SHA256 signed' : 'unsigned'})`
    );
    return { channel: 'feishu', status: 'dry_run' };
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });

  const data = await res.json().catch(() => ({}));
  const okCode = data.code === 0 || data.StatusCode === 0;
  if (!res.ok || !okCode) {
    throw new Error(`Feishu webhook error (${res.status}): ${data.msg || data.StatusMessage || JSON.stringify(data)}`);
  }

  console.log('✅ Feishu interactive card delivered.');
  return { channel: 'feishu', status: 'sent' };
}

async function sendResend(ctx, status, dryRun) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const toRaw = (process.env.RESEND_TO_EMAIL || '').trim();
  const from = (process.env.RESEND_FROM_EMAIL || DEFAULT_RESEND_FROM).trim() || DEFAULT_RESEND_FROM;

  if (!apiKey || !toRaw) {
    console.log('⏭️  Resend: skipped (RESEND_API_KEY or RESEND_TO_EMAIL not configured)');
    return { channel: 'resend', status: 'skipped' };
  }

  const toList = toRaw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (toList.length === 0) {
    console.log('⏭️  Resend: skipped (RESEND_TO_EMAIL contains no valid recipients)');
    return { channel: 'resend', status: 'skipped' };
  }

  const payload = buildResendPayload(ctx, status, { from, toList });
  if (dryRun) {
    console.log(
      `🧪 [DRY RUN] Resend: would POST email "${payload.subject}" from "${from}" to [${toList.join(', ')}]`
    );
    return { channel: 'resend', status: 'dry_run' };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': 'FumaPulse-Sync/1.0',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Resend API error (${res.status}): ${data.message || JSON.stringify(data)}`);
  }

  console.log(`✅ Resend email delivered (id: ${data.id || 'ok'}).`);
  return { channel: 'resend', status: 'sent' };
}

function parseCliArgs(argv) {
  const args = {
    dryRun: isTruthy(process.env.DRY_RUN),
    summaryFile: process.env.GITHUB_STEP_SUMMARY || '',
    reportPath: process.env.JULES_REPORT_PATH || DEFAULT_REPORT_PATH,
    baselinePath: process.env.BASELINE_INVENTORY_JSON || '',
    currentPath: process.env.CURRENT_INVENTORY_JSON || '',
    changedFilesArg: '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') {
      args.dryRun = true;
    } else if (token === '--summary-file' && argv[i + 1]) {
      args.summaryFile = argv[i + 1];
      i += 1;
    } else if (token === '--report' && argv[i + 1]) {
      args.reportPath = argv[i + 1];
      i += 1;
    } else if (token === '--changed-files' && argv[i + 1]) {
      args.changedFilesArg = argv[i + 1];
      i += 1;
    } else if (token === '-h' || token === '--help') {
      console.log(
        [
          'Usage: node scripts/notify-sync.mjs [options]',
          '',
          'Options:',
          '  --dry-run                Render briefing & preview channel delivery without network calls',
          '  --summary-file <path>    Write Markdown summary to specified path (default: $GITHUB_STEP_SUMMARY)',
          '  --report <path>          Path to trigger-jules JSON report (default: /tmp/.jules-sync-report.json)',
          '  --changed-files <list>   Comma-separated changed file paths',
          '  -h, --help               Show this help message',
        ].join('\n')
      );
      process.exit(0);
    }
  }

  return args;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const julesReport = readJsonSafe(args.reportPath) || {};
  const timestamps = formatTimestamps(new Date());

  const repository = (process.env.GITHUB_REPOSITORY || julesReport.repository || '').trim();
  const serverUrl = (process.env.GITHUB_SERVER_URL || 'https://github.com').replace(/\/+$/, '');
  const runId = (process.env.GITHUB_RUN_ID || '').trim();
  const workflowRunUrl =
    process.env.WORKFLOW_RUN_URL ||
    (repository && runId ? `${serverUrl}/${repository}/actions/runs/${runId}` : '');

  const { changedFiles, addedArticles, isDryRunPreviewSample } = collectChangedAndAddedArticles({
    dryRun: args.dryRun,
    changedFilesArg: args.changedFilesArg,
    baselinePath: args.baselinePath,
    currentPath: args.currentPath,
  });

  const prUrl = (process.env.PR_URL || julesReport.prUrl || '').trim();
  const prNumber = (process.env.PR_NUMBER || julesReport.prNumber || '').trim();
  const prTitle = (process.env.PR_TITLE || julesReport.prTitle || '').trim();

  const ctx = {
    dryRun: args.dryRun,
    timestamps,
    repository,
    workflowRunUrl,
    siteUrl: (process.env.CLOUDFLARE_PAGES_URL || '').trim(),
    julesStatus: (process.env.JULES_STATUS || julesReport.status || (args.dryRun ? 'dry_run' : 'unknown')).trim(),
    julesSessionUrl: (process.env.JULES_SESSION_URL || julesReport.sessionUrl || '').trim(),
    durationSeconds: Number(julesReport.durationSeconds || 0),
    prUrl,
    prNumber,
    prTitle,
    validateStatus: (process.env.VALIDATE_STATUS || (args.dryRun ? 'skipped' : prUrl ? 'passed' : 'skipped')).trim(),
    buildStatus: (process.env.BUILD_STATUS || (args.dryRun ? 'skipped' : prUrl ? 'passed' : 'skipped')).trim(),
    mergeStatus: (process.env.MERGE_STATUS || (args.dryRun ? 'skipped' : prUrl ? 'auto_merged' : 'none')).trim(),
    jobStatus: (process.env.JOB_STATUS || '').trim().toLowerCase(),
    errorMessage: (process.env.ERROR_MESSAGE || julesReport.error || '').trim(),
    changedFiles,
    addedArticles,
    isDryRunPreviewSample,
  };

  const status = buildStatusSummary(ctx);
  const summaryMarkdown = renderMarkdownSummary(ctx, status);

  // Always write to $GITHUB_STEP_SUMMARY (or --summary-file) when provided
  if (args.summaryFile) {
    fs.mkdirSync(path.dirname(path.resolve(args.summaryFile)), { recursive: true });
    fs.appendFileSync(args.summaryFile, `${summaryMarkdown}\n`, 'utf8');
    console.log(`📝 Wrote structured briefing to ${args.summaryFile}`);
  }

  if (args.dryRun) {
    console.log('\n================ DRY RUN BRIEFING PREVIEW ================\n');
    console.log(summaryMarkdown);
    console.log('==========================================================\n');
  }

  // Dispatch to optional external channels without letting any channel failure break the workflow
  const senders = [sendTelegram, sendFeishu, sendResend];
  for (const sender of senders) {
    try {
      await sender(ctx, status, args.dryRun);
    } catch (err) {
      console.error(`⚠️  Notification channel failed (${sender.name}): ${err.message}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
