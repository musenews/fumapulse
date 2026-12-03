/**
 * Cloudflare Pages Function: POST /api/chat
 *
 * Streams multimodal chat completions from Google Gemini API directly on
 * Cloudflare's global edge network. Keeps GEMINI_API_KEY strictly server-side,
 * enforces per-IP sliding-window rate limits, and auto-falls back across
 * free-tier Gemini models when an upstream model spikes with 503/429.
 */

interface Env {
  GEMINI_API_KEY?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

interface ChatImage {
  mimeType: string;
  data: string; // raw base64 (without data: prefix)
}

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
  image?: ChatImage;
}

interface ArticleContextInput {
  title?: string;
  url?: string;
  content?: string;
}

interface ChatRequestBody {
  messages?: ChatMessageInput[];
  model?: string;
  article?: ArticleContextInput;
}

const ALLOWED_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
] as const;

type AllowedModel = (typeof ALLOWED_MODELS)[number];

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

// Per-isolate sliding window rate limiter (protects free-tier quota from spam)
const ipMinuteHits = new Map<string, number[]>();
const ipHourHits = new Map<string, number[]>();
const LIMIT_PER_MINUTE = 12;
const LIMIT_PER_HOUR = 60;
const MAX_MESSAGES = 16;
const MAX_IMAGE_BASE64_LEN = 4_200_000; // ~3 MB raw image
const MAX_ARTICLE_CHARS = 24_000;

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true; // same-origin / server checks
  try {
    const u = new URL(origin);
    const host = u.hostname.toLowerCase();
    return (
      host === 'fumapulse.pages.dev' ||
      host.endsWith('.fumapulse.pages.dev') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin');
  const allowOrigin = origin && isAllowedOrigin(request) ? origin : 'https://fumapulse.pages.dev';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function jsonError(request: Request, status: number, message: string, extra?: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ error: message, ...extra }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(request),
    },
  });
}

function checkRateLimit(ip: string): { ok: true } | { ok: false; retryAfter: number; reason: string } {
  const now = Date.now();
  const minWindow = 60_000;
  const hourWindow = 3_600_000;

  // Periodic map cap to prevent unbounded memory growth
  if (ipMinuteHits.size > 4000) ipMinuteHits.clear();
  if (ipHourHits.size > 4000) ipHourHits.clear();

  const mHits = (ipMinuteHits.get(ip) ?? []).filter((t) => now - t < minWindow);
  if (mHits.length >= LIMIT_PER_MINUTE) {
    const retryAfter = Math.max(1, Math.ceil((minWindow - (now - mHits[0])) / 1000));
    ipMinuteHits.set(ip, mHits);
    return { ok: false, retryAfter, reason: `请求太快啦，请 ${retryAfter} 秒后再试（每分钟限 ${LIMIT_PER_MINUTE} 次）。` };
  }

  const hHits = (ipHourHits.get(ip) ?? []).filter((t) => now - t < hourWindow);
  if (hHits.length >= LIMIT_PER_HOUR) {
    const retryAfter = Math.max(10, Math.ceil((hourWindow - (now - hHits[0])) / 1000));
    ipHourHits.set(ip, hHits);
    return { ok: false, retryAfter, reason: `当前小时额度已达上限（每小时 ${LIMIT_PER_HOUR} 次），稍后再来找月球小人玩吧。` };
  }

  mHits.push(now);
  hHits.push(now);
  ipMinuteHits.set(ip, mHits);
  ipHourHits.set(ip, hHits);
  return { ok: true };
}

function buildSystemInstruction(article?: ArticleContextInput): string {
  const base = [
    '你是坐在 FumaPulse（AI 与前沿科技深度资讯站）像素月球顶端的隐藏彩蛋 AI 助手——「月球小人」（Lunar Mate）。',
    '性格与回复风格：聪明、直接、略带俏皮的极客感，默认用简洁清晰的简体中文回答（除非用户用英文提问）。',
    '排版规范：合理使用 Markdown（加粗重点、简洁列表、必要时附代码块），结论先行，拒绝水话和官腔。',
    '能力边界：你可以回答前沿 AI/技术问题、陪聊、分析用户粘贴或上传的图片，以及深度解读用户当前正在阅读的 FumaPulse 资讯文章。如果不确定实时最新动态，请坦诚说明，不要编造。',
  ];

  const title = (article?.title ?? '').trim().slice(0, 200);
  const content = (article?.content ?? '').trim().slice(0, MAX_ARTICLE_CHARS);
  if (title || content) {
    base.push(
      '\n---\n用户当前正在阅读以下 FumaPulse 站内文章，请优先结合这篇文章的事实来回答用户关于“这篇/本文/文章”的提问：',
      title ? `文章标题：${title}` : '',
      article?.url ? `文章链接：${article.url}` : '',
      content ? `文章正文摘录：\n${content}` : '',
    );
  }

  return base.filter(Boolean).join('\n');
}

