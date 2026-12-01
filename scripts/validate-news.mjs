#!/usr/bin/env node
/**
 * FumaPulse News Validator & Inventory Inspector
 *
 * Scans `content/news/*.mdx`, parses YAML frontmatter, validates required fields,
 * checks duplicate slugs/titles/sourceUrls, and verifies MDX tag integrity.
 *
 * Pure Node.js 20+ (zero external npm dependencies).
 *
 * Usage:
 *   node scripts/validate-news.mjs
 *   node scripts/validate-news.mjs --json
 *   node scripts/validate-news.mjs --allow-empty
 *   node scripts/validate-news.mjs --dir path/to/content/news
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ALLOWED_CATEGORIES = [
  '基础模型',
  'AI 基础设施',
  '具身智能',
  '开源生态',
  '前沿科研',
  '芯片与算力',
];

const FILENAME_RE = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.mdx$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const BALANCED_MDX_TAGS = [
  'Callout',
  'Cards',
  'Card',
  'Tabs',
  'Tab',
  'Steps',
  'Step',
  'Accordions',
  'Accordion',
  'Files',
  'Folder',
  'File',
];

/**
 * Strip an unquoted inline YAML comment (` # ...`).
 */
function stripInlineComment(raw) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble && ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(raw[i - 1])) {
        return raw.slice(0, i).trim();
      }
    }
  }
  return raw.trim();
}

/**
 * Parse a single YAML scalar value (string, boolean, number, null).
 */
function parseYamlScalar(raw) {
  const value = stripInlineComment(raw);
  if (value === '' || value === 'null' || value === '~') {
    return '';
  }
  if (value === 'true') return true;
  if (value === 'false') return false;

  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return JSON.parse(value);
    } catch {
      return value
        .slice(1, -1)
        .replace(/\\"/g, '"')
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\\\/g, '\\');
    }
  }

  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1).replace(/''/g, "'");
  }

  return value;
}

/**
 * Parse an inline YAML array like `["tag1", "tag2"]` or `[tag1, tag2]`.
 */
function parseInlineArray(raw) {
  const trimmed = stripInlineComment(raw);
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return null;
  }

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];

  const items = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (inDouble && ch === '\\') {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (ch === ',' && !inSingle && !inDouble) {
      const parsed = parseYamlScalar(current.trim());
      if (parsed !== '') items.push(parsed);
      current = '';
      continue;
    }
    current += ch;
  }

  if (inSingle || inDouble) {
    throw new Error(`Unterminated quote in inline YAML array: ${trimmed}`);
  }

  const tail = current.trim();
  if (tail) {
    items.push(parseYamlScalar(tail));
  }

  return items;
}

/**
 * Parse YAML frontmatter and MDX body from raw file text.
 */
export function parseFrontmatter(content) {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    throw new Error('Missing opening YAML frontmatter delimiter (`---`) at line 1');
  }

  const lines = normalized.split('\n');
  let closingIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      closingIndex = i;
      break;
    }
  }

  if (closingIndex === -1) {
    throw new Error('Missing closing YAML frontmatter delimiter (`---`)');
  }

  const yamlLines = lines.slice(1, closingIndex);
  const body = lines.slice(closingIndex + 1).join('\n');
  const data = {};

  for (let i = 0; i < yamlLines.length; i += 1) {
    const line = yamlLines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const match = line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
    if (!match) {
      throw new Error(`Invalid YAML frontmatter syntax at line ${i + 2}: ${line}`);
    }

    const [, key, rawRest] = match;
    const rest = stripInlineComment(rawRest);

    if (rest === '|' || rest === '>' || rest === '|-' || rest === '>-') {
      const blockLines = [];
      let baseIndent = null;
      while (i + 1 < yamlLines.length) {
        const nextLine = yamlLines[i + 1];
        if (nextLine.trim() === '') {
          blockLines.push('');
          i += 1;
          continue;
        }
        const indentMatch = nextLine.match(/^(\s+)/);
        if (!indentMatch) break;
        if (baseIndent === null) baseIndent = indentMatch[1].length;
        if (indentMatch[1].length < baseIndent) break;
        blockLines.push(nextLine.slice(baseIndent));
        i += 1;
      }
      const joined = rest.startsWith('>')
        ? blockLines.join(' ').replace(/\s+/g, ' ').trim()
        : blockLines.join('\n').trim();
      data[key] = joined;
      continue;
    }

    if (rest === '') {
      // Check if followed by a YAML block list (`  - item`)
      const listItems = [];
      let consumed = false;
      while (i + 1 < yamlLines.length) {
        const nextLine = yamlLines[i + 1];
        const nextTrimmed = nextLine.trim();
        if (!nextTrimmed || nextTrimmed.startsWith('#')) {
          i += 1;
          continue;
        }
        const listMatch = nextLine.match(/^\s*-\s+(.*)$/);
        if (listMatch) {
          consumed = true;
          listItems.push(parseYamlScalar(listMatch[1]));
          i += 1;
          continue;
        }
        break;
      }
      data[key] = consumed ? listItems : '';
      continue;
    }

    if (rest.startsWith('[')) {
      const arr = parseInlineArray(rest);
      if (arr === null) {
        throw new Error(`Malformed YAML array for key "${key}" at line ${i + 2}`);
      }
      data[key] = arr;
      continue;
    }

    data[key] = parseYamlScalar(rawRest);
  }

  return { data, body };
}

