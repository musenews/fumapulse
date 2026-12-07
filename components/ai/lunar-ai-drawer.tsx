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
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  ListChecks,
  Paperclip,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { onOpenLunarAI } from './lunar-ai-bus';
import { type BankQuestion, type QuizAnswer, QuizEngine, optionMatchScore, splitPastes } from './quiz-engine';
import { MiniMascot } from './mini-mascot';
import { MarkdownLite } from './markdown-lite';
import {
  type AttachmentCategory,
  type AttachmentPayload,
  FILE_INPUT_ACCEPT,
  type ParsedAttachment,
  parseAttachmentFile,
} from './file-parser';

interface MessageAttachmentDisplay {
  name: string;
  summary: string;
  category: AttachmentCategory;
  previewUrl?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  displayAttachments?: MessageAttachmentDisplay[];
  payloadAttachments?: AttachmentPayload[];
  modelUsed?: string;
  fallback?: boolean;
  searched?: boolean;
  error?: boolean;
}

interface DetectedArticle {
  title: string;
  url: string;
  content: string;
}

interface QuizChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  answers?: QuizAnswer[];
  pending?: boolean;
}

function QuizAnswerView({ result, index, total }: { result: QuizAnswer; index: number; total: number }) {
  if (!result.found) {
    return (
      <div className="flex items-baseline gap-2">
        {total > 1 && <span className="font-mono text-[11px] text-lp-ink-2">{index + 1}.</span>}
        <span className="font-mono text-sm text-lp-ink-2">未找到</span>
      </div>
    );
  }
  const matched = result.matched;
  const correctLetters = matched
    ? matched.a.replace(/[^A-J]/g, '').split('')
    : [];
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        {total > 1 && <span className="font-mono text-[11px] text-lp-ink-2">{index + 1}.</span>}
        <span className="font-mono text-[26px] leading-none font-bold text-lp-orange">
          {result.answer}
        </span>
        {result.answerText && (
          <span className="text-[13.5px] font-medium text-lp-ink">{result.answerText}</span>
        )}
        {result.uncertain && (
          <span
            title="匹配把握不大，请展开原题核对"
            className="border border-lp-orange px-1 font-mono text-[10px] leading-none font-semibold text-lp-orange"
          >
            ?
          </span>
        )}
        {result.viaAI && (
          <span className="border border-lp-line px-1 font-mono text-[10px] leading-none text-lp-ink-2">
            AI
          </span>
        )}
      </div>
      {matched && (
        <details className="mt-1.5">
          <summary className="cursor-pointer font-mono text-[11px] text-lp-ink-2 select-none hover:text-lp-ink">
            原题核对
          </summary>
          <div className="mt-1.5 border border-lp-line bg-lp-paper px-2.5 py-2 text-xs leading-relaxed">
            <p className="text-lp-ink">{matched.s}</p>
            {matched.o.length > 0 && (
              <ul className="mt-1.5 space-y-0.5">
                {matched.o.map((opt, i) => {
                  const letter = String.fromCharCode(65 + i);
                  const isCorrect = correctLetters.includes(letter);
                  return (
                    <li
                      key={i}
                      className={
                        isCorrect
                          ? 'bg-lp-yellow/40 px-1 font-medium text-lp-ink'
                          : 'px-1 text-lp-ink-2'
                      }
                    >
                      {letter}. {opt}
                      {isCorrect ? ' ✓' : ''}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-1.5 font-mono text-[10px] text-lp-ink-2">
              题库原答案 {matched.a}
              {result.answer !== matched.a ? '（已按粘贴选项顺序换算）' : ''}
              {matched.c ? ` · ${matched.c}` : ''}
            </p>
          </div>
        </details>
      )}
    </div>
  );
}

const MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { id: 'deepseek-chat', label: 'DeepSeek Chat' },
] as const;

type ModelId = (typeof MODELS)[number]['id'];

const MAX_ATTACHMENTS = 3;

const HOME_PROMPTS = [
  '你是谁？坐在月球上平时都在干嘛？',
  '帮我盘点下最近 AI Agent 领域最值得关注的 3 个方向',
  '你支持上传哪些类型的文件？',
];

const ARTICLE_PROMPTS = [
  '用 3 句话提炼这篇文章的核心亮点',
  '这项进展对开发者或普通用户有什么实战启发？',
  '用通俗易懂的话解释文章里最关键的技术概念',
];

function AttachmentIcon({ category }: { category: AttachmentCategory }) {
  if (category === 'audio') return <FileAudio className="size-4 shrink-0 text-lp-orange" />;
  if (category === 'office') return <FileSpreadsheet className="size-4 shrink-0 text-lp-orange" />;
  if (category === 'text') return <FileCode2 className="size-4 shrink-0 text-lp-orange" />;
  return <FileText className="size-4 shrink-0 text-lp-orange" />;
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
  const [attachments, setAttachments] = useState<ParsedAttachment[]>([]);
  const [parsingFile, setParsingFile] = useState(false);
  const [article, setArticle] = useState<DetectedArticle | null>(null);
  const [useArticle, setUseArticle] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [mode, setMode] = useState<'chat' | 'quiz'>('chat');
  const [quizMessages, setQuizMessages] = useState<QuizChatMessage[]>([]);
  const [bankState, setBankState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [bankCount, setBankCount] = useState(0);
  const [quizBusy, setQuizBusy] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const quizEngineRef = useRef<QuizEngine | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingPromptRef = useRef<string | null>(null);

  const flashToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const refreshArticle = useCallback(() => {
    const found = detectCurrentArticle();
    setArticle(found);
    setUseArticle(Boolean(found));
  }, []);

  const loadBank = useCallback(async () => {
    if (quizEngineRef.current || bankState === 'loading') return;
    setBankState('loading');
    try {
      const res = await fetch('/mate-notes.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as BankQuestion[];
      quizEngineRef.current = new QuizEngine(data);
      setBankCount(quizEngineRef.current.size);
      setBankState('ready');
    } catch {
      setBankState('error');
    }
  }, [bankState]);

  const enterQuizMode = useCallback(() => {
    setMode('quiz');
    void loadBank();
    window.setTimeout(() => textareaRef.current?.focus(), 80);
  }, [loadBank]);

  // AI 判定：本地只做知识库检索（捞候选题），最终答案由 AI 给出
  const aiAnswerOne = useCallback(async (part: string): Promise<QuizAnswer> => {
    const engine = quizEngineRef.current;
    if (!engine) {
      return { found: false, answer: '', answerText: '', uncertain: true, matched: null, score: 0 };
    }
    const localFallback = () => engine.answerOne(part);
    const cands = engine.candidates(part, 8);
    if (cands.length === 0) return localFallback();

    const candText = cands
      .map((c, i) => {
        const q = c.question;
        const opts = q.o.map((o, j) => `${String.fromCharCode(65 + j)}. ${o}`).join('  ');
        return `【候选${i + 1}】题干：${q.s}\n选项：${opts || '（判断题，无选项）'}\n题库答案：${q.a}`;
      })
      .join('\n\n');

    const prompt = `你是题库答题助手。用户粘贴了一道考试题，粘贴文本可能带题号、st_编号、题型标记、水印、员工号、姓名，选项可能没有字母、顺序可能与题库不同、可能缺少最后一个选项，文字也可能有少量错别字或粘连。

【用户粘贴】
${part}

【题库检索到的候选题】
${candText}

请找出与用户粘贴是同一道题的候选，并给出该候选题库答案对应的正确选项文字：
- text 填候选题库答案字母对应的选项原文（多选题多个选项原文用「；」分隔；判断题填空字符串）。
- 如果没有任何候选与粘贴题目是同一道题，index 填 0。
- 不需要给出字母，字母由程序按粘贴顺序换算。

只输出一个 JSON 对象，不要输出任何其他文字：{"index":候选编号,"text":"正确选项原文"}`;

    const callModel = async (tryModel: string): Promise<QuizAnswer | null> => {
      // Hard cap per attempt so a stalled stream cannot hang the quiz:
      // on timeout this returns null and the caller falls through to
      // the next model, then to the local answer.
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 40_000);
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: tryModel,
            // Quiz judging must return clean JSON: never web-search.
            search: false,
            messages: [{ role: 'user', text: prompt }],
          }),
        });
        if (!res.ok || !res.body) return null;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let full = '';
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
              const ev = JSON.parse(jsonStr) as { type: string; text?: string };
              if (ev.type === 'delta' && ev.text) full += ev.text;
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      const jsonMatch = full.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;
      const parsed = JSON.parse(jsonMatch[0]) as {
        index?: number;
        text?: string;
      };
      const idx = typeof parsed.index === 'number' ? parsed.index : 0;
      if (idx < 1 || idx > cands.length) return null;
      const chosen = cands[idx - 1];
      const q = chosen.question;
      // 字母由本地按粘贴顺序换算，不用 AI 的字母判断
      const local = engine.answerWith(part, q);
      if (!local.found) return null;
      const aiText = (parsed.text ?? '').trim();
      // AI 的文字回显不可靠（字母已由本地换算），只在文字明显对不上
      // 且候选匹配分也低时才标低把握，避免正确答案被误报。
      const textMismatch =
        aiText.length > 0 &&
        local.answerText.length > 0 &&
        optionMatchScore(aiText, local.answerText) < 0.85 &&
        chosen.score < 0.6;
      return {
        ...local,
        uncertain: local.uncertain || textMismatch,
        score: chosen.score,
        viaAI: true,
      };
      } catch {
        return null;
      } finally {
        window.clearTimeout(timer);
      }
    };

    try {
      // Gemini 优先，失败或答不出时切 DeepSeek
      for (const tryModel of ['gemini-3.5-flash-lite', 'deepseek-chat']) {
        try {
          const result = await callModel(tryModel);
          if (result) return result;
        } catch {
          // try next model
        }
      }
      return localFallback();
    } catch {
      return localFallback();
    }
  }, []);

  const sendQuiz = useCallback(async () => {
    const text = input.trim();
    if (!text || quizBusy) return;
    const engine = quizEngineRef.current;
    if (!engine) {
      void loadBank();
      flashToast('本地数据还在加载，稍等一下再发');
      return;
    }
    const parts = splitPastes(text);
    if (parts.length === 0) return;
    const assistantId = `qa_${Date.now() + 1}`;
    setQuizMessages((prev) => [
      ...prev,
      { id: `qu_${Date.now()}`, role: 'user', text },
      { id: assistantId, role: 'assistant', pending: true },
    ]);
    setInput('');
    setQuizBusy(true);
    try {
      const answers = await Promise.all(parts.map((part) => aiAnswerOne(part)));
      setQuizMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, answers, pending: false } : m)),
      );
    } finally {
      setQuizBusy(false);
    }
  }, [input, quizBusy, loadBank, flashToast, aiAnswerOne]);

  useEffect(() => {
    return onOpenLunarAI((payload) => {
      refreshArticle();
      setOpen(true);
      if (payload.source === 'mascot-quiz') {
        enterQuizMode();
      } else {
        setMode('chat');
      }
      if (payload.prompt) {
        pendingPromptRef.current = payload.prompt;
      }
      window.setTimeout(() => textareaRef.current?.focus(), 80);
    });
  }, [refreshArticle, enterQuizMode]);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setOpen((prev) => {
          const next = !prev;
          if (next) {
            setMode('chat');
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
  }, [messages, streaming, quizMessages]);

  const handleFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      const incoming = Array.from(files);
      const remaining = MAX_ATTACHMENTS - attachments.length;
      if (remaining <= 0) {
        flashToast(`单条消息最多附带 ${MAX_ATTACHMENTS} 个文件`);
        return;
      }

      const toProcess = incoming.slice(0, remaining);
      if (incoming.length > remaining) {
        flashToast(`已截取前 ${remaining} 个文件（单条上限 ${MAX_ATTACHMENTS} 个）`);
      }

      setParsingFile(true);
      try {
        const parsed: ParsedAttachment[] = [];
        for (const f of toProcess) {
          try {
            const item = await parseAttachmentFile(f);
            parsed.push(item);
          } catch (err) {
            flashToast(err instanceof Error ? err.message : `无法解析「${f.name}」`);
          }
        }
        if (parsed.length > 0) {
          setAttachments((prev) => [...prev, ...parsed].slice(0, MAX_ATTACHMENTS));
        }
      } finally {
        setParsingFile(false);
      }
    },
    [attachments.length, flashToast],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }, []);

  const sendMessage = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      const filesToSend = overrideText ? [] : attachments;
      if ((!text && filesToSend.length === 0) || streaming || parsingFile) return;

      const defaultPrompt =
        filesToSend.length === 1 && filesToSend[0].category === 'image'
          ? '请帮我分析这张图片'
          : '请帮我阅读并总结这些附件的核心内容';

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: text || defaultPrompt,
        displayAttachments: filesToSend.map((a) => ({
          name: a.name,
          summary: a.summary,
          category: a.category,
          previewUrl: a.previewUrl,
        })),
        payloadAttachments: filesToSend.map((a) => a.payload),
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
        setAttachments([]);
      }
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      // Watchdog: if the stream goes silent (dead connection, stalled
      // upstream), abort instead of leaving the UI on "思考中" forever.
      // Server heartbeats arrive every ~8s while healthy, so 25s of
      // silence means the connection is truly stuck.
      let lastChunkAt = Date.now();
      let watchdogFired = false;
      const watchdog = window.setInterval(() => {
        if (Date.now() - lastChunkAt > 25_000) {
          watchdogFired = true;
          controller.abort();
        }
      }, 5_000);

      try {
        // Keep heavy binary inline attachments only on the last 2 turns so follow-ups stay snappy
        const payloadMessages = nextHistory.slice(-14).map((m, idx, arr) => {
          const isRecent = idx >= arr.length - 2;
          const filtered = m.payloadAttachments?.filter(
            (att) => att.kind === 'text' || isRecent,
          );
          return {
            role: m.role,
            text: m.text,
            attachments: filtered && filtered.length > 0 ? filtered : undefined,
          };
        });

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
        let sawDelta = false;
        let sawError = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          lastChunkAt = Date.now();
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
                search?: boolean;
                message?: string;
              };

              if (ev.type === 'meta' && ev.model) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          modelUsed: ev.model,
                          fallback: Boolean(ev.fallback),
                          searched: Boolean(ev.search),
                        }
                      : m,
                  ),
                );
              } else if (ev.type === 'delta' && ev.text) {
                sawDelta = true;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, text: m.text + ev.text } : m,
                  ),
                );
              } else if (ev.type === 'error' && ev.message) {
                sawError = true;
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
        if (!sawDelta && !sawError) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId && !m.text
                ? { ...m, text: '模型这次没有返回内容，换个问法或稍后再试。', error: true }
                : m,
            ),
          );
        }
      } catch (err) {
        if (watchdogFired) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? m.text
                  ? { ...m, text: `${m.text}\n\n（信号中断，回复可能不完整）` }
                  : {
                      ...m,
                      text: '月球信号超时了（25 秒没收到新内容），检查一下网络再发一次。',
                      error: true,
                    }
                : m,
            ),
          );
        } else if ((err as { name?: string })?.name !== 'AbortError') {
          const msg = err instanceof Error ? err.message : '网络异常，请稍后再试';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, text: m.text || msg, error: !m.text } : m,
            ),
          );
        }
      } finally {
        window.clearInterval(watchdog);
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [input, attachments, streaming, parsingFile, messages, model, useArticle, article],
  );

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
      if (mode === 'quiz') sendQuiz();
      else void sendMessage();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (mode === 'quiz') return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleFiles(files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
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
      <button
        type="button"
        aria-label="关闭月球 AI 终端"
        onClick={() => setOpen(false)}
        className="absolute inset-0 cursor-default bg-black/40 backdrop-blur-[2px]"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className="relative z-10 flex h-full w-full max-w-[500px] flex-col border-l border-lp-line-strong bg-lp-paper text-lp-ink shadow-2xl"
      >
        {/* Top Terminal Header */}
        <div className="flex items-center justify-between gap-2 border-b border-lp-line-strong bg-lp-paper-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-11 shrink-0 items-center justify-center border border-lp-line-strong bg-lp-paper">
              <MiniMascot busy={streaming || parsingFile} size={38} />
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
                {mode === 'quiz'
                  ? bankState === 'ready'
                    ? `题库速查 · ${bankCount.toLocaleString()} 题 · 粘题即答`
                    : bankState === 'error'
                      ? '本地数据加载失败，关闭后重试'
                      : '题库加载中...'
                  : streaming
                    ? '月球信号传输中...'
                    : parsingFile
                      ? '正在解析上传的文件...'
                      : '支持图片 · PDF · Word/Excel/PPT · 代码 · 音频'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {(mode === 'quiz' ? quizMessages.length > 0 : messages.length > 0) && (
              <button
                type="button"
                title="清空对话"
                onClick={() => {
                  if (mode === 'quiz') {
                    setQuizMessages([]);
                  } else {
                    stopStreaming();
                    setMessages([]);
                  }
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

        {/* Sub-bar: Model Switcher (答题模式为隐藏入口，表面与原版一致) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-lp-line bg-lp-paper px-4 py-2 font-mono text-[11px]">
          {mode === 'chat' ? (
            <>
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
              <span className="text-[10px] text-lp-ink-2">⌘I 呼出 · 支持拖入文件 / 粘贴截图</span>
            </>
          ) : (
            <>
              <span className="text-lp-ink-2">
                {bankState === 'ready'
                  ? `题库检索 + AI 判定 · ${bankCount.toLocaleString()} 题`
                  : bankState === 'error'
                    ? '本地数据加载失败'
                    : '本地数据加载中...'}
              </span>
              <button
                type="button"
                onClick={() => setMode('chat')}
                className="cursor-pointer text-[10px] text-lp-ink-2 underline-offset-2 hover:text-lp-ink hover:underline"
              >
                返回对话
              </button>
            </>
          )}
        </div>

        {mode === 'chat' && article && (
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
          {mode === 'quiz' ? (
            quizMessages.length === 0 ? (
              <div className="space-y-4">
                <div className="border border-lp-line-strong bg-lp-paper-2 p-4">
                  <p className="font-mono text-xs font-semibold text-lp-orange">
                    {'>'} QUIZ_LOOKUP // 本地题库匹配
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-lp-ink">
                    把题目粘贴进来，我只回答案 :D
                    <br />
                    带题号、编号、水印、员工号都没关系，选项没字母、顺序打乱、缺最后一个也行，我从题库里检索后用 AI 判定。一次粘多道题也可以。
                  </p>
                  <p className="mt-2 font-mono text-[11px] text-lp-ink-2">
                    {bankState === 'ready'
                      ? `题库已就绪：${bankCount.toLocaleString()} 题`
                      : bankState === 'error'
                        ? '本地数据加载失败，关闭后重试'
                        : '题库加载中...'}
                  </p>
                </div>
              </div>
            ) : (
              quizMessages.map((m) =>
                m.role === 'user' ? (
                  <div key={m.id} className="flex flex-col items-end gap-1">
                    <span className="font-mono text-[10px] text-lp-ink-2">YOU</span>
                    <div className="max-w-[88%] border border-lp-line-strong bg-lp-ink px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-lp-paper">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="flex flex-col items-start gap-1">
                    <span className="font-mono text-[10px] text-lp-ink-2">LUNAR_MATE · 题库速查</span>
                    <div className="w-full space-y-2.5 border border-lp-line bg-lp-paper-2/75 px-3.5 py-2.5">
                      {m.pending ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs text-lp-ink-2">
                          <span>AI 判定中</span>
                          <span className="inline-block h-3.5 w-2 animate-lp-caret bg-lp-orange" />
                        </span>
                      ) : (
                        (m.answers ?? []).map((r, i) => (
                          <QuizAnswerView key={i} result={r} index={i} total={m.answers?.length ?? 1} />
                        ))
                      )}
                    </div>
                  </div>
                ),
              )
            )
          ) : messages.length === 0 ? (
            <div className="space-y-4">
              <div className="border border-lp-line-strong bg-lp-paper-2 p-4">
                <p className="font-mono text-xs font-semibold text-lp-orange">
                  {'>'} EASTER_EGG_SIGNAL // 384,400 KM
                </p>
                <p className="mt-2 text-sm leading-relaxed text-lp-ink">
                  嘿！居然被你点到了月球上的隐藏开关 :D
                  <br />
                  我是 <strong>FumaPulse 月球小人</strong>，由 Google Gemini
                  多模态驱动。可以直接聊天、<strong>拖拽或上传 PDF / Word / Excel / PPT / 代码 / 音频</strong>，也可以{' '}
                  <strong>Ctrl+V 直接粘贴截图</strong> 让我看图分析！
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
                        m.searched ? ' · 联网' : ''
                      }${m.fallback ? ' (自动容灾)' : ''}`}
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
                  {m.displayAttachments && m.displayAttachments.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2">
                      {m.displayAttachments.map((att, idx) =>
                        att.previewUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={idx}
                            src={att.previewUrl}
                            alt={att.name}
                            className="max-h-44 border border-lp-paper/30 object-contain"
                          />
                        ) : (
                          <div
                            key={idx}
                            className="inline-flex max-w-full items-center gap-1.5 border border-lp-paper/30 bg-lp-paper/10 px-2 py-1 font-mono text-[11px] text-lp-paper"
                          >
                            <AttachmentIcon category={att.category} />
                            <span className="truncate">{att.name}</span>
                            <span className="shrink-0 opacity-70">({att.summary})</span>
                          </div>
                        ),
                      )}
                    </div>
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
        {mode === 'chat' && dragging && (
          <div className="pointer-events-none absolute inset-4 z-20 flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-lp-orange bg-lp-paper/92 px-4 text-center font-mono text-sm font-medium text-lp-orange">
            <span>松手即可上传文件给月球小人</span>
            <span className="text-[11px] text-lp-ink-2">
              图片 · PDF · Word / Excel / PPT · TXT / MD / CSV / 代码 · 音频
            </span>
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
          {mode === 'chat' && attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex max-w-full items-center gap-2 border border-lp-line-strong/70 bg-lp-paper px-2 py-1"
                >
                  {att.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="size-8 shrink-0 border border-lp-line object-cover"
                    />
                  ) : (
                    <AttachmentIcon category={att.category} />
                  )}
                  <div className="min-w-0 leading-tight">
                    <p className="max-w-[170px] truncate text-xs font-medium text-lp-ink">
                      {att.name}
                    </p>
                    <p className="font-mono text-[10px] text-lp-ink-2">{att.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center text-lp-ink-2 hover:text-lp-ink"
                    aria-label={`移除 ${att.name}`}
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={FILE_INPUT_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {mode === 'chat' && (
              <button
                type="button"
                title="上传文件或图片（支持 PDF/Word/Excel/PPT/代码/音频/图片，最多 3 个）"
                onClick={() => fileInputRef.current?.click()}
                disabled={streaming || parsingFile || attachments.length >= MAX_ATTACHMENTS}
                className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center border border-lp-line-strong bg-lp-paper text-lp-ink transition-none hover:bg-lp-ink hover:text-lp-paper disabled:opacity-40"
              >
                <Paperclip className="size-4" />
              </button>
            )}

            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                mode === 'quiz'
                  ? '粘贴题目，AI 直接答（带编号/水印/员工号也没关系）...'
                  : '输入问题，点击左侧回形针传文件，或 Ctrl+V 粘贴截图...'
              }
              className="max-h-32 min-h-10 flex-1 resize-none border border-lp-line-strong bg-lp-paper px-3 py-2 text-sm text-lp-ink outline-none placeholder:text-lp-ink-2/70 focus:border-lp-orange"
            />

            {mode === 'quiz' ? (
              <button
                type="button"
                onClick={() => void sendQuiz()}
                disabled={!input.trim() || bankState === 'loading' || quizBusy}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 border border-lp-line-strong bg-lp-yellow px-3.5 font-mono text-xs font-semibold text-lp-on-yellow transition-none hover:bg-lp-ink hover:text-lp-paper disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ListChecks className="size-3.5" />
                <span>答题</span>
              </button>
            ) : streaming ? (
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
                disabled={(!input.trim() && attachments.length === 0) || parsingFile}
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
