'use client';

import { type ReactNode, useState } from 'react';
import { Check, Copy } from 'lucide-react';

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-2.5 overflow-hidden border border-lp-line-strong/60 bg-lp-paper">
      <div className="flex items-center justify-between border-b border-lp-line bg-lp-paper-2 px-2.5 py-1 font-mono text-[11px] text-lp-ink-2">
        <span>{lang || 'code'}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex cursor-pointer items-center gap-1 text-lp-ink-2 transition-colors hover:text-lp-ink"
        >
          {copied ? <Check className="size-3 text-lp-orange" /> : <Copy className="size-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-lp-ink">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Match inline code, bold, markdown links, and italic
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)|\*[^*\n]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="border border-lp-line bg-lp-paper-2 px-1 py-0.5 font-mono text-[0.88em] text-lp-ink"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-lp-ink">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith('[')) {
      const m = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const href = m[2];
        const external = href.startsWith('http');
        nodes.push(
          <a
            key={key++}
            href={href}
            target={external ? '_blank' : undefined}
            rel={external ? 'noreferrer noopener' : undefined}
            className="text-lp-orange underline decoration-lp-orange/50 underline-offset-2 hover:decoration-lp-orange"
          >
            {m[1]}
          </a>,
        );
      } else {
        nodes.push(tok);
      }
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      nodes.push(<em key={key++}>{tok.slice(1, -1)}</em>);
    }
    last = match.index + tok.length;
  }

  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

export function MarkdownLite({ content }: { content: string }) {
  const blocks: ReactNode[] = [];
  const fenceParts = content.split(/```(\w*)\n?([\s\S]*?)```/g);
  let blockKey = 0;

  for (let i = 0; i < fenceParts.length; i += 3) {
    const prose = fenceParts[i] ?? '';
    if (prose.trim()) {
      const lines = prose.split(/\r?\n/);
      let listBuf: { ordered: boolean; items: string[] } | null = null;

      const flushList = () => {
        if (!listBuf) return;
        const Tag = listBuf.ordered ? 'ol' : 'ul';
        blocks.push(
          <Tag
            key={blockKey++}
            className={`my-2 space-y-1 pl-5 ${listBuf.ordered ? 'list-decimal' : 'list-disc'}`}
          >
            {listBuf.items.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                {renderInline(item)}
              </li>
            ))}
          </Tag>,
        );
        listBuf = null;
      };

      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();

        if (!trimmed) {
          flushList();
          continue;
        }

        const ulMatch = trimmed.match(/^[-*•]\s+(.*)$/);
        const olMatch = trimmed.match(/^\d+\.\s+(.*)$/);
        if (ulMatch) {
          if (listBuf && listBuf.ordered) flushList();
          if (!listBuf) listBuf = { ordered: false, items: [] };
          listBuf.items.push(ulMatch[1]);
          continue;
        }
        if (olMatch) {
          if (listBuf && !listBuf.ordered) flushList();
          if (!listBuf) listBuf = { ordered: true, items: [] };
          listBuf.items.push(olMatch[1]);
          continue;
        }

        flushList();

        const hMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
        if (hMatch) {
          const level = hMatch[1].length;
          blocks.push(
            <p
              key={blockKey++}
              className={`mt-3 mb-1.5 font-semibold text-lp-ink ${
                level === 1 ? 'text-base' : 'text-[14px]'
              }`}
            >
              {renderInline(hMatch[2])}
            </p>,
          );
          continue;
        }

        if (trimmed.startsWith('>')) {
          blocks.push(
            <blockquote
              key={blockKey++}
              className="my-2 border-l-2 border-lp-orange bg-lp-paper-2/70 py-1 pr-2 pl-3 text-lp-ink-2"
            >
              {renderInline(trimmed.replace(/^>\s?/, ''))}
            </blockquote>,
          );
          continue;
        }

        blocks.push(
          <p key={blockKey++} className="my-1.5 leading-relaxed">
            {renderInline(trimmed)}
          </p>,
        );
      }
      flushList();
    }

    if (i + 2 < fenceParts.length) {
      const lang = (fenceParts[i + 1] ?? '').trim();
      const code = (fenceParts[i + 2] ?? '').replace(/\n$/, '');
      blocks.push(<CodeBlock key={blockKey++} lang={lang} code={code} />);
    }
  }

  return <div className="space-y-0.5 text-[13.5px] text-lp-ink">{blocks}</div>;
}
