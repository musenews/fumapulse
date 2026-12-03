'use client';

import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  FileText,
  ImagePlus,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { onOpenLunarAI } from './lunar-ai-bus';
import { MiniMascot } from './mini-mascot';
import { MarkdownLite } from './markdown-lite';

interface AttachedImage {
  mimeType: string;
  data: string; // raw base64
  previewUrl: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imagePreview?: string;
  image?: { mimeType: string; data: string };
  modelUsed?: string;
  fallback?: boolean;
  error?: boolean;
}

interface DetectedArticle {
  title: string;
  url: string;
  content: string;
}

const MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
] as const;

type ModelId = (typeof MODELS)[number]['id'];

const HOME_PROMPTS = [
  '你是谁？坐在月球上平时都在干嘛？',
  '帮我盘点下最近 AI Agent 领域最值得关注的 3 个方向',
  '怎么给你传图片或截图？',
];

const ARTICLE_PROMPTS = [
  '用 3 句话提炼这篇文章的核心亮点',
  '这项进展对开发者或普通用户有什么实战启发？',
  '用通俗易懂的话解释文章里最关键的技术概念',
];

async function compressImageFile(file: File): Promise<AttachedImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });

  // Resize large photos to <= 1280px JPEG so uploads are snappy and well under edge limits
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('无法解析图片'));
    el.src = dataUrl;
  });

  const maxSide = 1280;
  let { width, height } = img;
  if (width > maxSide || height > maxSide) {
    const scale = maxSide / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器画布不可用');
  ctx.drawImage(img, 0, 0, width, height);

  const outMime = file.type === 'image/png' && file.size < 450_000 ? 'image/png' : 'image/jpeg';
  const outUrl = canvas.toDataURL(outMime, 0.85);
  const comma = outUrl.indexOf(',');
  return {
    mimeType: outMime,
    data: outUrl.slice(comma + 1),
    previewUrl: outUrl,
  };
}

