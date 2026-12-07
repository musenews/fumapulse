/**
 * Cloudflare Pages Function: POST /api/chat
 *
 * Streams multimodal chat completions from Google Gemini API directly on
 * Cloudflare's global edge network. Supports images, native PDFs, audio clips,
 * and extracted text/code/Office documents. Keeps GEMINI_API_KEY strictly
 * server-side, enforces per-IP sliding-window rate limits, and auto-falls back
 * across free-tier Gemini models on transient 503/429 errors.
 */

interface Env {
  GEMINI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

interface ChatImageLegacy {
  mimeType: string;
  data: string;
}

interface ChatAttachmentInput {
  kind: 'inline' | 'text';
  name: string;
  mimeType: string;
  data?: string; // raw base64 for kind === 'inline'
  text?: string; // plain UTF-8 text for kind === 'text'
}

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
  image?: ChatImageLegacy;
  attachments?: ChatAttachmentInput[];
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
  // Set false to disable web-search grounding (quiz judging does this).
  search?: boolean;
  // Temporary diagnostics: emit per-attempt failure details.
  debug?: boolean;
}

const ALLOWED_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'deepseek-chat',
] as const;

type AllowedModel = (typeof ALLOWED_MODELS)[number];

const GEMINI_MODELS: AllowedModel[] = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
];

const ALLOWED_INLINE_MIME_TYPES = new Set([
  // Images
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  // Native PDF (Gemini reads text, tables, charts, scanned pages)
  'application/pdf',
  // Native Audio
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/webm',
  'audio/flac',
]);

// Per-isolate sliding window rate limiter (protects free-tier quota from spam)
const ipMinuteHits = new Map<string, number[]>();
const ipHourHits = new Map<string, number[]>();
const LIMIT_PER_MINUTE = 12;
const LIMIT_PER_HOUR = 60;
const MAX_MESSAGES = 16;
const MAX_ATTACHMENTS_PER_MSG = 3;
const MAX_SINGLE_INLINE_B64 = 14_000_000; // ~10.5 MB raw binary
const MAX_TOTAL_INLINE_B64 = 18_000_000; // stays comfortably under Gemini 20 MB inline limit
const MAX_TEXT_ATTACHMENT_CHARS = 120_000;
const MAX_ARTICLE_CHARS = 24_000;

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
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

function jsonError(
  request: Request,
  status: number,
  message: string,
  extra?: Record<string, unknown>,
): Response {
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

  if (ipMinuteHits.size > 4000) ipMinuteHits.clear();
  if (ipHourHits.size > 4000) ipHourHits.clear();

  const mHits = (ipMinuteHits.get(ip) ?? []).filter((t) => now - t < minWindow);
  if (mHits.length >= LIMIT_PER_MINUTE) {
    const retryAfter = Math.max(1, Math.ceil((minWindow - (now - mHits[0])) / 1000));
    ipMinuteHits.set(ip, mHits);
    return {
      ok: false,
      retryAfter,
      reason: `请求太快啦，请 ${retryAfter} 秒后再试（每分钟限 ${LIMIT_PER_MINUTE} 次）。`,
    };
  }

  const hHits = (ipHourHits.get(ip) ?? []).filter((t) => now - t < hourWindow);
  if (hHits.length >= LIMIT_PER_HOUR) {
    const retryAfter = Math.max(10, Math.ceil((hourWindow - (now - hHits[0])) / 1000));
    ipHourHits.set(ip, hHits);
    return {
      ok: false,
      retryAfter,
      reason: `当前小时额度已达上限（每小时 ${LIMIT_PER_HOUR} 次），稍后再来找月球小人玩吧。`,
    };
  }

  mHits.push(now);
  hHits.push(now);
  ipMinuteHits.set(ip, mHits);
  ipHourHits.set(ip, hHits);
  return { ok: true };
}

