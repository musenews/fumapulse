import Link from 'next/link';
import { ArrowUpRight, Gift } from 'lucide-react';
import { FREEBIES, generatedLabel, obtainLabel } from '@/lib/freebies';

export function FreebieStrip() {
  const top = FREEBIES.slice(0, 3);
  if (top.length === 0) return null;

  return (
    <section aria-label="羊毛精选" className="px-(--lp-gutter) py-(--lp-section)">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-lp-ink-2">FREEBIE RADAR · {generatedLabel()} 更新</p>
          <h2 className="mt-2 inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-lp-ink sm:text-3xl">
            <Gift aria-hidden className="size-7 text-lp-orange" />
            羊毛精选
          </h2>
        </div>
        <Link
          href="/freebies"
          className="inline-flex h-10 items-center gap-1.5 border border-lp-line-strong bg-lp-yellow px-4 text-sm font-medium text-lp-on-yellow transition-none hover:bg-lp-ink hover:text-lp-paper"
        >
          查看全部福利
          <ArrowUpRight aria-hidden className="size-4" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {top.map((item) => (
          <a
            key={item.url}
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="group flex flex-col border border-lp-line-strong bg-lp-paper-2 p-4 transition-none hover:bg-lp-ink"
          >
            <span className="font-mono text-[11px] text-lp-ink-2 group-hover:text-lp-paper/70">
              {obtainLabel(item.obtain)}
              {item.quality != null && <> · 质量 {item.quality}/5</>}
            </span>
            <span className="mt-2 line-clamp-2 font-medium leading-snug text-lp-ink group-hover:text-lp-paper">
              {item.title}
            </span>
            {(item.reason || item.summary) && (
              <span className="mt-2 line-clamp-2 text-sm leading-relaxed text-lp-ink-2 group-hover:text-lp-paper/70">
                {item.reason || item.summary}
              </span>
            )}
            <span className="mt-auto pt-3 font-mono text-xs text-lp-ink-2 group-hover:text-lp-paper/70">
              {item.source}
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}