function detectCurrentArticle(): DetectedArticle | null {
  if (typeof window === 'undefined') return null;
  const pathname = window.location.pathname;
  if (!pathname.startsWith('/news/') || pathname === '/news/') return null;

  const articleEl = document.querySelector('article');
  const h1 = articleEl?.querySelector('h1') ?? document.querySelector('h1');
  const title = (h1?.textContent ?? document.title).trim();
  const bodyText = (articleEl?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim();
  if (!title && !bodyText) return null;

  return {
    title,
    url: window.location.href,
    content: bodyText.slice(0, 18_000),
  };
}

export function LunarAIDrawer() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState<ModelId>('gemini-4-hydrogen');
  const [streaming, setStreaming] = useState(false);
  const [attached, setAttached] = useState<AttachedImage | null>(null);
  const [article, setArticle] = useState<DetectedArticle | null>(null);
  const [useArticle, setUseArticle] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingPromptRef = useRef<string | null>(null);

  const flashToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  const refreshArticle = useCallback(() => {
    const found = detectCurrentArticle();
    setArticle(found);
    setUseArticle(Boolean(found));
  }, []);

  useEffect(() => {
    return onOpenLunarAI((payload) => {
      refreshArticle();
      setOpen(true);
      if (payload.prompt) {
        pendingPromptRef.current = payload.prompt;
      }
      window.setTimeout(() => textareaRef.current?.focus(), 80);
    });
  }, [refreshArticle]);

  // Global keyboard shortcuts: Cmd/Ctrl + I toggles Easter egg, Esc closes
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setOpen((prev) => {
          const next = !prev;
          if (next) {
            refreshArticle();
            window.setTimeout(() => textareaRef.current?.focus(), 80);
          }
          return next;
        });
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, refreshArticle]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streaming]);

  const handleImageFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
      if (!imgFile) {
        flashToast('目前只支持上传图片文件（PNG/JPG/WebP）');
        return;
      }
      try {
        const compressed = await compressImageFile(imgFile);
        setAttached(compressed);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : '图片处理失败');
      }
    },
    [flashToast],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }, []);

  const sendMessage = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      const imageToSend = overrideText ? null : attached;
      if ((!text && !imageToSend) || streaming) return;

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: text || '请帮我分析这张图片',
        imagePreview: imageToSend?.previewUrl,
        image: imageToSend ? { mimeType: imageToSend.mimeType, data: imageToSend.data } : undefined,
      };
      const assistantId = `a_${Date.now() + 1}`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
      };

      const nextHistory = [...messages, userMsg];
      setMessages([...nextHistory, assistantMsg]);
      if (!overrideText) {
        setInput('');
        setAttached(null);
      }
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        // Keep image payload only on the last 2 turns so repeated requests stay fast and tiny
        const payloadMessages = nextHistory.slice(-14).map((m, idx, arr) => ({
          role: m.role,
          text: m.text,
          image: idx >= arr.length - 2 ? m.image : undefined,
        }));

        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            messages: payloadMessages,
            article: useArticle && article ? article : undefined,
          }),
        });

        if (!res.ok) {
          let errMsg = `请求失败（HTTP ${res.status}）`;
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson.error) errMsg = errJson.error;
          } catch {
            // fallback
          }
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: errMsg, error: true } : m)),
          );
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) {
          throw new Error('响应流为空');
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;

            try {
              const ev = JSON.parse(jsonStr) as {
                type: string;
                text?: string;
                model?: string;
                fallback?: boolean;
                message?: string;
              };

              if (ev.type === 'meta' && ev.model) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, modelUsed: ev.model, fallback: Boolean(ev.fallback) }
                      : m,
                  ),
                );
              } else if (ev.type === 'delta' && ev.text) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, text: m.text + ev.text } : m,
                  ),
                );
              } else if (ev.type === 'error' && ev.message) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, text: m.text || ev.message || '信号中断', error: true }
                      : m,
                  ),
                );
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          const msg = err instanceof Error ? err.message : '网络异常，请稍后再试';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, text: m.text || msg, error: !m.text } : m,
            ),
          );
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [input, attached, streaming, messages, model, useArticle, article],
  );

  // Execute any queued prompt passed when opening the drawer
  useEffect(() => {
    if (open && pendingPromptRef.current && !streaming) {
      const queued = pendingPromptRef.current;
      pendingPromptRef.current = null;
      void sendMessage(queued);
    }
  }, [open, streaming, sendMessage]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleImageFiles(files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handleImageFiles(e.dataTransfer.files);
  };

  if (!open) return null;

  const starterPrompts = useArticle && article ? ARTICLE_PROMPTS : HOME_PROMPTS;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="月球小人 · FumaPulse AI 彩蛋终端"
      className="fixed inset-0 z-50 flex justify-end"
    >
      {/* Subtle dithered/dimmed backdrop */}
      <button
        type="button"
        aria-label="关闭月球 AI 终端"
        onClick={() => setOpen(false)}
        className="absolute inset-0 cursor-default bg-black/40 backdrop-blur-[2px]"
      />

      {/* Editorial Paper-and-Ink Right Drawer */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className="relative z-10 flex h-full w-full max-w-[490px] flex-col border-l border-lp-line-strong bg-lp-paper text-lp-ink shadow-2xl"
      >
        {/* Top Terminal Header */}
        <div className="flex items-center justify-between gap-2 border-b border-lp-line-strong bg-lp-paper-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-11 shrink-0 items-center justify-center border border-lp-line-strong bg-lp-paper">
              <MiniMascot busy={streaming} size={38} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-xs font-semibold tracking-wider text-lp-ink">
                  LUNAR://AI
                </span>
                <span className="border border-lp-line-strong bg-lp-yellow px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold text-lp-on-yellow">
                  彩蛋解锁
                </span>
              </div>
              <p className="mt-0.5 truncate font-mono text-[11px] text-lp-ink-2">
                {streaming ? '月球信号传输中...' : '支持自由问答 · 传图/粘贴看图 · 文章研读'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                title="清空对话"
                onClick={() => {
                  stopStreaming();
                  setMessages([]);
                }}
                className="inline-flex size-8 cursor-pointer items-center justify-center border border-lp-line bg-lp-paper text-lp-ink-2 transition-colors hover:border-lp-line-strong hover:text-lp-ink"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
            <button
              type="button"
              title="关闭 (Esc)"
              onClick={() => setOpen(false)}
              className="inline-flex size-8 cursor-pointer items-center justify-center border border-lp-line bg-lp-paper text-lp-ink-2 transition-colors hover:border-lp-line-strong hover:text-lp-ink"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Sub-bar: Model Switcher & Current Article Context Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-lp-line bg-lp-paper px-4 py-2 font-mono text-[11px]">
          <label className="flex items-center gap-1.5 text-lp-ink-2">
            <Sparkles className="size-3.5 text-lp-orange" />
            <span>模型</span>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value as ModelId)}
              disabled={streaming}
              className="cursor-pointer border border-lp-line bg-lp-paper-2 px-1.5 py-0.5 font-mono text-[11px] text-lp-ink outline-none focus:border-lp-orange"
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <span className="text-[10px] text-lp-ink-2">⌘I 快捷呼出 · Ctrl+V 粘贴图片</span>
        </div>

        {article && (
          <div className="flex items-center justify-between gap-2 border-b border-lp-line bg-lp-paper-2/60 px-4 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-1.5">
              <FileText className="size-3.5 shrink-0 text-lp-orange" />
              <span className="truncate text-lp-ink">
                {useArticle ? `已关联本文：${article.title}` : `未关联本文（自由对话模式）`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setUseArticle((v) => !v)}
              className="shrink-0 cursor-pointer border border-lp-line bg-lp-paper px-2 py-0.5 font-mono text-[11px] text-lp-ink-2 hover:border-lp-line-strong hover:text-lp-ink"
            >
              {useArticle ? '取消关联' : '重新关联'}
            </button>
          </div>
        )}

        {/* Messages Scroll Area */}
        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="border border-lp-line-strong bg-lp-paper-2 p-4">
                <p className="font-mono text-xs font-semibold text-lp-orange">
                  {'>'} EASTER_EGG_SIGNAL // 384,400 KM
                </p>
                <p className="mt-2 text-sm leading-relaxed text-lp-ink">
                  嘿！居然被你点到了月球上的隐藏开关 :D
                  <br />
                  我是 <strong>FumaPulse 月球小人</strong>，由 Google Gemini
                  多模态驱动。你可以直接问我前沿 AI 技术、聊天、或者{' '}
                  <strong>直接粘贴截图 / 上传图片</strong> 让我看图分析。
                </p>
              </div>

              <div className="space-y-2">
                <p className="font-mono text-[11px] text-lp-ink-2">快捷开场：</p>
                <div className="flex flex-col gap-2">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="cursor-pointer border border-lp-line bg-lp-paper-2/60 px-3 py-2 text-left text-xs text-lp-ink transition-none hover:border-lp-line-strong hover:bg-lp-ink hover:text-lp-paper"
                    >
                      → {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col gap-1 ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <span className="font-mono text-[10px] text-lp-ink-2">
                  {m.role === 'user'
                    ? 'YOU'
                    : `LUNAR_MATE${m.modelUsed ? ` · ${m.modelUsed}` : ''}${
                        m.fallback ? ' (自动容灾)' : ''
                      }`}
                </span>

                <div
                  className={
                    m.role === 'user'
                      ? 'max-w-[88%] border border-lp-line-strong bg-lp-ink px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-lp-paper'
                      : `w-full border px-3.5 py-2.5 ${
                          m.error
                            ? 'border-lp-orange bg-lp-orange/10 text-lp-ink'
                            : 'border-lp-line bg-lp-paper-2/75 text-lp-ink'
                        }`
                  }
                >
                  {m.imagePreview && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={m.imagePreview}
                      alt="已上传图片"
                      className="mb-2 max-h-48 border border-lp-line object-contain"
                    />
                  )}
                  {m.role === 'user' ? (
                    m.text
                  ) : m.text ? (
                    <MarkdownLite content={m.text} />
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-lp-ink-2">
                      <span>思考中</span>
                      <span className="inline-block h-3.5 w-2 animate-lp-caret bg-lp-orange" />
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Drag-and-drop overlay */}
        {dragging && (
          <div className="pointer-events-none absolute inset-4 z-20 flex items-center justify-center border-2 border-dashed border-lp-orange bg-lp-paper/90 font-mono text-sm font-medium text-lp-orange">
            松手即可把图片交给月球小人看图分析
          </div>
        )}

        {/* Toast feedback */}
        {toastMsg && (
          <div className="mx-4 mb-2 border border-lp-orange bg-lp-paper-2 px-3 py-1.5 font-mono text-xs text-lp-orange">
            {toastMsg}
          </div>
        )}

        {/* Composer */}
        <div className="border-t border-lp-line-strong bg-lp-paper-2 p-3">
          {attached && (
            <div className="mb-2 flex items-center justify-between border border-lp-line bg-lp-paper p-1.5">
              <div className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={attached.previewUrl}
                  alt="待发送图片预览"
                  className="size-10 border border-lp-line object-cover"
                />
                <span className="font-mono text-[11px] text-lp-ink-2">
                  已附带图片（将用多模态看图分析）
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttached(null)}
                className="inline-flex size-6 cursor-pointer items-center justify-center text-lp-ink-2 hover:text-lp-ink"
                aria-label="移除图片"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                void handleImageFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              title="上传图片（也可直接 Ctrl+V 粘贴截图）"
              onClick={() => fileInputRef.current?.click()}
              disabled={streaming}
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center border border-lp-line-strong bg-lp-paper text-lp-ink transition-none hover:bg-lp-ink hover:text-lp-paper disabled:opacity-40"
            >
              <ImagePlus className="size-4" />
            </button>

            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder="输入问题，或直接 Ctrl+V 粘贴截图...（Enter 发送）"
              className="max-h-32 min-h-10 flex-1 resize-none border border-lp-line-strong bg-lp-paper px-3 py-2 text-sm text-lp-ink outline-none placeholder:text-lp-ink-2/70 focus:border-lp-orange"
            />

            {streaming ? (
              <button
                type="button"
                title="停止生成"
                onClick={stopStreaming}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 border border-lp-line-strong bg-lp-orange px-3 font-mono text-xs font-semibold text-white"
              >
                <Square className="size-3.5 fill-current" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void sendMessage()}
                disabled={!input.trim() && !attached}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 border border-lp-line-strong bg-lp-yellow px-3.5 font-mono text-xs font-semibold text-lp-on-yellow transition-none hover:bg-lp-ink hover:text-lp-paper disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="size-3.5" />
                <span>发送</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
