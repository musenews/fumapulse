#!/usr/bin/env node
/**
 * FumaPulse Google Jules API Sync Trigger
 *
 * Connects to the official Google Jules REST API (`jules.googleapis.com/v1alpha`)
 * to create an autonomous news-curation session with `automationMode: "AUTO_CREATE_PR"`,
 * polls until completion, and exports structured PR metadata for GitHub Actions.
 *
 * Pure Node.js 20+ (zero external npm dependencies).
 *
 * Required Env (live mode):
 *   JULES_API_KEY       Google Jules API key (header: X-Goog-Api-Key)
 *   GITHUB_REPOSITORY   GitHub repo in `<owner>/<repo>` format (falls back to git remote)
 *
 * Optional Env:
 *   GITHUB_REF_NAME         Base branch (default: main)
 *   JULES_SOURCE_NAME       Explicit Jules source resource override
 *   JULES_MAX_ARTICLES      Max new articles per run (default: 3, range 1..5)
 *   JULES_POLL_INTERVAL_MS  Polling interval in ms (default: 15000)
 *   JULES_TIMEOUT_MS        Max polling duration in ms (default: 1500000 = 25m)
 *   JULES_API_BASE          API base URL (default: https://jules.googleapis.com/v1alpha)
 *   JULES_REPORT_PATH       Output JSON report path (default: /tmp/.jules-sync-report.json)
 *   DRY_RUN                 "true" or "1" to preview request without calling Jules API
 *   GITHUB_OUTPUT           GitHub Actions output file path
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ALLOWED_CATEGORIES, scanNewsDirectory } from './validate-news.mjs';

const DEFAULT_API_BASE = 'https://jules.googleapis.com/v1alpha';
const DEFAULT_POLL_INTERVAL_MS = 15_000;
const DEFAULT_TIMEOUT_MS = 25 * 60 * 1000;
const DEFAULT_REPORT_PATH = '/tmp/.jules-sync-report.json';
const REQUEST_TIMEOUT_MS = 30_000;

const ACTIVE_STATES = new Set([
  'STATE_UNSPECIFIED',
  'QUEUED',
  'PLANNING',
  'IN_PROGRESS',
]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTruthy(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

function formatDateInTimeZone(date, timeZone) {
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
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    dateTime: `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second}`,
    hourSlot: `${map.year}-${map.month}-${map.day} ${hour}:00`,
  };
}

/**
 * Infer `owner/repo` from env or local git remote origin.
 */
function resolveRepository() {
  const fromEnv = (process.env.GITHUB_REPOSITORY || '').trim();
  if (/^[^/\s]+\/[^/\s]+$/.test(fromEnv)) {
    return fromEnv;
  }

  try {
    const remoteUrl = execSync('git remote get-url origin', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();

    const httpsMatch = remoteUrl.match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i);
    if (httpsMatch) {
      return `${httpsMatch[1]}/${httpsMatch[2]}`;
    }
  } catch {
    // Ignore git lookup error; caller handles missing repo.
  }

  return '';
}

/**
 * Perform a resilient HTTP JSON request against the Google Jules REST API.
 */
