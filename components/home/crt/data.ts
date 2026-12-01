import { TICK } from './motion';

/**
 * 80x24 Clack-style color terminal session rendered on the curved 3D CRT glass.
 * Uses pure ASCII + Clack box/spinner glyphs supported by the WebGL glyph atlas.
 */
export const COLS = 80;
export const ROWS = 24;

type Span = readonly [text: string, style: number];
type Line = readonly Span[];

const plain = (text: string): Span => [text, 0];
const dim = (text: string): Span => [text, 1];
const accent = (text: string): Span => [text, 2];
const inverse = (text: string): Span => [text, 3];
const caret = (text: string): Span => [text, 4];

export interface Frame {
  at: number;
  lines: readonly Line[];
  top: number;
  status?: string;
}

interface Option {
  label: string;
  hint?: string;
}

const feeds: Option[] = [
  { label: 'Hot Community Pulse', hint: 'Zhihu + Xiaohongshu + Hupu + GitHub Trending' },
  { label: 'Flagship Model Showdown', hint: 'DeepSeek / Claude / Gemini / GPT / Qwen' },
  { label: 'AI Coding & Vibe Coding', hint: 'Claude Code, Cursor, Agent workflows' },
  { label: 'GPU & Silicon Buying Guide', hint: 'RTX 50 series, local inference, cost/perf' },
  { label: 'Robotics & Hardware Viral', hint: 'Embodied AI, consumer AI devices' },
];

const pipelines: Option[] = [
  { label: 'Google Jules Hourly Cron', hint: '0 * * * * -> AUTO_CREATE_PR' },
  { label: 'Manual Curated PR' },
  { label: 'Webhook Triggered Sync' },
];

const searches: Option[] = [
  { label: 'Static Multilingual CJK + EN', hint: 'Orama/ZBSearch -> out/api/search' },
  { label: 'Cloud Search API', hint: 'external key required' },
];

const deploys: Option[] = [
  { label: 'Cloudflare Pages', hint: 'Static HTML Export -> out/, global 300+ PoPs' },
  { label: 'GitHub Pages' },
  { label: 'Self-Hosted Edge CDN' },
];

const WORKSPACE = 'fumapulse-news';
const COMMAND = 'npx fumapulse sync --trending';
const SPINNER = '◒◐◓◑';

function heading(symbol: string, message: string): Line {
  return [accent(symbol), plain(`  ${message}`)];
}

function radio(label: string, active: boolean): Span[] {
  return active ? [accent('●'), plain(` ${label}`)] : [dim(`○ ${label}`)];
}

function textPrompt(message: string, placeholder: string, input: string): Line[] {
  const value = input ? [plain(`${input}█`)] : [caret(placeholder[0]), dim(placeholder.slice(1))];
  return [[dim('│')], heading('◆', message), [accent('│  '), ...value], [accent('└')]];
}

function selectPrompt(message: string, options: Option[], cursor: number): Line[] {
  const lines: Line[] = [[dim('│')], heading('◆', message)];
  for (let i = 0; i < options.length; i++) {
    const { label, hint } = options[i];
    const spans = radio(label, i === cursor);
    if (i === cursor && hint) spans.push(plain(' '), dim(`(${hint})`));
    for (const row of wrap(spans, COLS - 13)) lines.push([accent('│  '), ...row]);
  }
  lines.push(
    [accent('│  '), dim('↑/↓'), plain(' to navigate • '), dim('Enter:'), plain(' confirm')],
    [accent('└')],
  );
  return lines;
}

function confirmPrompt(message: string, value: boolean): Line[] {
  const answer = [...radio('Yes', value), dim(' / '), ...radio('No', !value)];
  return [[dim('│')], heading('◆', message), [accent('│  '), ...answer], [accent('└')]];
}

function wrap(spans: Span[], width: number): Span[][] {
  const rows: Span[][] = [[]];
  let length = 0;
  function put(text: string, style: number, fits: boolean) {
    if (!fits) {
      rows.push([]);
      length = 0;
    }
    rows[rows.length - 1].push([text, style]);
    length += text.length;
  }
  for (const [text, style] of spans) {
    const words = text.split(' ');
    for (let i = 0; i < words.length; i++) {
      if (i > 0) put(' ', style, length < width);
      if (words[i]) put(words[i], style, length === 0 || length + words[i].length <= width);
    }
  }
  return rows;
}

