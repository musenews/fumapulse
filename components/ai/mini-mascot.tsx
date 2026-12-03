'use client';

import { useEffect, useRef } from 'react';
import { MATE_H, MATE_W, SIT, SIT_WAVE_A, SIT_WAVE_B } from '@/components/home/mascot/sprite';
import { mateAt, mateInk, ORBIT_STEPS, paintMate } from '@/components/home/mascot/paint';

interface MiniMascotProps {
  busy?: boolean;
  size?: number;
}

/**
 * Crisp pixelated live canvas rendering of the Moon Mascot inside the Lunar AI header.
 * Waves enthusiastically whenever the AI is thinking or streaming a reply.
 */
export function MiniMascot({ busy = false, size = 44 }: MiniMascotProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const busyRef = useRef(busy);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pen = canvas.getContext('2d');
    if (!pen) return;

    const image = new ImageData(MATE_W, MATE_H);
    const boot = performance.now();
    let ink = mateInk(getComputedStyle(document.documentElement));
    let lastKey = -1;
    let raf = 0;

    const mo = new MutationObserver(() => {
      ink = mateInk(getComputedStyle(document.documentElement));
      lastKey = -1;
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    const tick = (now: number) => {
      const speed = busyRef.current ? 90 : 140;
      const ticks = Math.floor((now - boot) / speed);
      const pose = busyRef.current
        ? Math.floor(now / 220) % 2 === 0
          ? SIT_WAVE_A
          : SIT_WAVE_B
        : SIT;
      const { eyes, step } = mateAt(ticks, 0);
      const key = (pose * 4 + eyes) * ORBIT_STEPS + step;
      if (key !== lastKey) {
        lastKey = key;
        paintMate(image, pose, busyRef.current, eyes, step, 21, ink, [0.65, -0.5, 0.6]);
        pen.putImageData(image, 0, 0);
      }
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      mo.disconnect();
    };
  }, []);

  const aspect = MATE_W / MATE_H;
  const width = Math.round(size * aspect);

  return (
    <canvas
      ref={canvasRef}
      width={MATE_W}
      height={MATE_H}
      aria-hidden
      style={{ width: `${width}px`, height: `${size}px` }}
      className="shrink-0 [image-rendering:pixelated]"
    />
  );
}
