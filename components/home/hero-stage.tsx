'use client';

import Link from 'next/link';
import { type CSSProperties, useEffect, useRef } from 'react';
import { bayer8Threshold, DITHER_MASKS } from './dither';
import { Chip, type Layer } from './chip';
import { setStatus } from './status-store';
import {
  LEGS,
  MATE_H,
  MATE_W,
  SIT,
  SIT_WAVE_A,
  SIT_WAVE_B,
} from './mascot/sprite';
import {
  type MateInk,
  mateAt,
  mateInk,
  ORBIT_STEPS,
  paintMate,
} from './mascot/paint';
import { createTalk, type TalkController } from './mascot/talk';
import { openLunarAI } from '@/components/ai/lunar-ai-bus';

interface SatelliteConfig {
  layer: Layer;
  label: string;
  category: string;
  phase: number;
}

const SATELLITES: readonly SatelliteConfig[] = [
  { layer: 'core', label: '基础模型', category: '基础模型', phase: 0.14 },
  { layer: 'ui', label: 'AI 基础设施', category: 'AI 基础设施', phase: 0.52 },
  { layer: 'content', label: '具身智能', category: '具身智能', phase: 0.84 },
];

const CRATERS: readonly [number, number, number][] = [
  [-0.22, -0.42, 0.14],
  [-0.36, 0.16, 0.16],
  [-0.56, 0.12, 0.09],
  [0.14, 0.44, 0.11],
  [0.44, -0.18, 0.13],
  [0.24, -0.24, 0.08],
  [-0.12, 0.52, 0.09],
  [0.52, 0.28, 0.08],
  [-0.48, -0.26, 0.07],
  [0.04, 0.06, 0.1],
];

const MARIA: readonly [number, number, number][] = [
  [-0.32, 0.24, 0.34],
  [-0.14, 0.38, 0.28],
  [0.26, 0.22, 0.26],
  [0.44, 0.04, 0.22],
  [-0.45, -0.06, 0.24],
  [0.18, -0.14, 0.2],
];

interface Star {
  gx: number;
  gy: number;
  bright: boolean;
  burst: boolean;
  offset: number;
  period: number;
}

const BUBBLE_SHADOW: CSSProperties = {
  clipPath:
    'polygon(0 0, 100% 0, 100% calc(100% - 9px), var(--tail-b, 32px) calc(100% - 9px), var(--tail-tip, 24px) 100%, var(--tail-a, 20px) calc(100% - 9px), 0 calc(100% - 9px))',
  maskImage: DITHER_MASKS[6],
};