/**
 * Validate real calendar date in YYYY-MM-DD format.
 */
function isValidDateString(value) {
  if (typeof value !== 'string') return false;
  const match = value.match(DATE_RE);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Validate HTTP/HTTPS URL.
 */
function isValidHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Normalize URL for duplicate detection.
 */
function normalizeUrl(url) {
  try {
    const u = new URL(url.trim());
    u.hash = '';
    const pathname = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.protocol}//${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${pathname}${u.search}`;
  } catch {
    return String(url || '').trim().toLowerCase().replace(/\/+$/, '');
  }
}

/**
 * Strip fenced code blocks and inline code spans before inspecting JSX tags.
 */
function stripCodeFromMdx(body) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const keptLines = [];
  let activeFenceChar = null;
  let activeFenceLen = 0;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const ch = marker[0];
      if (!activeFenceChar) {
        activeFenceChar = ch;
        activeFenceLen = marker.length;
        continue;
      }
      if (ch === activeFenceChar && marker.length >= activeFenceLen && line.trim().replace(new RegExp(`^${ch}+`), '') === '') {
        activeFenceChar = null;
        activeFenceLen = 0;
        continue;
      }
    }
    if (!activeFenceChar) {
      keptLines.push(line);
    }
  }

  const unclosedFence = activeFenceChar !== null;
  // Strip inline code spans (`...`)
  const withoutInlineCode = keptLines
    .join('\n')
    .replace(/`+[^`\n]*`+/g, '');

  return { text: withoutInlineCode, unclosedFence };
}

/**
 * Verify basic MDX integrity: non-empty body, balanced fences, balanced JSX component tags.
 */
function checkMdxIntegrity(body, fileErrors, fileWarnings) {
  const trimmedBody = body.trim();
  if (!trimmedBody) {
    fileErrors.push('MDX body is empty');
    return;
  }

  if (trimmedBody.length < 40) {
    fileWarnings.push('MDX body is unusually short (< 40 chars)');
  }

  if (!/^##\s+\S/m.test(trimmedBody)) {
    fileWarnings.push('MDX body has no level-2 heading (`## `) for TOC navigation');
  }

  const { text, unclosedFence } = stripCodeFromMdx(body);
  if (unclosedFence) {
    fileErrors.push('Unclosed fenced code block (` ``` ` or `~~~`) detected in MDX body');
  }

  const tagPattern = new RegExp(
    `<(\\/?)(${BALANCED_MDX_TAGS.join('|')})(?=\\s|\\/|>)([\\s\\S]*?)(\\/?)>`,
    'g'
  );

  const stack = [];
  let match;
  while ((match = tagPattern.exec(text)) !== null) {
    const isClosing = match[1] === '/';
    const tagName = match[2];
    const attrs = match[3] || '';
    const isSelfClosing = match[4] === '/' || attrs.trimEnd().endsWith('/');

    if (isClosing && isSelfClosing) {
      fileErrors.push(`Malformed MDX tag: </${tagName}/>`);
      continue;
    }

    if (isSelfClosing) {
      continue;
    }

    if (!isClosing) {
      stack.push(tagName);
    } else {
      if (stack.length === 0) {
        fileErrors.push(`Unexpected closing tag </${tagName}> with no matching opening tag`);
      } else {
        const last = stack[stack.length - 1];
        if (last === tagName) {
          stack.pop();
        } else {
          const openIdx = stack.lastIndexOf(tagName);
          if (openIdx === -1) {
            fileErrors.push(`Unexpected closing tag </${tagName}> (expected </${last}>)`);
          } else {
            const unclosedBetween = stack.slice(openIdx + 1);
            for (const unclosed of unclosedBetween) {
              fileErrors.push(`Unclosed MDX tag <${unclosed}> before </${tagName}>`);
            }
            stack.splice(openIdx);
          }
        }
      }
    }
  }

  for (const unclosed of stack) {
    fileErrors.push(`Unclosed MDX tag <${unclosed}>`);
  }
}