export function createSession() {
  const frames: Frame[] = [];
  const log: Line[] = [];
  let at = 0;
  let top = 0;

  function show(live: Line[], wait: number, status?: string) {
    const lines = log.concat(live);
    top = Math.max(top, lines.length - ROWS);
    frames.push({ at, lines, top, status });
    at += wait;
  }

  function answered(message: string, value: string) {
    log.push([dim('│')], heading('◇', message), [dim(`│  ${value}`)]);
  }

  function shell(typed: string, cursor: boolean): Line[] {
    return [[dim('$ '), plain(cursor ? `${typed}█` : typed)]];
  }

  function type(text: string, speed: number, status?: string) {
    for (let i = 1; i <= text.length; i++)
      show(shell(text.slice(0, i), true), speed, i === 1 ? status : undefined);
  }

  function select(
    message: string,
    options: Option[],
    moves: number,
    hold: number,
    status?: string,
  ) {
    show(selectPrompt(message, options, 0), hold, status);
    for (let i = 1; i <= moves; i++)
      show(selectPrompt(message, options, i % options.length), 2 * TICK);
    if (moves > 0) at += TICK;
    answered(message, options[moves % options.length].label);
  }

  function confirm(message: string, value: boolean) {
    show(confirmPrompt(message, value), 6 * TICK);
    answered(message, value ? 'Yes' : 'No');
  }

  show(shell('', true), 2 * TICK);
  type(COMMAND, 28, `typing ${COMMAND}`);
  show(shell(COMMAND, true), 2 * TICK);
  log.push(shell(COMMAND, false)[0]);
  show([], 2 * TICK);

  log.push([dim('┌  '), inverse('FumaPulse Hourly AI Dispatch')]);
  show(textPrompt('Newsroom workspace', 'fumapulse', ''), 5 * TICK, 'configuring dispatch');
  for (let i = 1; i <= WORKSPACE.length; i++)
    show(textPrompt('Newsroom workspace', 'fumapulse', WORKSPACE.slice(0, i)), 36);
  at += 3 * TICK;
  answered('Newsroom workspace', WORKSPACE);
  show([], TICK);

  select('Select trending signal feed', feeds, feeds.length, 5 * TICK, 'scanning zhihu / xhs / hupu');
  select('Automation pipeline', pipelines, 0, 5 * TICK, 'binding hourly jules cron');
  select('Static search engine', searches, 0, 5 * TICK);
  select('Edge deployment target', deploys, 0, 5 * TICK);
  confirm('Validate MDX frontmatter & auto-merge green PRs?', true);

  log.push([dim('│')]);
  const steps = [
    ['Collecting hot AI debates (Zhihu / XHS / Hupu)', 10],
    ['Generating verified MDX briefings', 8],
    ['Indexing multilingual CJK + EN search chunks', 6],
    ['Exporting static bundle to out/', 5],
  ] as const;
  let frame = 0;
  for (const [message, count] of steps) {
    for (let i = 0; i < count; i++, frame++) {
      const dots = '.'.repeat(Math.floor(frame / 4) % 4);
      const line = [accent(SPINNER[frame % 4]), plain(`  ${message}${dots}`)];
      show([line], TICK, frame === 0 ? 'syncing trending news' : undefined);
    }
  }
  log.push(heading('◇', '6 Trending Briefings Ready'));
  show([], 2 * TICK);
  log.push([dim('│')], [dim('└  '), inverse('Published to Cloudflare Pages')], []);
  show([], 2 * TICK, 'dispatch live · ready');

  const next: Line[] = [
    [],
    [plain('Explore Full Archive')],
    [accent('/news  (6 channels • live filters)')],
    [],
    [plain('Instant CJK + EN Search')],
    [accent('Press Cmd+K  or  "d" for dithered dark mode')],
    [],
    [plain('Hourly Google Jules auto-sync active on main branch.')],
  ];
  for (const line of next) {
    log.push(line);
    show([], TICK);
  }

  return { frames, rest: frames[frames.length - 1] };
}