async function julesRequest(apiBase, apiKey, endpointPath, options = {}) {
  const method = options.method || 'GET';
  const maxRetries = options.maxRetries ?? 3;
  const cleanPath = endpointPath.replace(/^\/+/, '');
  const url = `${apiBase.replace(/\/+$/, '')}/${cleanPath}`;

  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'X-Goog-Api-Key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const rawText = await res.text();
      let payload = null;
      if (rawText) {
        try {
          payload = JSON.parse(rawText);
        } catch {
          payload = { raw: rawText };
        }
      }

      if (res.ok) {
        return payload || {};
      }

      const apiMessage =
        payload?.error?.message ||
        payload?.message ||
        rawText.slice(0, 400) ||
        `HTTP ${res.status}`;
      const err = new Error(`Jules API ${method} /${cleanPath} failed (${res.status}): ${apiMessage}`);
      err.status = res.status;
      err.payload = payload;

      // Retry only on rate limit or transient 5xx responses
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        const backoffMs = 2000 * 2 ** (attempt - 1);
        console.warn(`⚠️  Transient API error (${res.status}), retrying in ${backoffMs}ms (attempt ${attempt}/${maxRetries})...`);
        await sleep(backoffMs);
        lastError = err;
        continue;
      }

      throw err;
    } catch (err) {
      lastError = err;
      const isRetryableNetwork =
        err.status === undefined &&
        attempt < maxRetries;
      if (isRetryableNetwork) {
        const backoffMs = 2000 * 2 ** (attempt - 1);
        console.warn(`⚠️  Network error contacting Jules API (${err.message}), retrying in ${backoffMs}ms (attempt ${attempt}/${maxRetries})...`);
        await sleep(backoffMs);
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

/**
 * Look up the exact connected GitHub source resource name from `GET /v1alpha/sources`.
 * Handles both `sources/github/<owner>/<repo>` and `sources/github-<owner>-<repo>` formats.
 */
async function resolveJulesSource(apiBase, apiKey, owner, repo, explicitSource) {
  if (explicitSource) {
    console.log(`📌 Using explicit JULES_SOURCE_NAME: ${explicitSource}`);
    return explicitSource;
  }

  const defaultSource = `sources/github/${owner}/${repo}`;
  const targetOwner = owner.toLowerCase();
  const targetRepo = repo.toLowerCase();

  try {
    const discovered = [];
    let pageToken = '';
    for (let page = 0; page < 10; page += 1) {
      const qs = pageToken ? `sources?pageToken=${encodeURIComponent(pageToken)}` : 'sources';
      const data = await julesRequest(apiBase, apiKey, qs, { method: 'GET', maxRetries: 2 });
      const sources = Array.isArray(data.sources) ? data.sources : [];
      discovered.push(...sources);

      for (const src of sources) {
        const gh = src?.githubRepo;
        if (
          gh &&
          String(gh.owner || '').toLowerCase() === targetOwner &&
          String(gh.repo || '').toLowerCase() === targetRepo &&
          src.name
        ) {
          console.log(`✅ Matched connected Jules source: ${src.name}`);
          return src.name;
        }
        const lowerName = String(src?.name || '').toLowerCase();
        if (
          lowerName === `sources/github/${targetOwner}/${targetRepo}` ||
          lowerName === `sources/github-${targetOwner}-${targetRepo}`
        ) {
          console.log(`✅ Matched connected Jules source by name: ${src.name}`);
          return src.name;
        }
      }

      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    if (discovered.length > 0) {
      const names = discovered.map((s) => s.name || s.id).filter(Boolean).slice(0, 10);
      console.warn(
        `⚠️  Repo ${owner}/${repo} was not found among ${discovered.length} connected Jules source(s) [${names.join(', ')}]. Falling back to ${defaultSource}.`
      );
    } else {
      console.warn(`⚠️  No sources returned by /v1alpha/sources. Falling back to ${defaultSource}.`);
    }
  } catch (err) {
    console.warn(`⚠️  Could not list Jules sources (${err.message}). Falling back to ${defaultSource}.`);
  }

  return defaultSource;
}

/**
 * Build the structured curation & authoring prompt for Google Jules.
 */
export function buildJulesPrompt({ existingArticles, maxArticles, nowDate }) {
  const cst = formatDateInTimeZone(nowDate, 'Asia/Shanghai');
  const utc = formatDateInTimeZone(nowDate, 'UTC');

  const recentExisting = existingArticles.slice(0, 80);
  const dedupLines =
    recentExisting.length > 0
      ? recentExisting
          .map(
            (a, idx) =>
              `${idx + 1}. [${a.date || 'unknown'}] ${a.title || a.filename} | ${a.sourceUrl || 'no-url'}`
          )
          .join('\n')
      : '(Currently no existing articles in content/news/)';

  return `You are the automated AI & Tech Community News Editor for **FumaPulse** (a Chinese AI & frontier technology publication built with Next.js App Router + Fumadocs static export).

Current execution timestamp:
- Asia/Shanghai (CST): ${cst.dateTime} (use date "${cst.date}" for newly published articles)
- UTC: ${utc.dateTime}

### Your Mission (Autonomous Hourly High-Heat Community News Sync)
1. **Discover REAL, High-Heat Community AI & Tech Topics**:
   - Focus on what real users, developers, and tech enthusiasts are ACTUALLY discussing, debating, testing, and upvoting right now (past 24–72 hours preferred) across:
     - **知乎热榜 / 科技高赞讨论 (Zhihu)**: flagship LLM real-world battles & selection guides (DeepSeek / Claude / Gemini / GPT / Qwen), AI coding & Vibe Coding debates (Claude Code / Cursor / Codex), honest benchmark breakdowns.
     - **小红书 AI 热门与实测攻略 (Xiaohongshu)**: viral AI Agent / MCP / automation workflows, AI video & multimodal creation hands-on tests & pitfall guides, practical cost-saving / productivity playbooks.
     - **虎扑步行街 / 数码科技区热议 (Hupu)**: GPU & local LLM hardware buying debates (RTX 50-series vs Mac Mini M4 / Mac Studio), viral humanoid robotics & autonomous driving road tests, candid price/spec value comparisons.
     - **Hacker News & GitHub Trending**: breakout open-source AI tools, real product launches, developer controversies, and engineering lessons with genuine traction.
   - Select **1 to ${maxArticles}** high-heat, real-world stories with concrete product launches, real pricing/specs, viral workflows, or sharp community debates.
   - **STRICTLY FORBID**: dry, fabricated academic jargon, fake paper summaries, empty PR press-release rewrites, or robotic buzzword soup.

2. **Strict Deduplication**:
   - Do NOT cover any event, product launch, debate, or source URL already covered in \`content/news/\`.
   - Existing articles inventory (${existingArticles.length} total, showing latest ${recentExisting.length}):
${dedupLines}
   - If there are genuinely no new noteworthy developments beyond the existing inventory, make NO file edits and clearly explain that no new articles were added.

3. **Author High-Heat, Actionable Chinese MDX Articles**:
   - Create 1–${maxArticles} new flat MDX files strictly inside \`content/news/\`.
   - **DO NOT** modify \`package.json\`, \`next.config.*\`, \`source.config.ts\`, \`app/*\`, \`components/*\`, \`lib/*\`, \`scripts/*\`, or \`.github/*\`.
   - Filename format: \`content/news/${cst.date}-<kebab-case-english-slug>.mdx\` (lowercase ASCII letters, digits, and hyphens only).
   - Exact required YAML Frontmatter schema (every field is strictly validated):
\`\`\`yaml
---
title: "直击痛点、自然有网感且不浮夸的中文标题（贴近知乎热榜/小红书实测/虎扑热议风格）"
description: "1-2 句高信息密度导语，讲清核心事件、社区争议焦点或实测结论"
date: "${cst.date}"
category: "基础模型" # MUST be one of: ${ALLOWED_CATEGORIES.join(' | ')}
tags: ["知乎热议", "关键词1", "关键词2"]
readingTime: "6 分钟"
sourceUrl: "https://verified-real-source.example/..."
sourceName: "知乎热榜 · 科技数码 / 小红书 AI 实测 / 虎扑数码 / GitHub Trending / Hacker News 等真实来源"
featured: false
---
\`\`\`
   - Editorial voice & Fumadocs MDX craft requirements:
     - Write like a **知乎万赞深度贴 / 小红书高收藏硬核实测 / 虎扑数码热帖总结** — candid, grounded, sharp, and genuinely useful in Simplified Chinese (preserving accurate English product/model names).
     - Cover **real models, real products, real specs/prices, honest pros & cons, and real community viewpoints** (e.g., 知乎高赞分歧、小红书踩坑反馈、虎扑 JRs 性价比争议、HN/GitHub 开发者评价).
     - Deliver concrete takeaway value: copy-pasteable CLI commands, configs, prompts, buying/selection comparison tables, or step-by-step pitfall checklists readers can immediately apply.
     - Include multi-level headings (\`##\`, \`###\`) for right-hand TOC navigation.
     - Use Fumadocs MDX components cleanly with properly closed JSX tags: e.g. \`<Callout type="info" | "warn" | "idea" title="...">...</Callout>\`, \`<Tabs items={[...]}>\` / \`<Tab>\`, \`<Steps>\` / \`<Step>\`, \`<Cards>\` / \`<Card>\` (any internal \`/news/<slug>\` links must point to valid existing slugs).
     - Cite verified facts and real URLs only; never fabricate benchmark numbers, prices, or source URLs.

4. **Mandatory Local Verification Before Finishing**:
   - Run \`node scripts/validate-news.mjs\` and ensure it exits with code \`0\` (0 validation errors).
   - Run \`npm run build\` and verify the static export completes cleanly with 0 TypeScript/MDX/Next.js errors and generates \`out/\`.

5. **Pull Request Output**:
   - Open the Pull Request with a clear title and a concise Chinese summary listing every newly added article's filename, title, category, community heat angle, summary, and source URL.`;
}

/**
 * Extract Pull Request metadata from a Jules Session response object.
 */
function extractPullRequestFromSession(session) {
  const outputs = Array.isArray(session?.outputs) ? session.outputs : [];
  for (const output of outputs) {
    if (output?.pullRequest?.url) {
      const prUrl = String(output.pullRequest.url).trim();
      const numMatch = prUrl.match(/\/pull\/(\d+)(?:[/?#]|$)/);
      return {
        url: prUrl,
        number: numMatch ? numMatch[1] : '',
        title: String(output.pullRequest.title || '').trim(),
        description: String(output.pullRequest.description || '').trim(),
      };
    }
  }
  return null;
}

/**
 * Write structured outputs to GitHub Actions `$GITHUB_OUTPUT` safely.
 */
function writeGitHubOutputs(outputs) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;

  const lines = [];
  for (const [key, rawValue] of Object.entries(outputs)) {
    const value = String(rawValue ?? '');
    if (value.includes('\n') || value.includes('\r')) {
      const delimiter = `EOF_${key}_${Date.now()}`;
      lines.push(`${key}<<${delimiter}\n${value}\n${delimiter}`);
    } else {
      lines.push(`${key}=${value}`);
    }
  }
  fs.appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
}

/**
 * Persist JSON report for downstream workflow steps (`notify-sync.mjs`).
 */
function writeReportFile(reportPath, report) {
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

function parseCliArgs(argv) {
  const opts = {
    dryRun: isTruthy(process.env.DRY_RUN),
    maxArticles: Number(process.env.JULES_MAX_ARTICLES || 3),
    reportPath: process.env.JULES_REPORT_PATH || DEFAULT_REPORT_PATH,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') {
      opts.dryRun = true;
    } else if (token === '--max-articles' && argv[i + 1]) {
      opts.maxArticles = Number(argv[i + 1]);
      i += 1;
    } else if (token === '--report' && argv[i + 1]) {
      opts.reportPath = argv[i + 1];
      i += 1;
    } else if (token === '-h' || token === '--help') {
      console.log(
        [
          'Usage: node scripts/trigger-jules.mjs [options]',
          '',
          'Options:',
          '  --dry-run            Build prompt and payload without calling Google Jules API',
          '  --max-articles <n>   Max articles to request (1-5, default: 3)',
          '  --report <path>      Output JSON report path (default: /tmp/.jules-sync-report.json)',
          '  -h, --help           Show this help message',
        ].join('\n')
      );
      process.exit(0);
    }
  }

  if (!Number.isFinite(opts.maxArticles) || opts.maxArticles < 1) {
    opts.maxArticles = 3;
  }
  opts.maxArticles = Math.min(5, Math.max(1, Math.floor(opts.maxArticles)));
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const startedAt = new Date();
  const apiBase = (process.env.JULES_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, '');
  const apiKey = (process.env.JULES_API_KEY || '').trim();
  const repository = resolveRepository();
  const branch = (process.env.GITHUB_REF_NAME || 'main').trim() || 'main';
  const pollIntervalMs = Math.max(
    5000,
    Number(process.env.JULES_POLL_INTERVAL_MS || DEFAULT_POLL_INTERVAL_MS)
  );
  const timeoutMs = Math.max(
    60_000,
    Number(process.env.JULES_TIMEOUT_MS || DEFAULT_TIMEOUT_MS)
  );

  const existingArticles = scanNewsDirectory();
  const prompt = buildJulesPrompt({
    existingArticles,
    maxArticles: opts.maxArticles,
    nowDate: startedAt,
  });

  const cst = formatDateInTimeZone(startedAt, 'Asia/Shanghai');
  const sessionTitle = `FumaPulse 资讯同步 (${cst.hourSlot} CST)`;

  const report = {
    status: 'pending',
    dryRun: opts.dryRun,
    startedAt: startedAt.toISOString(),
    finishedAt: null,
    durationSeconds: 0,
    repository: repository || 'owner/repo',
    branch,
    sourceName: '',
    sessionName: '',
    sessionId: '',
    sessionUrl: '',
    sessionState: '',
    prCreated: false,
    prUrl: '',
    prNumber: '',
    prTitle: '',
    prDescription: '',
    existingCount: existingArticles.length,
    error: '',
  };

  if (opts.dryRun) {
    const [owner = 'owner', repo = 'repo'] = (repository || 'owner/repo').split('/');
    const previewSource = process.env.JULES_SOURCE_NAME || `sources/github/${owner}/${repo}`;
    const previewPayload = {
      prompt,
      title: sessionTitle,
      sourceContext: {
        source: previewSource,
        githubRepoContext: {
          startingBranch: branch,
        },
      },
      requirePlanApproval: false,
      automationMode: 'AUTO_CREATE_PR',
    };

    report.status = 'dry_run';
    report.sourceName = previewSource;
    report.sessionState = 'DRY_RUN';
    report.finishedAt = new Date().toISOString();
    report.durationSeconds = Math.round((Date.now() - startedAt.getTime()) / 1000);

    writeReportFile(opts.reportPath, report);
    writeGitHubOutputs({
      status: report.status,
      session_name: '',
      session_url: '',
      session_state: report.sessionState,
      pr_created: 'false',
      pr_url: '',
      pr_number: '',
      pr_title: '',
      report_path: opts.reportPath,
      error: '',
    });

    console.log('🧪 [DRY RUN] Google Jules API call skipped.');
    console.log(`   Endpoint : POST ${apiBase}/sessions`);
    console.log(`   Source   : ${previewSource} (branch: ${branch})`);
    console.log(`   Existing : ${existingArticles.length} article(s) indexed for deduplication`);
    console.log(`   Title    : ${previewPayload.title}`);
    console.log(`   Prompt   : ${previewPayload.prompt.length} chars`);
    console.log(`   Report   : ${opts.reportPath}`);
    return;
  }

  try {
    if (!apiKey) {
      throw new Error(
        'Missing required environment variable JULES_API_KEY. Configure it in GitHub Repository Secrets (Settings → Secrets and variables → Actions).'
      );
    }
    if (!repository || !repository.includes('/')) {
      throw new Error(
        'Unable to determine GITHUB_REPOSITORY (<owner>/<repo>). Set GITHUB_REPOSITORY env var or configure a GitHub git remote.'
      );
    }

    const [owner, repo] = repository.split('/');
    console.log(`🚀 Starting Google Jules hourly sync for ${owner}/${repo}@${branch}`);
    console.log(`📚 Loaded ${existingArticles.length} existing article(s) for deduplication.`);

    const sourceName = await resolveJulesSource(
      apiBase,
      apiKey,
      owner,
      repo,
      (process.env.JULES_SOURCE_NAME || '').trim()
    );
    report.sourceName = sourceName;

    const createPayload = {
      prompt,
      title: sessionTitle,
      sourceContext: {
        source: sourceName,
        githubRepoContext: {
          startingBranch: branch,
        },
      },
      requirePlanApproval: false,
      automationMode: 'AUTO_CREATE_PR',
    };

    console.log(`📡 Creating Jules session via POST ${apiBase}/sessions ...`);
    const created = await julesRequest(apiBase, apiKey, 'sessions', {
      method: 'POST',
      body: createPayload,
      maxRetries: 3,
    });

    const sessionName =
      created.name || (created.id ? `sessions/${created.id}` : '');
    if (!sessionName) {
      throw new Error(`Jules API returned unexpected session payload: ${JSON.stringify(created)}`);
    }

    const sessionId = created.id || sessionName.replace(/^sessions\//, '');
    const sessionUrl = created.url || `https://jules.google.com/session/${sessionId}`;

    report.sessionName = sessionName;
    report.sessionId = sessionId;
    report.sessionUrl = sessionUrl;
    report.sessionState = created.state || 'QUEUED';

    console.log(`✅ Jules session created: ${sessionName}`);
    console.log(`🔗 Session URL: ${sessionUrl}`);
    console.log(`⏳ Polling state every ${Math.round(pollIntervalMs / 1000)}s (timeout: ${Math.round(timeoutMs / 60000)}m)...`);

    const deadline = Date.now() + timeoutMs;
    let lastState = report.sessionState;
    let pollCount = 0;
    let consecutiveErrors = 0;
    let feedbackNudgeSent = false;
    let finalSession = created;

    while (Date.now() < deadline) {
      pollCount += 1;
      await sleep(pollIntervalMs);

      let current;
      try {
        current = await julesRequest(apiBase, apiKey, sessionName, {
          method: 'GET',
          maxRetries: 2,
        });
        consecutiveErrors = 0;
      } catch (pollErr) {
        consecutiveErrors += 1;
        console.warn(`⚠️  Poll #${pollCount} failed (${consecutiveErrors}/5): ${pollErr.message}`);
        if (consecutiveErrors >= 5) {
          throw new Error(`Aborted polling after 5 consecutive API errors: ${pollErr.message}`);
        }
        continue;
      }

      finalSession = current;
      const state = current.state || 'STATE_UNSPECIFIED';
      report.sessionState = state;
      if (current.url) report.sessionUrl = current.url;

      if (state !== lastState || pollCount % 4 === 0) {
        const elapsedSec = Math.round((Date.now() - startedAt.getTime()) / 1000);
        console.log(`   [${elapsedSec}s] Poll #${pollCount}: state = ${state}`);
        lastState = state;
      }

      if (state === 'AWAITING_PLAN_APPROVAL') {
        console.log('📝 Session requested plan approval; auto-approving via :approvePlan ...');
        await julesRequest(apiBase, apiKey, `${sessionName}:approvePlan`, {
          method: 'POST',
          body: {},
          maxRetries: 2,
        });
        continue;
      }

      if (state === 'AWAITING_USER_FEEDBACK') {
        if (!feedbackNudgeSent) {
          feedbackNudgeSent = true;
          console.log('💬 Session awaiting user feedback; sending autonomous continuation instruction...');
          await julesRequest(apiBase, apiKey, `${sessionName}:sendMessage`, {
            method: 'POST',
            body: {
              prompt:
                'Proceed autonomously with your best editorial judgment. Follow the exact frontmatter schema in content/news/, run `node scripts/validate-news.mjs` and `npm run build`, and create the PR.',
            },
            maxRetries: 2,
          });
          continue;
        }
        throw new Error(`Jules session stuck in AWAITING_USER_FEEDBACK (${report.sessionUrl})`);
      }

      if (state === 'COMPLETED') {
        console.log('🎉 Jules session completed!');
        break;
      }

      if (state === 'FAILED') {
        throw new Error(`Jules session failed (state=FAILED). Inspect details at ${report.sessionUrl}`);
      }

      if (state === 'PAUSED') {
        throw new Error(`Jules session is PAUSED and requires attention at ${report.sessionUrl}`);
      }

      if (!ACTIVE_STATES.has(state)) {
        console.warn(`⚠️  Unrecognized session state "${state}"; continuing until terminal state or timeout.`);
      }
    }

    if (report.sessionState !== 'COMPLETED') {
      throw new Error(
        `Timed out after ${Math.round(timeoutMs / 60000)}m waiting for Jules session (last state: ${report.sessionState}). Inspect: ${report.sessionUrl}`
      );
    }

    const pr = extractPullRequestFromSession(finalSession);
    if (pr) {
      report.prCreated = true;
      report.prUrl = pr.url;
      report.prNumber = pr.number;
      report.prTitle = pr.title;
      report.prDescription = pr.description;
      report.status = 'pr_created';
      console.log(`🔀 Pull Request created: #${pr.number || '?'} ${pr.url}`);
      if (pr.title) console.log(`   Title: ${pr.title}`);
    } else {
      report.prCreated = false;
      report.status = 'no_changes';
      console.log('ℹ️  Jules session completed without opening a Pull Request (no new articles added).');
    }

    report.finishedAt = new Date().toISOString();
    report.durationSeconds = Math.round((Date.now() - startedAt.getTime()) / 1000);
    writeReportFile(opts.reportPath, report);
    writeGitHubOutputs({
      status: report.status,
      session_name: report.sessionName,
      session_url: report.sessionUrl,
      session_state: report.sessionState,
      pr_created: report.prCreated ? 'true' : 'false',
      pr_url: report.prUrl,
      pr_number: report.prNumber,
      pr_title: report.prTitle,
      report_path: opts.reportPath,
      error: '',
    });
  } catch (err) {
    report.status = 'failed';
    report.error = err.message || String(err);
    report.finishedAt = new Date().toISOString();
    report.durationSeconds = Math.round((Date.now() - startedAt.getTime()) / 1000);

    try {
      writeReportFile(opts.reportPath, report);
      writeGitHubOutputs({
        status: 'failed',
        session_name: report.sessionName,
        session_url: report.sessionUrl,
        session_state: report.sessionState || 'FAILED',
        pr_created: 'false',
        pr_url: '',
        pr_number: '',
        pr_title: '',
        report_path: opts.reportPath,
        error: report.error,
      });
    } catch (writeErr) {
      console.error(`⚠️  Failed writing error report: ${writeErr.message}`);
    }

    console.error(`❌ Jules sync failed: ${report.error}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