function shanghaiToday(): string {
  const d = new Date(Date.now() + 8 * 3_600_000);
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${weekdays[d.getUTCDay()]}`;
}

function buildSystemInstruction(article?: ArticleContextInput, searchEnabled = false): string {
  const base = [
    '你是坐在 FumaPulse（AI 与前沿科技深度资讯站）像素月球顶端的隐藏彩蛋 AI 助手——「月球小人」（Lunar Mate）。',
    '性格与回复风格：聪明、直接、略带俏皮的极客感，默认用简洁清晰的简体中文回答（除非用户用英文提问）。',
    '排版规范：合理使用 Markdown（加粗重点、简洁列表、必要时附代码块），结论先行，拒绝水话和官腔。',
    '多模态能力：你可以直接阅读并分析用户上传的截图/图片、PDF 文档（含扫描件与图表）、Word/Excel/PPT 文档、代码与文本文件、以及音频文件，并结合用户当前阅读的 FumaPulse 资讯进行深度解读。如果不确定事实，请坦诚说明，不要编造。',
  ];

  if (searchEnabled) {
    base.push(
      `当前日期：${shanghaiToday()}（北京时间）。`,
      '你可以使用 Google 搜索获取最新信息：当问题涉及天气、新闻、价格、赛事、政策等时效性内容，或你对事实不确定时，先搜索再回答，并自然地说明信息来自哪些网站，不要凭记忆编造时效性事实。',
    );
  }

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
  if (picked === 'deepseek-chat') {
    return ['deepseek-chat', ...GEMINI_MODELS];
  }
  // Gemini 优先，全部失败时自动切 DeepSeek 兜底
  return [picked, ...GEMINI_MODELS.filter((m) => m !== picked), 'deepseek-chat'];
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
  const deepseekKey = (env.DEEPSEEK_API_KEY ?? '').trim();
  if (!apiKey && !deepseekKey) {
    return jsonError(
      request,
      503,
      '月球终端尚未配置 GEMINI_API_KEY / DEEPSEEK_API_KEY 环境变量，请先在 Cloudflare Pages 后台添加。',
    );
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

  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
  let totalInlineBytes = 0;
  let hasInlineAttachment = false;

  for (const m of rawMessages) {
    const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
    const parts: Array<Record<string, unknown>> = [];
    const text = typeof m.text === 'string' ? m.text.trim().slice(0, 12_000) : '';
    if (text) {
      parts.push({ text });
    }

    // Normalize legacy `image` + new `attachments[]`
    const attList: ChatAttachmentInput[] = [];
    if (Array.isArray(m.attachments)) {
      attList.push(...m.attachments.slice(0, MAX_ATTACHMENTS_PER_MSG));
    } else if (m.image && typeof m.image.data === 'string' && typeof m.image.mimeType === 'string') {
      attList.push({
        kind: 'inline',
        name: 'image',
        mimeType: m.image.mimeType,
        data: m.image.data,
      });
    }

    for (const att of attList) {
      const safeName = String(att.name || 'file').slice(0, 140);
      if (att.kind === 'inline' && typeof att.data === 'string' && typeof att.mimeType === 'string') {
        const mime = att.mimeType.toLowerCase().trim();
        if (!ALLOWED_INLINE_MIME_TYPES.has(mime)) {
          return jsonError(request, 400, `暂不支持直接解析此二进制格式：${mime}`);
        }
        if (att.data.length > MAX_SINGLE_INLINE_B64) {
          return jsonError(request, 400, `文件「${safeName}」超过 10MB 限制，请压缩后再试`);
        }
        totalInlineBytes += att.data.length;
        hasInlineAttachment = true;
        if (totalInlineBytes > MAX_TOTAL_INLINE_B64) {
          return jsonError(request, 400, '本次对话附带的文件总大小超过限制，请分批上传或清空对话重试');
        }
        parts.push({ text: `[已附带文件：${safeName} (${mime})]` });
        parts.push({
          inline_data: {
            mime_type: mime,
            data: att.data,
          },
        });
      } else if (att.kind === 'text' && typeof att.text === 'string') {
        const clipped = att.text.slice(0, MAX_TEXT_ATTACHMENT_CHARS);
        if (clipped.trim()) {
          parts.push({
            text: `【附件文件：${safeName}】\n${clipped}\n【附件结束】`,
          });
        }
      }
    }

    if (parts.length > 0) {
      contents.push({ role, parts });
    }
  }

  if (contents.length === 0) {
    return jsonError(request, 400, '请输入文字或附带文件');
  }

  // Web-search grounding applies to normal chat turns only. Quiz
  // judging calls opt out via `search: false`; the prompt-marker check
  // also covers older cached clients. Turns carrying binary
  // attachments stay on the plain path.
  const lastUserText =
    [...rawMessages].reverse().find((m) => m.role !== 'assistant')?.text ?? '';
  const looksLikeQuiz =
    lastUserText.includes('【题库检索到的候选题】') ||
    lastUserText.includes('只输出一个 JSON 对象');
  const wantSearch = body.search !== false && !looksLikeQuiz && !hasInlineAttachment;

  const geminiPayload = {
    system_instruction: {
      parts: [{ text: buildSystemInstruction(body.article) }],
    },
    contents,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 3072,
    },
  };

  const geminiSearchPayload = {
    system_instruction: {
      parts: [{ text: buildSystemInstruction(body.article, true) }],
    },
    contents,
    tools: [{ google_search: {} }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 3072,
    },
  };

  const deepseekBase = (env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').replace(/\/+$/, '');
  const deepseekPayload = {
    model: 'deepseek-chat',
    stream: true,
    temperature: 0.7,
    max_tokens: 3072,
    messages: [
      { role: 'system', content: buildSystemInstruction(body.article) },
      ...contents.map((c) => ({
        role: c.role === 'model' ? 'assistant' : 'user',
        content: c.parts
          .map((p) => (typeof p.text === 'string' ? p.text : ''))
          .filter(Boolean)
          .join('\n'),
      })),
    ],
  };

  const candidates = buildFallbackOrder(body.model);
  const requestedModel = candidates[0];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  // Timeouts: a hung upstream must never leave the client stuck on
  // "思考中" forever. Connect waits at most CONNECT_TIMEOUT_MS per
  // candidate; a mid-stream silence longer than STALL_TIMEOUT_MS ends
  // the attempt. Heartbeats keep the SSE connection visibly alive so
  // proxies do not silently drop it while the model thinks.
  const CONNECT_TIMEOUT_MS = 15_000;
  const STALL_TIMEOUT_MS = 30_000;
  const HEARTBEAT_MS = 8_000;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      };
      const heartbeat = setInterval(() => {
        try {
          emit({ type: 'ping' });
        } catch {
          // stream already closed
        }
      }, HEARTBEAT_MS);

      let lastStatus = 502;
      let lastErrMsg = '上游服务暂不可用';
      let delivered = false;

      try {
        emit({ type: 'ping' });

        for (const model of candidates) {
          const isDeepseek = model === 'deepseek-chat';
          if (isDeepseek && !deepseekKey) continue;
          if (!isDeepseek && !apiKey) continue;
          if (isDeepseek && hasInlineAttachment) {
            lastErrMsg = 'DeepSeek 不支持图片/PDF/音频附件，请切换 Gemini 模型';
            continue;
          }
          const url = isDeepseek
            ? `${deepseekBase}/chat/completions`
            : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;

          // Gemini chat turns try Google Search grounding first. Any
          // grounding failure (model without tool support, grounding
          // quota, empty grounded stream) falls back to the plain call
          // for the same model before moving to the next candidate.
          const attempts: Array<'search' | 'plain'> =
            !isDeepseek && wantSearch ? ['search', 'plain'] : ['plain'];
          let fatalStop = false;

          for (const attempt of attempts) {
            const useSearch = attempt === 'search';
            const attemptPayload = isDeepseek
              ? deepseekPayload
              : useSearch
                ? geminiSearchPayload
                : geminiPayload;

            const connectAbort = new AbortController();
            const connectTimer = setTimeout(() => connectAbort.abort(), CONNECT_TIMEOUT_MS);
            let res: Response;
            try {
              res = await fetch(url, {
                method: 'POST',
                signal: connectAbort.signal,
                headers: isDeepseek
                  ? {
                      Authorization: `Bearer ${deepseekKey}`,
                      'Content-Type': 'application/json',
                    }
                  : {
                      'x-goog-api-key': apiKey,
                      'Content-Type': 'application/json',
                    },
                body: JSON.stringify(attemptPayload),
              });
            } catch (err) {
              clearTimeout(connectTimer);
              lastStatus = 504;
              lastErrMsg =
                err instanceof Error && err.name === 'AbortError'
                  ? `${model} 连接超时`
                  : err instanceof Error
                    ? err.message
                    : '网络请求异常';
              if (body.debug) {
                emit({ type: 'debug', model, attempt, status: lastStatus, message: lastErrMsg });
              }
              continue;
            }
            clearTimeout(connectTimer);

            if (!res.ok || !res.body) {
              lastStatus = res.status;
              const errText = await res.text().catch(() => '');
              try {
                const parsed = JSON.parse(errText) as {
                  error?: { message?: string } | string;
                };
                lastErrMsg =
                  (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) ||
                  errText.slice(0, 200) ||
                  `HTTP ${res.status}`;
              } catch {
                lastErrMsg = errText.slice(0, 200) || `HTTP ${res.status}`;
              }
              if (body.debug) {
                emit({ type: 'debug', model, attempt, status: res.status, message: lastErrMsg });
              }
              if (!useSearch && ![429, 500, 502, 503, 504, 404].includes(res.status)) {
                fatalStop = true;
              }
              continue;
            }

            emit({
              type: 'meta',
              model,
              fallback: model !== requestedModel,
              search: useSearch,
            });

            const reader = res.body.getReader();
            let buffer = '';
            let gotDelta = false;
            let stalled = false;
            const sourceLinks: Array<{ title: string; uri: string }> = [];
            const seenSourceUris = new Set<string>();

            try {
              while (true) {
                const readPromise = reader.read();
                const timeoutPromise = new Promise<'stall'>((resolve) =>
                  setTimeout(() => resolve('stall'), STALL_TIMEOUT_MS),
                );
                const result = await Promise.race([readPromise, timeoutPromise]);
                if (result === 'stall') {
                  stalled = true;
                  void reader.cancel().catch(() => {});
                  break;
                }
                const { done, value } = result;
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
                    if (isDeepseek) {
                      const chunk = JSON.parse(jsonStr) as {
                        choices?: Array<{ delta?: { content?: string } }>;
                      };
                      const text = chunk.choices?.[0]?.delta?.content;
                      if (typeof text === 'string' && text.length > 0) {
                        gotDelta = true;
                        emit({ type: 'delta', text });
                      }
                    } else {
                      const chunk = JSON.parse(jsonStr) as {
                        candidates?: Array<{
                          content?: {
                            parts?: Array<{ text?: string; thought?: boolean }>;
                          };
                          groundingMetadata?: {
                            groundingChunks?: Array<{
                              web?: { uri?: string; title?: string };
                            }>;
                          };
                        }>;
                      };
                      const parts = chunk.candidates?.[0]?.content?.parts ?? [];
                      for (const part of parts) {
                        if (part.thought) continue;
                        if (typeof part.text === 'string' && part.text.length > 0) {
                          gotDelta = true;
                          emit({ type: 'delta', text: part.text });
                        }
                      }
                      const gChunks =
                        chunk.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
                      for (const g of gChunks) {
                        const uri = g.web?.uri?.trim();
                        if (!uri || seenSourceUris.has(uri)) continue;
                        seenSourceUris.add(uri);
                        let title = (g.web?.title ?? '').trim();
                        if (!title) {
                          try {
                            title = new URL(uri).hostname;
                          } catch {
                            title = '来源';
                          }
                        }
                        sourceLinks.push({ title: title.slice(0, 60), uri });
                      }
                    }
                  } catch {
                    // ignore non-JSON SSE heartbeat lines
                  }
                }
              }
            } catch (err) {
              lastErrMsg = err instanceof Error ? err.message : '流式传输中断';
              if (gotDelta) {
                emit({ type: 'error', message: '回复中途信号中断，请重试。' });
                delivered = true;
                break;
              }
              continue;
            }

            if (stalled) {
              lastStatus = 504;
              lastErrMsg = `${model} 回复超时`;
              if (gotDelta) {
                emit({ type: 'error', message: '回复中途超时了，请重试。' });
                delivered = true;
                break;
              }
              continue;
            }

            if (gotDelta) {
              if (useSearch && sourceLinks.length > 0) {
                emit({
                  type: 'delta',
                  text: `\n\n来源：${sourceLinks
                    .slice(0, 4)
                    .map((src) => `[${src.title}](${src.uri})`)
                    .join(' · ')}`,
                });
              }
              emit({ type: 'done' });
              delivered = true;
              break;
            }
            // Stream ended with no visible text (e.g. only thought parts):
            // treat as a failed attempt and try the next one.
            lastErrMsg = `${model} 未返回内容`;
          }

          if (delivered || fatalStop) break;
        }

        if (!delivered) {
          const friendly =
            lastStatus === 429
              ? '今日免费额度暂时拥挤或触发限流，请稍等片刻再试。'
              : `月球信号暂时波动（${lastStatus}）：${lastErrMsg}`;
          emit({ type: 'error', message: friendly });
        }
      } catch (err) {
        try {
          emit({
            type: 'error',
            message: err instanceof Error ? err.message : '流式传输中断',
          });
        } catch {
          // stream already closed
        }
      } finally {
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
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