function hash32(n: number): number {
  let h = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

function readPalette(el: HTMLElement) {
  const style = getComputedStyle(el);
  const dark = document.documentElement.classList.contains('dark');
  return {
    dark,
    paper: style.getPropertyValue('--lp-paper').trim() || (dark ? '#0d0d0c' : '#f2f0ea'),
    ink: style.getPropertyValue('--lp-ink').trim() || (dark ? '#eceae2' : '#121210'),
    sun: style.getPropertyValue('--lp-sun').trim() || (dark ? '#ff7a33' : '#f25c05'),
    yellow: style.getPropertyValue('--lp-yellow').trim() || '#fff383',
  };
}

/**
 * Pixel-accurate port of fumadocs.dev Hero Celestial Stage + Pixel Anime Mascot:
 * - Bayer 8x8 ordered-dithered relief Moon rising over the horizon
 * - Interactive cursor-tracked directional sunlight vector
 * - Official Fumadocs pixel-art anime mascot sitting flush on the Moon's crown,
 *   waving hello, blinking, glancing toward cursor, with orbiting mini-moon halo
 *   and animated Bayer-shadowed speech bubble greeting in both Light & Dark modes
 * - Tilted 3D orbital ellipse + twinkling cross/burst starfield + shooting stars
 * - High-contrast opaque orbiting channel <Chip> links
 */
export function HeroStage() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mateRef = useRef<HTMLCanvasElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const talkRef = useRef<TalkController | null>(null);
  const waveUntilRef = useRef<number>(0);
  const mascotClicksRef = useRef<number[]>([]);
  const mascotClickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const mate = mateRef.current;
    const bubble = bubbleRef.current;
    if (!stage || !canvas || !mate || !bubble) return;
    const ctx = canvas.getContext('2d');
    const pen = mate.getContext('2d');
    if (!ctx || !pen) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let palette = readPalette(stage);
    let ink: MateInk = mateInk(getComputedStyle(stage));
    let popInk: MateInk = {
      ...ink,
      line: ink.lit,
      pen: ink.paper,
      lit: ink.line,
      paper: ink.pen,
    };

    const mateImage = new ImageData(MATE_W, MATE_H);
    const RING_CELLS = 21;
    let mateShown = -1;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let visible = true;
    let pointerOffsetX = 0;

    const light = { x: 0.72, y: 0.56 };
    const targetLight = { x: 0.72, y: 0.56 };

    let stars: Star[] = [];
    const CELL = 3;

    const RELIEF_N = 96;
    const reliefAlbedo = new Float32Array(RELIEF_N * RELIEF_N);
    const reliefNx = new Float32Array(RELIEF_N * RELIEF_N);
    const reliefNy = new Float32Array(RELIEF_N * RELIEF_N);
    const reliefHollow = new Uint8Array(RELIEF_N * RELIEF_N);

    (function bakeLunarRelief() {
      for (let row = 0; row < RELIEF_N; row++) {
        const y = 1 - ((row + 0.5) / RELIEF_N) * 2;
        for (let col = 0; col < RELIEF_N; col++) {
          const x = ((col + 0.5) / RELIEF_N) * 2 - 1;
          const idx = row * RELIEF_N + col;
          const r2 = x * x + y * y;
          if (r2 >= 1) continue;

          let mare = 0;
          for (const [mx, my, mr] of MARIA) {
            const d2 = (x - mx) ** 2 + (y - my) ** 2;
            const t = Math.max(0, 1 - d2 / (mr * mr));
            mare += t * t;
          }
          const mareClamp = Math.min(1, mare * 0.85);
          let albedo = 1.0 - 0.34 * mareClamp;
          let slopeX = 0;
          let slopeY = 0;
          let hollow = 0;

          for (const [cx, cy, cr] of CRATERS) {
            const dx = x - cx;
            const dy = y - cy;
            const dist = Math.hypot(dx, dy);
            const u = dist / cr;
            if (u < 1.35 && dist > 1e-4) {
              if (u < 0.85) {
                hollow = 1;
                const push = (u / 0.85) * 0.55;
                slopeX += (dx / dist) * push;
                slopeY += (dy / dist) * push;
                albedo -= 0.08 * (1 - u);
              } else {
                const rim = (1.35 - u) / 0.5;
                slopeX -= (dx / dist) * rim * 0.35;
                slopeY -= (dy / dist) * rim * 0.35;
                albedo += 0.1 * rim;
              }
            }
          }

          reliefAlbedo[idx] = Math.max(0.45, Math.min(1.18, albedo));
          reliefNx[idx] = slopeX;
          reliefNy[idx] = slopeY;
          reliefHollow[idx] = hollow;
        }
      }
    })();

    function rebuildStars() {
      const cols = Math.max(1, Math.floor(width / CELL));
      const rows = Math.max(1, Math.floor(height / CELL));
      const block = 22;
      const next: Star[] = [];
      for (let by = 0; by * block < rows; by++) {
        for (let bx = 0; bx * block < cols; bx++) {
          const h = hash32((bx * 73856093) ^ (by * 19349663));
          const rowFrac = ((by + 0.5) * block) / Math.max(1, rows);
          if (h % 100 >= 76 - rowFrac * 58) continue;
          const gx = bx * block + 3 + ((h >>> 8) % (block - 6));
          const gy = by * block + 3 + ((h >>> 16) % (block - 6));
          const g = hash32(h ^ 0x9e3779b9);
          next.push({
            gx,
            gy,
            bright: g % 6 === 0,
            burst: (g & 16) === 0,
            offset: (g >>> 8) % 64,
            period: 28 + ((g >>> 20) % 44),
          });
        }
      }
      stars = next;
    }

    function layoutMetrics() {
      const narrow = width < 460;
      const radius = narrow
        ? Math.min(width * 0.34, height * 0.3, 128)
        : Math.min(width * 0.33, height * 0.35, 192);
      const restCy = height - radius * (narrow ? 0.68 : 0.72);
      const cellPx = narrow
        ? Math.max(1.45, Math.min(1.9, radius / 78))
        : Math.max(1.75, Math.min(2.35, radius / 84));
      return { radius, restCy, cellPx };
    }

    function positionMascot(cx: number, cy: number, radius: number, cellPx: number) {
      if (!mate) return;
      const mateW = Math.round(MATE_W * cellPx);
      const mateH = Math.round(MATE_H * cellPx);
      const crownY = cy - radius;
      const top = Math.round(crownY - (MATE_H - LEGS) * cellPx);
      const left = Math.round(cx - mateW / 2);
      mate.style.width = `${mateW}px`;
      mate.style.height = `${mateH}px`;
      mate.style.left = `${left}px`;
      mate.style.top = `${top}px`;
    }

    function resize() {
      if (!stage || !canvas) return;
      const rect = stage.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      rebuildStars();
      const { radius, restCy, cellPx } = layoutMetrics();
      positionMascot(width * 0.5, restCy, radius, cellPx);
      talkRef.current?.place();
    }

    let shootActive = false;
    let shootStart = 0;
    let shootX = 0;
    let shootY = 0;
    let shootDir = 1;
    let shootSlope = 0.25;
    let nextShootAt = performance.now() + 2600;

    const bootAt = performance.now();
    // Wave enthusiastically right after boot greeting
    waveUntilRef.current = bootAt + 4200;

    const ORBIT_TILT = (-17 * Math.PI) / 180;
    const ORBIT_PERIOD = 38;

    function orbitPoint(phase: number, clockSec: number, radius: number) {
      const a = Math.min(radius * 1.32, Math.max(radius * 1.08, width * 0.41));
      const b = radius * 0.27;
      const angle = phase * Math.PI * 2 - (clockSec / ORBIT_PERIOD) * Math.PI * 2;
      const ex = a * Math.cos(angle);
      const ey = b * Math.sin(angle);
      const cosT = Math.cos(ORBIT_TILT);
      const sinT = Math.sin(ORBIT_TILT);
      return {
        x: ex * cosT - ey * sinT,
        y: -ex * sinT - ey * cosT,
        z: Math.sin(angle),
      };
    }

    function drawOrbitHalf(
      cx: number,
      cy: number,
      radius: number,
      front: boolean,
      progress: number,
    ) {
      if (!ctx) return;
      const a = Math.min(radius * 1.32, Math.max(radius * 1.08, width * 0.41));
      const b = radius * 0.27;
      const cosT = Math.cos(ORBIT_TILT);
      const sinT = Math.sin(ORBIT_TILT);
      const steps = 120;
      const maxAngle = Math.PI * 2 * progress;

      ctx.save();
      ctx.lineCap = 'butt';
      for (let pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass === 0 ? palette.paper : palette.ink;
        ctx.lineWidth = pass === 0 ? 4.5 : 1.35;
        ctx.beginPath();
        let penDown = false;
        for (let i = 0; i <= steps; i++) {
          const angle = (i / steps) * maxAngle;
          const z = Math.sin(angle);
          const matches = front ? z >= -0.02 : z <= 0.02;
          if (!matches) {
            penDown = false;
            continue;
          }
          const ex = a * Math.cos(angle);
          const ey = b * Math.sin(angle);
          const px = cx + (ex * cosT - ey * sinT);
          const py = cy - (-ex * sinT - ey * cosT);
          if (!penDown) {
            ctx.moveTo(px, py);
            penDown = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawStarfield(now: number, cx: number, cy: number, moonRadius: number) {
      if (!ctx) return;
      const tick = Math.floor(now / 150);
      const starLit = palette.dark ? palette.yellow : palette.sun;

      for (const s of stars) {
        const px = s.gx * CELL;
        const py = s.gy * CELL;
        if ((px - cx) ** 2 + (py - cy) ** 2 < (moonRadius + 6) ** 2) continue;

        const at = (tick + s.offset) % s.period;
        const level = !s.bright
          ? at === 0
            ? 1
            : 0
          : at === 1 && s.burst
            ? 3
            : at === 0 || (at === 2 && s.burst)
              ? 2
              : 1;

        if (level === 0) {
          ctx.fillStyle = palette.ink;
          ctx.fillRect(px, py, CELL, CELL);
          continue;
        }

        for (let d = -level; d <= level; d++) {
          const dist = Math.abs(d);
          const color = dist < 3 && s.bright ? starLit : palette.ink;
          ctx.fillStyle = color;
          ctx.fillRect(px + d * CELL, py, CELL, CELL);
          if (d !== 0) ctx.fillRect(px, py + d * CELL, CELL, CELL);
        }
        if (level === 3) {
          ctx.fillStyle = palette.ink;
          ctx.fillRect(px - 2 * CELL, py - 2 * CELL, CELL, CELL);
          ctx.fillRect(px + 2 * CELL, py - 2 * CELL, CELL, CELL);
          ctx.fillRect(px - 2 * CELL, py + 2 * CELL, CELL, CELL);
          ctx.fillRect(px + 2 * CELL, py + 2 * CELL, CELL, CELL);
        }
      }

      if (!reducedMotion) {
        if (!shootActive && now >= nextShootAt) {
          shootActive = true;
          shootStart = now;
          shootDir = Math.random() < 0.5 ? 1 : -1;
          shootX = shootDir > 0 ? Math.floor((width * 0.15) / CELL) : Math.floor((width * 0.85) / CELL);
          shootY = Math.floor((height * (0.08 + Math.random() * 0.22)) / CELL);
          shootSlope = 0.16 + Math.random() * 0.22;
        }
        if (shootActive) {
          const age = (now - shootStart) / 720;
          if (age >= 1) {
            shootActive = false;
            nextShootAt = now + 5200 + Math.random() * 4800;
          } else {
            const headX = Math.floor(shootX + shootDir * age * 78);
            const headY = Math.floor(shootY + age * 78 * shootSlope);
            ctx.fillStyle = starLit;
            ctx.fillRect(headX * CELL, headY * CELL, CELL, CELL);
            ctx.fillRect((headX - 1) * CELL, headY * CELL, CELL, CELL);
            ctx.fillRect((headX + 1) * CELL, headY * CELL, CELL, CELL);
            ctx.fillRect(headX * CELL, (headY - 1) * CELL, CELL, CELL);
            ctx.fillRect(headX * CELL, (headY + 1) * CELL, CELL, CELL);

            ctx.fillStyle = palette.ink;
            for (let t = 2; t < 24; t++) {
              const tx = headX - shootDir * t;
              const ty = Math.floor(headY - t * shootSlope + 0.5);
              const fade = t / 24;
              if (bayer8Threshold(tx, ty) > fade) {
                ctx.fillRect(tx * CELL, ty * CELL, CELL, CELL);
              }
            }
          }
        }
      }
    }

    function drawDitheredMoon(cx: number, cy: number, radius: number, lx: number, ly: number) {
      if (!ctx) return;
      const lz = Math.sqrt(Math.max(0.18, 1 - Math.min(0.8, lx * lx + ly * ly)));
      const lLen = Math.hypot(lx, ly, lz);
      const ux = lx / lLen;
      const uy = ly / lLen;
      const uz = lz / lLen;

      ctx.fillStyle = palette.paper;
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
      ctx.fill();

      const dot = 2.5;
      const minC = Math.floor(-radius / dot);
      const maxC = Math.ceil(radius / dot);
      const inkRects: number[] = [];
      const yellowRects: number[] = [];

      for (let gy = minC; gy <= maxC; gy++) {
        const dy = (gy + 0.5) * dot;
        const ny = -dy / radius;
        const ny2 = ny * ny;
        if (ny2 >= 1) continue;

        for (let gx = minC; gx <= maxC; gx++) {
          const dx = (gx + 0.5) * dot;
          const nx = dx / radius;
          const r2 = nx * nx + ny2;
          if (r2 >= 0.992) continue;

          const nz = Math.sqrt(Math.max(0, 1 - r2));
          const rCol = Math.min(RELIEF_N - 1, Math.max(0, Math.floor(((nx + 1) * 0.5) * RELIEF_N)));
          const rRow = Math.min(RELIEF_N - 1, Math.max(0, Math.floor(((1 - ny) * 0.5) * RELIEF_N)));
          const rIdx = rRow * RELIEF_N + rCol;

          const sunDot = nx * ux + ny * uy + nz * uz;
          const sx = nx - 0.85 * reliefNx[rIdx];
          const sy = ny - 0.85 * reliefNy[rIdx];
          const sLen = Math.hypot(sx, sy, nz) || 1;
          const reliefDot = (sx * ux + sy * uy + nz * uz) / sLen;
          const isHollow = reliefHollow[rIdx] === 1;
          const facing = isHollow ? reliefDot : Math.max(reliefDot, sunDot);
          const hollowShade = isHollow && sunDot > 0.14 && facing < 0.08;

          const day = Math.max(0, Math.min(1, (sunDot + 0.06) / 0.28));
          const brightness = hollowShade ? 0 : reliefAlbedo[rIdx] * Math.max(0, Math.min(1, facing)) * day;
          const threshold = bayer8Threshold(gx, gy);

          const px = cx + gx * dot;
          const py = cy + gy * dot;

          if (palette.dark) {
            if (brightness < 0.58) {
              if (brightness / 0.58 > threshold) inkRects.push(px, py);
            } else {
              if ((brightness - 0.58) / 0.42 > threshold) yellowRects.push(px, py);
              else inkRects.push(px, py);
            }
          } else {
            if (hollowShade) {
              inkRects.push(px, py);
            } else {
              const shade = 0.52 * Math.max(0, Math.min(1, 1 - brightness / 0.58)) * day;
              if (threshold < shade) {
                inkRects.push(px, py);
              } else if (threshold >= 1 - day * (1 - shade)) {
                yellowRects.push(px, py);
              }
            }
          }
        }
      }

      ctx.fillStyle = palette.yellow;
      for (let i = 0; i < yellowRects.length; i += 2) {
        ctx.fillRect(yellowRects[i], yellowRects[i + 1], dot, dot);
      }
      ctx.fillStyle = palette.ink;
      for (let i = 0; i < inkRects.length; i += 2) {
        ctx.fillRect(inkRects[i], inkRects[i + 1], dot, dot);
      }

      ctx.strokeStyle = palette.dark ? palette.yellow : palette.ink;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    let settledBubble = false;

    function render(now: number) {
      raf = 0;
      if (!ctx || !pen || !mate || !visible) return;

      light.x += (targetLight.x - light.x) * 0.08;
      light.y += (targetLight.y - light.y) * 0.08;

      const elapsed = (now - bootAt) / 1000;
      const riseT = reducedMotion ? 1 : Math.min(1, elapsed / 0.85);
      const easeOut = 1 - (1 - riseT) ** 3;
      const ringProgress = reducedMotion ? 1 : Math.min(1, Math.max(0, (elapsed - 0.12) / 0.7));

      const { radius, restCy, cellPx } = layoutMetrics();
      const cx = width * 0.5;
      const cy = restCy + (1 - easeOut) * radius * 0.5;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      drawStarfield(now, cx, cy, radius);
      drawOrbitHalf(cx, cy, radius, false, ringProgress);
      drawDitheredMoon(cx, cy, radius, light.x, light.y);
      drawOrbitHalf(cx, cy, radius, true, ringProgress);

      // Update pixel anime mascot sitting flush on the Moon's crown
      positionMascot(cx, cy, radius, cellPx);
      if (riseT >= 1 && !settledBubble) {
        settledBubble = true;
        talkRef.current?.place();
      }
      const ticks = reducedMotion ? null : Math.floor((now - bootAt) / 125);
      const waving = !reducedMotion && now < waveUntilRef.current;
      const pose = waving ? (Math.floor(now / 260) % 2 === 0 ? SIT_WAVE_A : SIT_WAVE_B) : SIT;
      const popFlash = !reducedMotion && elapsed > 0.35 && elapsed < 0.43;
      const { eyes, step } = mateAt(ticks, pointerOffsetX);
      const stateKey = ((popFlash ? 64 : 0) + pose * 4 + eyes) * ORBIT_STEPS + step;
      if (stateKey !== mateShown) {
        mateShown = stateKey;
        const lz = Math.sqrt(Math.max(0.2, 1 - Math.min(0.8, light.x * light.x + light.y * light.y)));
        paintMate(
          mateImage,
          pose,
          false,
          eyes,
          step,
          RING_CELLS,
          popFlash ? popInk : ink,
          [light.x, -light.y, lz],
        );
        pen.putImageData(mateImage, 0, 0);
        mate.style.visibility = 'visible';
      }

      // Position satellite prisms & high-contrast opaque chips clamped strictly inside stage width
      const clockSec = reducedMotion ? 0 : elapsed;
      SATELLITES.forEach((sat, i) => {
        const pt = orbitPoint(sat.phase, clockSec, radius);
        const sx = cx + pt.x;
        const sy = cy - pt.y;
        const behindMoon = pt.z < 0 && Math.hypot(sx - cx, sy - cy) < radius * 0.96;

        if (!behindMoon) {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(clockSec * 0.5 + i);
          ctx.fillStyle = palette.paper;
          ctx.strokeStyle = palette.ink;
          ctx.lineWidth = 1.4;
          ctx.fillRect(-5, -5, 10, 10);
          ctx.strokeRect(-5, -5, 10, 10);
          ctx.restore();
        }

        const chip = chipRefs.current[i];
        if (chip) {
          const halfW = (chip.offsetWidth || 84) / 2;
          const clampedX = Math.max(halfW + 6, Math.min(width - halfW - 6, sx));
          const offsetY = pt.z >= 0 ? -24 : -22;
          chip.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(sy + offsetY)}px, 0) translateX(-50%)`;
          chip.style.zIndex = pt.z >= 0 ? '25' : '15';
          chip.style.opacity = '1';
        }
      });

      ctx.restore();

      if (!reducedMotion) {
        raf = window.requestAnimationFrame(render);
      }
    }

    function schedule() {
      if (raf === 0 && visible) {
        raf = window.requestAnimationFrame(render);
      }
    }

    function onPointerMove(e: PointerEvent) {
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = 1 - ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2;
      pointerOffsetX = e.clientX - (rect.left + rect.width / 2);
      targetLight.x = Math.max(-0.92, Math.min(0.92, nx * 0.95));
      targetLight.y = Math.max(-0.85, Math.min(0.92, ny * 0.95));
      if (reducedMotion) schedule();
    }

    function onPointerLeave() {
      targetLight.x = 0.72;
      targetLight.y = 0.56;
      pointerOffsetX = 0;
      if (reducedMotion) schedule();
    }

    resize();
    talkRef.current = createTalk(stage, mate, bubble, reducedMotion);

    const ro = new ResizeObserver(() => {
      resize();
      schedule();
    });
    ro.observe(stage);

    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (visible) schedule();
      else if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    });
    io.observe(stage);

    const mo = new MutationObserver(() => {
      palette = readPalette(stage);
      ink = mateInk(getComputedStyle(stage));
      popInk = {
        ...ink,
        line: ink.lit,
        pen: ink.paper,
        lit: ink.line,
        paper: ink.pen,
      };
      mateShown = -1;
      schedule();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    schedule();

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      talkRef.current?.stop();
      talkRef.current = null;
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  const handleMascotWave = () => {
    waveUntilRef.current = performance.now() + 2600;
    talkRef.current?.advance();
    setStatus('mascot://lunar-ai · easter egg unlocked :D');
    // 五秒内点满五下进入隐藏答题模式；单点保持原行为（稍等确认不是连点后打开对话）
    const now = performance.now();
    mascotClicksRef.current = [...mascotClicksRef.current.filter((t) => now - t < 5000), now];
    if (mascotClickTimerRef.current !== null) {
      window.clearTimeout(mascotClickTimerRef.current);
      mascotClickTimerRef.current = null;
    }
    if (mascotClicksRef.current.length >= 5) {
      mascotClicksRef.current = [];
      openLunarAI({ source: 'mascot-quiz' });
      return;
    }
    mascotClickTimerRef.current = window.setTimeout(() => {
      mascotClicksRef.current = [];
      mascotClickTimerRef.current = null;
      openLunarAI({ source: 'mascot' });
    }, 1200);
  };

  return (
    <div
      ref={stageRef}
      className="relative min-h-[410px] w-full overflow-clip select-none sm:min-h-[460px] lg:min-h-[540px]"
    >
      <canvas
        aria-hidden
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 block size-full"
      />

      {/* Official Fumadocs Pixel Anime Mascot seated flush on the Moon's crown */}
      <canvas
        ref={mateRef}
        width={MATE_W}
        height={MATE_H}
        role="button"
        tabIndex={0}
        aria-label="FumaPulse 月球像素小人（点击解锁隐藏 AI 彩蛋）"
        title="点我解锁月球 AI 彩蛋 :D"
        onMouseEnter={() => setStatus('mascot://lunar-ai · 点我解锁月球 AI 彩蛋 :D')}
        onClick={handleMascotWave}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleMascotWave();
          }
        }}
        className="invisible absolute z-20 cursor-pointer [image-rendering:pixelated] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-orange"
      />

      {/* Greeting Speech Bubble with Bayer-4x4 Dithered Shadow & Dynamic Pointer Tail */}
      <div
        ref={bubbleRef}
        data-bubble=""
        data-state="off"
        role="button"
        tabIndex={-1}
        onClick={handleMascotWave}
        title="点击召唤月球 AI 助手"
        className="pointer-events-auto absolute top-0 left-0 z-30 isolate w-max max-w-[calc(100%-12px)] cursor-pointer pr-0.75 pb-3.25 font-mono text-[11px] leading-4.5 font-normal select-none sm:text-xs sm:leading-5 data-[state=off]:invisible"
      >
        <span
          aria-hidden
          style={BUBBLE_SHADOW}
          className="absolute top-0 right-0.75 bottom-1 left-0 translate-x-0.75 translate-y-1 bg-lp-ink-2"
        />
        <span className="relative grid justify-items-start bg-lp-ink px-2.5 py-2 whitespace-pre text-lp-paper contain-layout contain-paint *:col-start-1 *:row-start-1 sm:px-3">
          <span data-sizer="" className="invisible" />
          <span data-said="" />
        </span>
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-1 h-2.5 bg-lp-ink [clip-path:polygon(var(--tail-a,20px)_0,var(--tail-b,32px)_0,var(--tail-tip,24px)_100%)]"
        />
      </div>

      {/* Orbiting High-Contrast Opaque Channel Satellites */}
      {SATELLITES.map((sat, i) => (
        <Link
          key={sat.label}
          ref={(el) => {
            chipRefs.current[i] = el;
          }}
          href={`/news?category=${encodeURIComponent(sat.category)}`}
          onMouseEnter={() => setStatus(`channel://${sat.category} · click to filter feed`)}
          className="absolute top-0 left-0 will-change-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-orange"
          style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}
        >
          <Chip
            layer={sat.layer}
            className="border-lp-ink bg-lp-paper text-lp-ink shadow-[0_0_0_2px_var(--lp-paper)] hover:bg-lp-yellow hover:text-lp-on-yellow dark:border-lp-ink"
          >
            {sat.label}
          </Chip>
        </Link>
      ))}
    </div>
  );
}