/**
 * Read and parse all `.mdx` news articles from a directory (without failing on validation).
 */
export function scanNewsDirectory(newsDir = path.join(process.cwd(), 'content', 'news')) {
  if (!fs.existsSync(newsDir)) {
    return [];
  }

  const entries = fs
    .readdirSync(newsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mdx'))
    .map((entry) => entry.name)
    .sort();

  const articles = [];
  for (const filename of entries) {
    const fullPath = path.join(newsDir, filename);
    const raw = fs.readFileSync(fullPath, 'utf8');
    try {
      const { data, body } = parseFrontmatter(raw);
      articles.push({
        filename,
        slug: filename.replace(/\.mdx$/, ''),
        path: path.relative(process.cwd(), fullPath).replace(/\\/g, '/'),
        title: typeof data.title === 'string' ? data.title.trim() : '',
        description: typeof data.description === 'string' ? data.description.trim() : '',
        date: typeof data.date === 'string' ? data.date.trim() : '',
        category: typeof data.category === 'string' ? data.category.trim() : '',
        tags: Array.isArray(data.tags) ? data.tags.map((t) => String(t).trim()).filter(Boolean) : [],
        readingTime: typeof data.readingTime === 'string' ? data.readingTime.trim() : '',
        sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl.trim() : '',
        sourceName: typeof data.sourceName === 'string' ? data.sourceName.trim() : '',
        featured: Boolean(data.featured),
        bodyLength: body.trim().length,
      });
    } catch {
      articles.push({
        filename,
        slug: filename.replace(/\.mdx$/, ''),
        path: path.relative(process.cwd(), fullPath).replace(/\\/g, '/'),
        title: '',
        description: '',
        date: '',
        category: '',
        tags: [],
        readingTime: '',
        sourceUrl: '',
        sourceName: '',
        featured: false,
        bodyLength: 0,
        parseError: true,
      });
    }
  }

  // Sort newest first by date, then filename descending
  articles.sort((a, b) => {
    const dateDiff = (b.date || '').localeCompare(a.date || '');
    if (dateDiff !== 0) return dateDiff;
    return b.filename.localeCompare(a.filename);
  });

  return articles;
}

/**
 * Run full validation across `content/news/*.mdx`.
 */
export function validateNewsDirectory(options = {}) {
  const newsDir = options.newsDir || path.join(process.cwd(), 'content', 'news');
  const allowEmpty = Boolean(options.allowEmpty);

  const errors = [];
  const warnings = [];
  const articles = [];

  if (!fs.existsSync(newsDir)) {
    if (!allowEmpty) {
      errors.push({ file: newsDir, message: `News directory does not exist: ${newsDir}` });
    }
    return { valid: errors.length === 0, count: 0, articles, errors, warnings };
  }

  const dirEntries = fs.readdirSync(newsDir, { withFileTypes: true });
  const mdxFiles = dirEntries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mdx'))
    .map((entry) => entry.name)
    .sort();

  for (const entry of dirEntries) {
    if (entry.isFile() && entry.name.endsWith('.md')) {
      warnings.push({
        file: entry.name,
        message: 'Found `.md` file instead of `.mdx`; news articles must use `.mdx` extension',
      });
    }
  }

  if (mdxFiles.length === 0 && !allowEmpty) {
    errors.push({
      file: newsDir,
      message: `No .mdx articles found in ${newsDir}`,
    });
    return { valid: false, count: 0, articles, errors, warnings };
  }

  const seenSlugs = new Map();
  const seenTitles = new Map();
  const seenSourceUrls = new Map();

  for (const filename of mdxFiles) {
    const fullPath = path.join(newsDir, filename);
    const relPath = path.relative(process.cwd(), fullPath).replace(/\\/g, '/');
    const fileErrors = [];
    const fileWarnings = [];

    const nameMatch = filename.match(FILENAME_RE);
    let filenameDate = null;
    let baseSlug = filename.replace(/\.mdx$/, '');

    if (!nameMatch) {
      fileErrors.push(
        `Invalid filename "${filename}": must match YYYY-MM-DD-<kebab-case-slug>.mdx (lowercase letters, digits, hyphens only)`
      );
    } else {
      filenameDate = nameMatch[1];
      baseSlug = nameMatch[2];
      if (!isValidDateString(filenameDate)) {
        fileErrors.push(`Invalid calendar date "${filenameDate}" in filename`);
      }
    }

    const fullSlug = filename.replace(/\.mdx$/, '');
    if (seenSlugs.has(baseSlug)) {
      fileErrors.push(`Duplicate slug "${baseSlug}" (already used by ${seenSlugs.get(baseSlug)})`);
    } else {
      seenSlugs.set(baseSlug, filename);
    }

    let raw;
    try {
      raw = fs.readFileSync(fullPath, 'utf8');
    } catch (err) {
      fileErrors.push(`Unable to read file: ${err.message}`);
      for (const msg of fileErrors) errors.push({ file: relPath, message: msg });
      continue;
    }

    let parsed;
    try {
      parsed = parseFrontmatter(raw);
    } catch (err) {
      fileErrors.push(err.message);
      for (const msg of fileErrors) errors.push({ file: relPath, message: msg });
      continue;
    }

    const { data, body } = parsed;

    // 1. title
    if (typeof data.title !== 'string' || !data.title.trim()) {
      fileErrors.push('Missing or empty required frontmatter field: `title`');
    } else {
      const normalizedTitle = data.title.trim().toLowerCase();
      if (seenTitles.has(normalizedTitle)) {
        fileErrors.push(
          `Duplicate article title "${data.title.trim()}" (already used in ${seenTitles.get(normalizedTitle)})`
        );
      } else {
        seenTitles.set(normalizedTitle, filename);
      }
    }

    // 2. description
    if (typeof data.description !== 'string' || !data.description.trim()) {
      fileErrors.push('Missing or empty required frontmatter field: `description`');
    }

    // 3. date
    if (typeof data.date !== 'string' || !isValidDateString(data.date.trim())) {
      fileErrors.push(
        `Invalid or missing frontmatter field \`date\`: "${String(data.date ?? '')}" (must be valid YYYY-MM-DD)`
      );
    } else if (filenameDate && data.date.trim() !== filenameDate) {
      fileWarnings.push(
        `Frontmatter date (${data.date.trim()}) differs from filename date prefix (${filenameDate})`
      );
    }

    // 4. category
    if (typeof data.category !== 'string' || !ALLOWED_CATEGORIES.includes(data.category.trim())) {
      fileErrors.push(
        `Invalid or missing frontmatter field \`category\`: "${String(data.category ?? '')}". Allowed: ${ALLOWED_CATEGORIES.join(' | ')}`
      );
    }

    // 5. tags
    if (
      !Array.isArray(data.tags) ||
      data.tags.length === 0 ||
      data.tags.some((t) => typeof t !== 'string' || !t.trim())
    ) {
      fileErrors.push('Frontmatter field `tags` must be a non-empty array of non-empty strings');
    }

    // 6. readingTime
    if (typeof data.readingTime !== 'string' || !data.readingTime.trim()) {
      fileErrors.push('Missing or empty required frontmatter field: `readingTime`');
    }

    // 7. sourceUrl
    if (!isValidHttpUrl(data.sourceUrl)) {
      fileErrors.push(
        `Invalid or missing frontmatter field \`sourceUrl\`: "${String(data.sourceUrl ?? '')}" (must be a valid http/https URL)`
      );
    } else {
      const normUrl = normalizeUrl(data.sourceUrl);
      if (seenSourceUrls.has(normUrl)) {
        fileErrors.push(
          `Duplicate \`sourceUrl\` "${data.sourceUrl.trim()}" (already used in ${seenSourceUrls.get(normUrl)})`
        );
      } else {
        seenSourceUrls.set(normUrl, filename);
      }
    }

    // 8. sourceName
    if (typeof data.sourceName !== 'string' || !data.sourceName.trim()) {
      fileErrors.push('Missing or empty required frontmatter field: `sourceName`');
    }

    // 9. featured (optional boolean)
    if (data.featured !== undefined && typeof data.featured !== 'boolean') {
      fileErrors.push(
        `Frontmatter field \`featured\` must be a boolean (true/false), got: ${JSON.stringify(data.featured)}`
      );
    }

    // 10. MDX integrity
    checkMdxIntegrity(body, fileErrors, fileWarnings);

    for (const msg of fileErrors) {
      errors.push({ file: relPath, message: msg });
    }
    for (const msg of fileWarnings) {
      warnings.push({ file: relPath, message: msg });
    }

    articles.push({
      filename,
      slug: fullSlug,
      path: relPath,
      title: typeof data.title === 'string' ? data.title.trim() : '',
      description: typeof data.description === 'string' ? data.description.trim() : '',
      date: typeof data.date === 'string' ? data.date.trim() : '',
      category: typeof data.category === 'string' ? data.category.trim() : '',
      tags: Array.isArray(data.tags) ? data.tags.map((t) => String(t).trim()) : [],
      readingTime: typeof data.readingTime === 'string' ? data.readingTime.trim() : '',
      sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl.trim() : '',
      sourceName: typeof data.sourceName === 'string' ? data.sourceName.trim() : '',
      featured: Boolean(data.featured),
    });
  }

  articles.sort((a, b) => {
    const dateDiff = (b.date || '').localeCompare(a.date || '');
    if (dateDiff !== 0) return dateDiff;
    return b.filename.localeCompare(a.filename);
  });

  return {
    valid: errors.length === 0,
    count: articles.length,
    articles,
    errors,
    warnings,
  };
}

function parseCliArgs(argv) {
  const args = {
    json: false,
    allowEmpty: false,
    newsDir: process.env.NEWS_DIR || path.join(process.cwd(), 'content', 'news'),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--json') {
      args.json = true;
    } else if (token === '--allow-empty') {
      args.allowEmpty = true;
    } else if (token === '--dir' && argv[i + 1]) {
      args.newsDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (token === '-h' || token === '--help') {
      console.log(
        [
          'Usage: node scripts/validate-news.mjs [options]',
          '',
          'Options:',
          '  --json          Output structured JSON news inventory to stdout',
          '  --allow-empty   Exit 0 even if content/news/ is missing or empty',
          '  --dir <path>    Override news directory (default: content/news)',
          '  -h, --help      Show this help message',
        ].join('\n')
      );
      process.exit(0);
    }
  }

  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const result = validateNewsDirectory({
    newsDir: args.newsDir,
    allowEmpty: args.allowEmpty,
  });

  if (args.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.valid) {
      for (const err of result.errors) {
        process.stderr.write(`[ERROR] ${err.file}: ${err.message}\n`);
      }
      process.exit(1);
    }
    return;
  }

  if (result.warnings.length > 0) {
    console.warn(`⚠️  ${result.warnings.length} warning(s):`);
    for (const w of result.warnings) {
      console.warn(`   - ${w.file}: ${w.message}`);
    }
  }

  if (!result.valid) {
    console.error(`❌ News validation failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`   - ${err.file}: ${err.message}`);
    }
    process.exit(1);
  }

  console.log(`✅ Validated ${result.count} news article(s) in ${path.relative(process.cwd(), args.newsDir) || args.newsDir} with 0 errors.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
