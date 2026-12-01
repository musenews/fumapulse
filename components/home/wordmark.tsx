'use client';

import { useEffect, useRef } from 'react';

const GLYPHS = '#-*>[]{}/=+fumapulse';
const WORD = 'FumaPulse';
const RATE = 38;
const HOLD_MS = 2200;

const EMPTY = 0;
const GHOST = 1;
const FALLING = 0;
const RESTING = 1;
const PUSHED = 2;
const STALE = 255;

/**
 * Direct port of fumadocs.dev sections/start/wordmark.tsx:
 * Falling typographic sand fills the giant `FumaPulse` wordmark, mouse cursor pushes grains
 * into highlighter-yellow bursts, holds when full, drains and refills.
 */
export function Wordmark() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sprites = document.createElement('canvas');
    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    let cols = 0;
    let rows = 0;
    let cellW = 0;
    let cellH = 0;
    let dpr = 1;
    let inside = new Uint8Array(0);
    let grain = new Uint8Array(0);
    let rest = new Uint8Array(0);
    let hot = new Uint8Array(0);
    let drawn = new Uint8Array(0);
    let origin = new Int32Array(0);
    let moved: number[] = [];
    let trail: number[] = [];
    let spawn = new Uint16Array(0);
    let hole = new Int16Array(0);
    let capacity = 0;
    let filled = 0;

    let visible = false;
    let raf = 0;
    let last = 0;
    let steps = 0;
    let parity = 0;
    let draining = false;
    let best = 0;
    let bestAt = 0;
    let pointer = -1;
    let ready = false;
    let disposed = false;
    let ghost = '';

    function face(size: number) {
      if (!host) return `600 ${size}px sans-serif`;
      const family =
        getComputedStyle(host).getPropertyValue('--font-geist-sans').trim() || 'sans-serif';
      return `600 ${size}px ${family}`;
    }

    function paintSprites() {
      if (!host) return;
      const style = getComputedStyle(host);
      ghost = style.getPropertyValue('--lp-ink-2').trim() || 'rgba(18,18,16,0.5)';
      const w = Math.max(1, Math.round(cellW * dpr));
      const h = Math.max(1, Math.round(cellH * dpr));
      sprites.width = w * GLYPHS.length;
      sprites.height = h * 3;
      const s = sprites.getContext('2d');
      if (!s) return;
      s.clearRect(0, 0, sprites.width, sprites.height);
      s.fillStyle = style.getPropertyValue('--lp-yellow').trim() || '#fff383';
      s.fillRect(0, PUSHED * h, sprites.width, h);
      s.font = face(Math.round(cellH * 0.9 * dpr));
      s.textAlign = 'center';
      s.textBaseline = 'middle';
      const ink = style.getPropertyValue('--lp-ink').trim() || '#121210';
      const colors = [ghost, ink, '#121210'];
      for (let lookIdx = 0; lookIdx < 3; lookIdx++) {
        s.fillStyle = colors[lookIdx];
        for (let g = 0; g < GLYPHS.length; g++) {
          s.fillText(GLYPHS[g], g * w + w / 2, lookIdx * h + h / 2 + dpr);
        }
      }
    }

    function look(i: number) {
      return hot[i] > 0 ? PUSHED : rest[i] > 1 ? RESTING : FALLING;
    }

    function drawSprite(want: number, x: number, y: number, w: number, h: number) {
      if (!ctx) return;
      const g = Math.floor((want - 2) / 3);
      ctx.drawImage(sprites, g * w, ((want - 2) % 3) * h, w, h, x, y, w, h);
    }

    function draw(t: number, all = false) {
      if (!ctx) return;
      const w = Math.max(1, Math.round(cellW * dpr));
      const h = Math.max(1, Math.round(cellH * dpr));
      const dot = Math.max(2, Math.round(2 * dpr));

      for (let k = 0; k < trail.length; k += 2) {
        ctx.clearRect(trail[k], trail[k + 1], w, h);
        const i = Math.floor(trail[k + 1] / h) * cols + Math.floor(trail[k] / (cellW * dpr));
        for (let d = 0; d < 4; d++) {
          const at = i + (d & 1) + (d >> 1) * cols;
          if (at >= 0 && at < drawn.length) drawn[at] = STALE;
        }
      }
      trail = [];

      for (let i = 0; i < grain.length; i++) {
        const want =
          grain[i] && origin[i] < 0 ? 2 + (grain[i] - 1) * 3 + look(i) : inside[i] ? GHOST : EMPTY;
        if (!all && want === drawn[i]) continue;
        drawn[i] = want;
        const x = Math.round((i % cols) * cellW * dpr);
        const y = Math.floor(i / cols) * h;
        ctx.clearRect(x, y, w, h);
        if (want === GHOST) {
          ctx.fillStyle = ghost;
          ctx.fillRect(x + Math.floor((w - dot) / 2), y + Math.floor((h - dot) / 2), dot, dot);
        } else if (want > GHOST) {
          drawSprite(want, x, y, w, h);
        }
      }

      for (const i of moved) {
        const from = origin[i];
        if (from < 0 || !grain[i]) continue;
        const x = Math.round(((from % cols) + ((i % cols) - (from % cols)) * t) * cellW * dpr);
        const y = Math.round(
          (Math.floor(from / cols) + (Math.floor(i / cols) - Math.floor(from / cols)) * t) * h,
        );
        drawSprite(2 + (grain[i] - 1) * 3 + look(i), x, y, w, h);
        trail.push(x, y);
      }
    }

    function layout() {
      if (!host || !canvas) return;
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (width <= 0 || height <= 0) return;

      const narrow = width < 640;
      cols = Math.max(16, Math.floor(width / (narrow ? 5 : 9)));
      cellW = width / cols;
      cellH = narrow ? 6 : 12;
      rows = Math.max(8, Math.floor(height / cellH));
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.round(cols * cellW * dpr);
      canvas.height = Math.round(rows * cellH * dpr);
      canvas.style.width = `${cols * cellW}px`;
      canvas.style.height = `${rows * cellH}px`;

      const mask = document.createElement('canvas');
      mask.width = width;
      mask.height = height;
      const m = mask.getContext('2d', { willReadFrequently: true });
      if (!m) return;

      m.font = face(100);
      const metrics = m.measureText(WORD);
      const measuredW = Math.max(
        1,
        (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || metrics.width),
      );
      const measuredAsc = Math.max(1, metrics.actualBoundingBoxAscent || 76);
      const fit = Math.min(width / measuredW, (height * 0.76) / measuredAsc);

      m.font = face(100 * fit);
      m.fillText(
        WORD,
        (metrics.actualBoundingBoxLeft || 0) * fit,
        height - Math.max(cellH * 2, height * 0.08),
      );

      const alpha = m.getImageData(0, 0, width, height).data;
      inside = new Uint8Array(cols * rows);
      grain = new Uint8Array(cols * rows);
      rest = new Uint8Array(cols * rows).fill(255);
      hot = new Uint8Array(cols * rows);
      drawn = new Uint8Array(cols * rows);
      origin = new Int32Array(cols * rows).fill(-1);
      moved = [];
      trail = [];
      capacity = 0;

      const over: number[] = [];
      for (let x = 0; x < cols; x++) {
        let hasCol = false;
        for (let y = 0; y < rows; y++) {
          const i = y * cols + x;
          const sx = Math.min(width - 1, Math.floor((x + 0.5) * cellW));
          const sy = Math.min(height - 1, Math.floor((y + 0.5) * cellH));
          if (alpha[(sy * width + sx) * 4 + 3] > 127) {
            inside[i] = 1;
            capacity++;
            hasCol = true;
          }
        }
        if (hasCol) over.push(x);
      }

      spawn = Uint16Array.from(over);
      hole = new Int16Array(cols);
      filled = 0;
      draining = false;
      best = 0;

      // Pre-fill 42% immediately so wordmark reads crisply on first paint / screenshot
      for (let i = 0; i < inside.length; i++) {
        if (!inside[i]) continue;
        const y = Math.floor(i / cols);
        if (reduceQuery.matches || y > rows * 0.45) {
          grain[i] = 1 + ((Math.imul(i, 2654435761) >>> 16) % GLYPHS.length);
          filled++;
        }
      }

      paintSprites();
      draw(0, true);
      ready = true;
    }

    function move(from: number, to: number) {
      origin[to] = origin[from] < 0 ? from : origin[from];
      origin[from] = -1;
      moved.push(to);
      grain[to] = grain[from];
      grain[from] = 0;
      hot[to] = hot[from];
      hot[from] = 0;
      rest[to] = 0;
      if (inside[to] && !inside[from]) filled++;
      else if (!inside[to] && inside[from]) filled--;
    }

    function free(to: number, x: number, y: number, held: boolean) {
      return x >= 0 && x < cols && !grain[to] && (inside[to] || !held || hole[x] > y);
    }

    function push() {
      const px = pointer % cols;
      const py = Math.floor(pointer / cols);
      const r = 3;
      for (let y = Math.max(0, py - r); y <= Math.min(rows - 1, py + r); y++) {
        for (let x = Math.max(0, px - r); x <= Math.min(cols - 1, px + r); x++) {
          const i = y * cols + x;
          if (!grain[i] || (x - px) ** 2 + (y - py) ** 2 > r * r) continue;
          const nx = x + Math.sign(x - px || (Math.random() < 0.5 ? -1 : 1));
          const ny = y + Math.sign(y - py);
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
          const to = ny * cols + nx;
          if (grain[to]) continue;
          move(i, to);
          hot[to] = 10;
        }
      }
    }

    function step(now: number) {
      for (const i of moved) origin[i] = -1;
      moved = [];
      for (let n = 0; n < 3 && !draining && spawn.length > 0; n++) {
        const x = spawn[Math.floor(Math.random() * spawn.length)];
        if (!grain[x]) grain[x] = 1 + Math.floor(Math.random() * GLYPHS.length);
      }

      if (pointer >= 0) push();

      for (let x = 0; x < cols; x++) {
        let y = rows - 1;
        while (y >= 0 && !(inside[y * cols + x] && !grain[y * cols + x])) y--;
        hole[x] = y;
      }

      parity ^= 1;
      for (let y = rows - 1; y >= 0; y--) {
        for (let k = 0; k < cols; k++) {
          const x = parity ? k : cols - 1 - k;
          const i = y * cols + x;
          if (!grain[i]) continue;
          if (hot[i] > 0) hot[i]--;
          if (rest[i] < 255) rest[i]++;
          if (y === rows - 1) {
            if (inside[i] && !draining) continue;
            grain[i] = 0;
            if (inside[i]) filled--;
            continue;
          }
          const below = i + cols;
          const held = inside[i] === 1 && !draining;
          if (free(below, x, y, held)) {
            move(i, below);
            continue;
          }
          const dx = Math.random() < 0.5 ? -1 : 1;
          if (free(below + dx, x + dx, y, held)) move(i, below + dx);
          else if (free(below - dx, x - dx, y, held)) move(i, below - dx);
          else if (!inside[i]) grain[i] = 0;
        }
      }

      if (filled > best) {
        best = filled;
        bestAt = now;
      } else if (!draining && filled > capacity * 0.88 && now - bestAt > HOLD_MS) {
        draining = true;
      }
      if (draining && filled <= 0) {
        draining = false;
        best = 0;
      }
    }

    function frame(now: number) {
      raf = 0;
      if (!visible || !ready || reduceQuery.matches) return;
      steps += (Math.min(250, now - (last || now)) * RATE) / 1000;
      last = now;
      for (; steps >= 1; steps--) step(now);
      draw(steps);
      raf = window.requestAnimationFrame(frame);
    }

    function start() {
      if (raf === 0 && visible && !reduceQuery.matches) {
        last = 0;
        raf = window.requestAnimationFrame(frame);
      }
    }

    function restart() {
      layout();
      start();
    }

    function onPointer(e: PointerEvent) {
      if (!ready || !canvas || e.pointerType !== 'mouse') return;
      const box = canvas.getBoundingClientRect();
      const x = Math.floor((e.clientX - box.left) / cellW);
      const y = Math.floor((e.clientY - box.top) / cellH);
      pointer = x >= 0 && x < cols && y >= 0 && y < rows ? y * cols + x : -1;
    }

    function onLeave() {
      pointer = -1;
    }

    const ro = new ResizeObserver(restart);
    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (visible) start();
      else {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    });
    const mo = new MutationObserver(() => {
      if (!ready) return;
      paintSprites();
      draw(steps, true);
    });

    void document.fonts
      .load(face(100))
      .catch(() => undefined)
      .then(() => {
        if (!disposed) ro.observe(host);
      });
    io.observe(host);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    reduceQuery.addEventListener('change', restart);
    host.addEventListener('pointermove', onPointer);
    host.addEventListener('pointerleave', onLeave);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      reduceQuery.removeEventListener('change', restart);
      host.removeEventListener('pointermove', onPointer);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      role="img"
      aria-label="FumaPulse"
      className="mx-(--lp-gutter) h-[clamp(96px,20vw,280px)] overflow-hidden"
    >
      <canvas ref={canvasRef} className="block" />
    </div>
  );
}
