#!/usr/bin/env node
/**
 * Zero-dependency autonomous AI news curation engine for FumaPulse.
 * Runs inside GitHub Actions when Google Jules is read-only / retired (Nov 11, 2026)
 * or when GEMINI_API_KEY / OPENAI_API_KEY is provided.
 *
 * Engine priority:
 *   1. GEMINI_API_KEY  -> Gemini API with Google Search Grounding (live web trends)
 *   2. OPENAI_API_KEY  -> OpenAI-compatible API (DeepSeek / SiliconFlow / OpenRouter / OpenAI)
 *                         fed with live Hacker News AI + GitHub Trending signals
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const NEWS_DIR = path.resolve(process.cwd(), 'content/news');
const ALLOWED_CATEGORIES = [
  '基础模型',
  'AI 基础设施',
  '具身智能',
  '开源生态',
  '前沿科研',
  '芯片与算力',
];

const DRY_RUN = process.env.DRY_RUN === 'true' || process.argv.includes('--dry-run');
const MAX_ARTICLES = Math.min(5, Math.max(1, Number(process.env.JULES_MAX_ARTICLES || 1)));
const REPORT_PATH = process.env.JULES_REPORT_PATH || '/tmp/.jules-sync-report.json';

function writeOutput(key, value) {
  const out = process.env.GITHUB_OUTPUT;
  const clean = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (out) {
    fs.appendFileSync(out, `${key}=${clean}\n`, 'utf8');
  }
}

function getBeijingDate() {
  const now = new Date();
  const cst = new Date(now.getTime() + 8 * 3600 * 1000);
  return cst.toISOString().slice(0, 10);
}

function loadExistingInventory() {
  try {
    const raw = execFileSync(process.execPath, ['scripts/validate-news.mjs', '--allow-empty', '--json'], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.articles) ? parsed.articles : [];
  } catch {
    return [];
  }
}

async function fetchTrendingSignals() {
  const signals = [];
  // 1. Hacker News AI / Frontier Tech top stories via Algolia HN API
  try {
    const res = await fetch(
      'https://hn.algolia.com/api/v1/search_by_date?query=AI%20OR%20LLM%20OR%20DeepSeek%20OR%20Claude%20OR%20Gemini%20OR%20GPU%20OR%20Agent&tags=story&numericFilters=points>40&hitsPerPage=12',
      { signal: AbortSignal.timeout(12000) },
    );
    if (res.ok) {
      const data = await res.json();
      for (const hit of data.hits || []) {
        if (hit.title && (hit.url || hit.objectID)) {
          signals.push({
            source: 'Hacker News',
            title: hit.title,
            url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
            points: hit.points || 0,
          });
        }
      }
    }
  } catch (err) {
    console.warn(`HN fetch warning: ${err.message}`);
  }

  // 2. GitHub Search recent high-star AI repositories
  try {
    const weekAgo = new Date(Date.now() - 14 * 86400 * 1000).toISOString().slice(0, 10);
    const res = await fetch(
      `https://api.github.com/search/repositories?q=topic:ai+pushed:>${weekAgo}&sort=stars&order=desc&per_page=8`,
      {
        headers: { 'User-Agent': 'FumaPulse-AutoSync/1.0', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (res.ok) {
      const data = await res.json();
      for (const repo of data.items || []) {
        signals.push({
          source: 'GitHub Trending',
          title: `${repo.full_name} (${repo.stargazers_count}★): ${repo.description || ''}`,
          url: repo.html_url,
          points: repo.stargazers_count || 0,
        });
      }
    }
  } catch (err) {
    console.warn(`GitHub fetch warning: ${err.message}`);
  }

  return signals.slice(0, 16);
}

function buildPrompt(today, existing, signals) {
  const existingLines = existing
    .map((a) => `- ${a.title} | ${a.sourceUrl}`)
    .join('\n');

  const signalLines = signals.length
    ? signals.map((s) => `- [${s.source}] ${s.title} (${s.url})`).join('\n')
    : '(Use live Google Search to discover today’s hottest trending AI & tech stories across Zhihu, Xiaohongshu, Hupu, Hacker News, and GitHub.)';

  return `You are the chief editor of FumaPulse, a top-tier Chinese AI & Frontier Tech deep-dive news site.

Today's date (Asia/Shanghai): ${today}
Task: Generate ${MAX_ARTICLES} brand-new, high-heat, practical Chinese MDX article(s) about REAL, currently buzzing AI & frontier tech topics (model showdowns, viral AI coding/Agent/MCP workflows, GPU/hardware buying debates, real open-source AI tools, robotics/ADAS tests, AI video/image breakthroughs).

STRICT RULES:
1. Tone: Engaging, concrete, high-signal Chinese editorial style like top 知乎万赞深度贴 / 小红书 10w+ 实战攻略 / 虎扑数码热议 — include real prices, specs, pros/cons, community controversies, and copy-pasteable configs/commands. FORBID dry fabricated academic jargon.
2. Deduplication: DO NOT repeat any topic, title, or sourceUrl already published below:
${existingLines || '(none)'}
3. Live Trending Signals (verify & enrich with real facts):
${signalLines}
4. Each article MUST obey the exact MDX frontmatter schema:
   - slug: lowercase kebab-case ASCII only (no date prefix; e.g. "claude-code-mcp-playbook")
   - title: punchy Chinese headline
   - description: 1-2 sentence Chinese summary
   - date: "${today}"
   - category: EXACTLY ONE OF ${ALLOWED_CATEGORIES.join(' | ')}
   - tags: 3-5 relevant Chinese/English tags
   - readingTime: e.g. "6 分钟"
   - sourceUrl: real valid https:// URL
   - sourceName: e.g. "知乎热榜 · GitHub Trending" or "Hacker News · 开发者实测"
   - featured: false
   - body: Rich MDX with multiple ## and ### headings, at least one <Callout type="info" title="...">...</Callout>, at least one syntax-highlighted fenced code block, and a Markdown comparison table. Ensure all JSX tags (<Callout>, <Tabs>, <Tab>, <Steps>, <Step>, <Cards>, <Card>) are properly balanced and never use double quotes inside unescaped YAML strings.

Return ONLY valid JSON (no markdown fences) matching:
{
  "articles": [
    {
      "slug": "kebab-case-slug",
      "title": "...",
      "description": "...",
      "date": "${today}",
      "category": "基础模型",
      "tags": ["...", "..."],
      "readingTime": "6 分钟",
      "sourceUrl": "https://...",
      "sourceName": "...",
      "featured": false,
      "body": "## ...\\n\\n..."
    }
  ]
}`;
}

async function generateWithGemini(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.7 },
    }),
    signal: AbortSignal.timeout(90000),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Gemini API ${res.status}: ${JSON.stringify(data.error || data)}`);
  }
  const text = (data.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .join('\n')
    .trim();
  return extractJson(text);
}

async function generateWithOpenAI(prompt) {
  const apiKey = process.env.OPENAI_API_KEY;
  const baseURL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const res = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [
        { role: 'system', content: 'You output strictly valid JSON only without markdown fences.' },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(90000),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`OpenAI-compatible API ${res.status}: ${JSON.stringify(data.error || data)}`);
  }
  const text = data.choices?.[0]?.message?.content || '';
  return extractJson(text);
}

function extractJson(raw) {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Model response did not contain JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

function yamlQuote(str) {
  return JSON.stringify(String(str ?? '').replace(/\s+/g, ' ').trim());
}

function sanitizeSlug(slug) {
  return String(slug || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

function toMdx(article, today) {
  const category = ALLOWED_CATEGORIES.includes(article.category) ? article.category : '开源生态';
  const tags = Array.isArray(article.tags) && article.tags.length > 0
    ? article.tags.slice(0, 6).map((t) => yamlQuote(t)).join(', ')
    : '"AI 热点", "社区实测"';
  return `---
title: ${yamlQuote(article.title)}
description: ${yamlQuote(article.description)}
date: ${yamlQuote(article.date || today)}
category: ${yamlQuote(category)}
tags: [${tags}]
readingTime: ${yamlQuote(article.readingTime || '6 分钟')}
sourceUrl: ${yamlQuote(article.sourceUrl)}
sourceName: ${yamlQuote(article.sourceName || '社区热点追踪')}
featured: ${Boolean(article.featured)}
---

${String(article.body || '').trim()}
`;
}

async function main() {
  const today = getBeijingDate();
  const existing = loadExistingInventory();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);

  if (!hasGemini && !hasOpenAI) {
    const msg = 'No AI curation key configured (set GEMINI_API_KEY or OPENAI_API_KEY; note Google Jules entered read-only mode on 2026-11-11).';
    console.warn(`⚠️ ${msg}`);
    fs.writeFileSync(REPORT_PATH, JSON.stringify({ status: 'skipped', error: msg, prCreated: false }, null, 2));
    writeOutput('status', 'skipped');
    writeOutput('pr_created', 'false');
    writeOutput('error', msg);
    return;
  }

  const signals = await fetchTrendingSignals();
  const prompt = buildPrompt(today, existing, signals);

  if (DRY_RUN) {
    console.log(`🧪 [DRY RUN] Engine=${hasGemini ? 'Gemini (Search Grounding)' : 'OpenAI-compatible'} | Signals=${signals.length} | PromptChars=${prompt.length}`);
    fs.writeFileSync(REPORT_PATH, JSON.stringify({ status: 'dry_run', prCreated: false }, null, 2));
    writeOutput('status', 'dry_run');
    writeOutput('pr_created', 'false');
    return;
  }

  console.log(`🤖 Generating up to ${MAX_ARTICLES} trending briefing(s) via ${hasGemini ? 'Gemini API + Google Search' : 'OpenAI-compatible API'}...`);
  const generated = hasGemini ? await generateWithGemini(prompt) : await generateWithOpenAI(prompt);
  const items = Array.isArray(generated?.articles) ? generated.articles.slice(0, MAX_ARTICLES) : [];
  if (items.length === 0) {
    throw new Error('AI generator returned 0 articles');
  }

  const existingTitles = new Set(existing.map((a) => a.title.trim().toLowerCase()));
  const existingUrls = new Set(existing.map((a) => a.sourceUrl.trim().toLowerCase()));
  const writtenFiles = [];

  for (const item of items) {
    const slug = sanitizeSlug(item.slug);
    if (!slug || !item.title || !item.sourceUrl || !/^https?:\/\//.test(item.sourceUrl)) continue;
    if (existingTitles.has(item.title.trim().toLowerCase()) || existingUrls.has(item.sourceUrl.trim().toLowerCase())) {
      console.log(`⏭️ Skipping duplicate: ${item.title}`);
      continue;
    }
    const filename = `${today}-${slug}.mdx`;
    const filePath = path.join(NEWS_DIR, filename);
    if (fs.existsSync(filePath)) continue;
    fs.writeFileSync(filePath, toMdx(item, today), 'utf8');
    writtenFiles.push({ filename: `content/news/${filename}`, title: item.title, description: item.description });
  }

  if (writtenFiles.length === 0) {
    console.log('ℹ️ No new unique articles generated this hour.');
    fs.writeFileSync(REPORT_PATH, JSON.stringify({ status: 'no_changes', prCreated: false }, null, 2));
    writeOutput('status', 'no_changes');
    writeOutput('pr_created', 'false');
    return;
  }

  // Validate before committing & opening PR
  execFileSync(process.execPath, ['scripts/validate-news.mjs'], { stdio: 'inherit' });

  const branch = `auto/news-${today}-${Date.now().toString(36)}`;
  execFileSync('git', ['config', 'user.name', 'FumaPulse Bot'], { stdio: 'inherit' });
  execFileSync('git', ['config', 'user.email', 'fumapulse-bot@users.noreply.github.com'], { stdio: 'inherit' });
  execFileSync('git', ['checkout', '-b', branch], { stdio: 'inherit' });
  execFileSync('git', ['add', 'content/news/'], { stdio: 'inherit' });

  const prTitle = `news(${today}): ${writtenFiles[0].title.slice(0, 60)}`;
  const prBody = [
    '## 本次每小时全自动采编新增资讯',
    '',
    ...writtenFiles.map((f) => `- **${f.title}** (\`${f.filename}\`)\n  > ${f.description}`),
    '',
    '由 FumaPulse GitHub Actions 自动生成并通过 `scripts/validate-news.mjs` 校验。',
  ].join('\n');

  execFileSync('git', ['commit', '-m', prTitle], { stdio: 'inherit' });
  execFileSync('git', ['push', '-u', 'origin', branch], { stdio: 'inherit' });

  const prUrl = execFileSync(
    'gh',
    ['pr', 'create', '--base', process.env.GITHUB_REF_NAME || 'main', '--head', branch, '--title', prTitle, '--body', prBody],
    { encoding: 'utf8' },
  ).trim();

  const prNumMatch = prUrl.match(/\/pull\/(\d+)/);
  const prNumber = prNumMatch ? prNumMatch[1] : '';

  fs.writeFileSync(
    REPORT_PATH,
    JSON.stringify({ status: 'completed', prCreated: true, prUrl, prNumber, prTitle, writtenFiles }, null, 2),
  );
  writeOutput('status', 'completed');
  writeOutput('pr_created', 'true');
  writeOutput('pr_url', prUrl);
  writeOutput('pr_number', prNumber);
  writeOutput('pr_title', prTitle);
  console.log(`✅ Created PR #${prNumber}: ${prUrl}`);
}

main().catch((err) => {
  console.error(`❌ hourly-ai-sync failed: ${err.message}`);
  fs.writeFileSync(REPORT_PATH, JSON.stringify({ status: 'failed', error: err.message, prCreated: false }, null, 2));
  writeOutput('status', 'failed');
  writeOutput('pr_created', 'false');
  writeOutput('error', err.message);
  process.exit(1);
});