function buildFallbackOrder(requested?: string): AllowedModel[] {
  const picked = ALLOWED_MODELS.includes(requested as AllowedModel)
    ? (requested as AllowedModel)
    : 'gemini-4-hydrogen';
  return [picked, ...ALLOWED_MODELS.filter((m) => m !== picked)];
}

export async function onRequestOptions(context: PagesContext): Promise<Response> {
  return new Response(null, { status: 204, headers: corsHeaders(context.request) });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const { request, env } = context;

  if (!isAllowedOrigin(request)) {
    return jsonError(request, 403, 'Forbidden origin');
  }

  const apiKey = (env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    return jsonError(request, 503, '月球终端尚未配置 GEMINI_API_KEY 环境变量，请先在 Cloudflare Pages 后台添加。');
  }

  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';

  const rate = checkRateLimit(clientIp);
  if (!rate.ok) {
    return new Response(JSON.stringify({ error: rate.reason }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(rate.retryAfter),
        ...corsHeaders(request),
      },
    });
  }

  let body: ChatRequestBody;
  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return jsonError(request, 400, '请求体不是有效的 JSON');
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  if (rawMessages.length === 0) {
    return jsonError(request, 400, '消息不能为空');
  }

  // Convert messages to native Gemini contents payload
  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
  for (const m of rawMessages) {
    const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
    const parts: Array<Record<string, unknown>> = [];
    const text = typeof m.text === 'string' ? m.text.trim().slice(0, 12_000) : '';
    if (text) {
      parts.push({ text });
    }
    if (m.image && typeof m.image.data === 'string' && typeof m.image.mimeType === 'string') {
      if (!ALLOWED_MIME_TYPES.has(m.image.mimeType)) {
        return jsonError(request, 400, `不支持的图片格式：${m.image.mimeType}`);
      }
      if (m.image.data.length > MAX_IMAGE_BASE64_LEN) {
        return jsonError(request, 400, '图片体积过大，请压缩到 3MB 以内再试');
      }
      parts.push({
        inline_data: {
          mime_type: m.image.mimeType,
          data: m.image.data,
        },
      });
    }
    if (parts.length > 0) {
      contents.push({ role, parts });
    }
  }

  if (contents.length === 0) {
    return jsonError(request, 400, '请输入文字或附带图片');
  }

  const geminiPayload = {
    system_instruction: {
      parts: [{ text: buildSystemInstruction(body.article) }],
    },
    contents,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 2048,
    },
  };

  const candidates = buildFallbackOrder(body.model);
  let upstream: Response | null = null;
  let usedModel: AllowedModel = candidates[0];
  let lastStatus = 502;
  let lastErrMsg = 'Gemini 上游服务暂不可用';

  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(geminiPayload),
      });

      if (res.ok && res.body) {
        upstream = res;
        usedModel = model;
        break;
      }

      lastStatus = res.status;
      const errText = await res.text().catch(() => '');
      try {
        const parsed = JSON.parse(errText) as { error?: { message?: string } };
        lastErrMsg = parsed.error?.message || errText.slice(0, 200) || `HTTP ${res.status}`;
      } catch {
        lastErrMsg = errText.slice(0, 200) || `HTTP ${res.status}`;
      }

      // Retry next fallback model on transient overload (503/500/429) or unavailable (404)
      if (![429, 500, 502, 503, 504, 404].includes(res.status)) {
        break;
      }
    } catch (err) {
      lastErrMsg = err instanceof Error ? err.message : '网络请求异常';
    }
  }

  if (!upstream || !upstream.body) {
    const friendly =
      lastStatus === 429
        ? '今日免费额度暂时拥挤或触发限流，请稍等片刻再试。'
        : `月球信号暂时波动（${lastStatus}）：${lastErrMsg}`;
    return jsonError(request, lastStatus === 429 ? 429 : 502, friendly);
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const upstreamReader = upstream.body.getReader();
  const requestedModel = candidates[0];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      };

      emit({
        type: 'meta',
        model: usedModel,
        fallback: usedModel !== requestedModel,
      });

      let buffer = '';
      try {
        while (true) {
          const { done, value } = await upstreamReader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr || jsonStr === '[DONE]') continue;

            try {
              const chunk = JSON.parse(jsonStr) as {
                candidates?: Array<{
                  content?: {
                    parts?: Array<{ text?: string; thought?: boolean }>;
                  };
                }>;
              };
              const parts = chunk.candidates?.[0]?.content?.parts ?? [];
              for (const part of parts) {
                if (part.thought) continue;
                if (typeof part.text === 'string' && part.text.length > 0) {
                  emit({ type: 'delta', text: part.text });
                }
              }
            } catch {
              // Ignore partial or non-JSON SSE heartbeat lines
            }
          }
        }
        emit({ type: 'done' });
      } catch (err) {
        emit({
          type: 'error',
          message: err instanceof Error ? err.message : '流式传输中断',
        });
      } finally {
        controller.close();
      }
    },
    cancel() {
      void upstreamReader.cancel();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      ...corsHeaders(request),
    },
  });
}
