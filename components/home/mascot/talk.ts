import { DISSOLVE } from '../dither';
import { clamp, TICK } from '../crt/motion';
import { CROWN_CELL, MATE_PAD } from './sprite';

/**
 * Port of fumadocs.dev sections/hero/talk.ts:
 * Greeting speech bubble over the mascot's crown with Bayer dither shadow,
 * dynamic triangular tail pointing to her head, pop-in scale, typewriter reveal,
 * hold, and Bayer dither dissolve.
 */

export const GREETINGS: readonly (readonly [string, string])[] = [
  ['嗨！欢迎来到 FumaPulse :D', '点我一下，解锁月球隐藏 AI 彩蛋！'],
  ['按 ⌘K 毫秒检索全部深度实测', '按 D 切换光影 · 按 ⌘I 召唤我 :D'],
  ['每小时全自动硬核采编', '点我可以自由聊天，传图传文件都行 :D'],
  ['点我粘题答题 :D', '题库速查，只回答案'],
];

const TYPE_MS = 38;
const HOLD_MS = 3200;
const FADE_MS = 3 * TICK;
const GAP_MS = 2 * TICK;

const POP: Keyframe[] = [
  { transform: 'scale(0.04)' },
  { transform: 'scale(0.3, 0.2)' },
  { transform: 'scale(0.86)' },
  { transform: 'none' },
  { transform: 'none' },
];

const SPOTS: readonly (readonly [number, number])[] = [
  [3, 1],
  [-3, 0],
  [3, 1],
];

const TAIL = { root: 12, drop: 9, inset: 18 };
const SHADOW = 3;

function setText(el: Element, text: string) {
  const node = el.firstChild;
  if (node instanceof Text && node === el.lastChild) {
    if (node.data !== text) node.data = text;
  } else {
    el.textContent = text;
  }
}

export interface TalkController {
  stop: () => void;
  place: () => void;
  advance: () => void;
}

export function createTalk(
  stage: HTMLElement,
  mate: HTMLCanvasElement,
  bubble: HTMLElement,
  reduced: boolean,
): TalkController {
  const sizer = bubble.querySelector('[data-sizer]');
  const said = bubble.querySelector('[data-said]');
  const box = sizer?.parentElement;
  if (!sizer || !said || !box) {
    return { stop: () => {}, place: () => {}, advance: () => {} };
  }

  let lineIndex = 0;
  let stepCount = 0;
  let held = false;
  let timer = 0;
  let due = 0;
  let nextFn: (() => void) | null = null;
  let beginTimer = 0;

  const place = () => {
    const area = stage.getBoundingClientRect();
    const her = mate.getBoundingClientRect();
    if (area.width <= 0 || her.width <= 0) return;

    box.style.width = '';
    const style = getComputedStyle(box);
    const width = Math.min(Math.ceil(Number.parseFloat(style.width)), area.width - 12);
    const height = Math.ceil(Number.parseFloat(style.height));

    const cell = her.width / mate.width;
    const [dx, dy] = SPOTS[lineIndex % SPOTS.length];
    const dotX = her.left - area.left + (MATE_PAD[0] + CROWN_CELL[0] + dx) * cell;
    const dotY = her.top - area.top + dy * cell;
    const right = dx >= 0;

    const minLeft = 6;
    const maxLeft = Math.max(minLeft, area.width - width - SHADOW - 6);
    const left = clamp(right ? dotX - TAIL.inset : dotX - width + TAIL.inset, minLeft, maxLeft);

    const tip = clamp(dotX - left, TAIL.root, Math.max(TAIL.root, width - TAIL.root));
    const root = right ? tip : tip - TAIL.root;

    // Never allow bubble top to clip past the stage top edge
    const top = Math.max(8, dotY - TAIL.drop - height);

    box.style.width = `${width}px`;
    bubble.style.left = `${Math.round(left)}px`;
    bubble.style.top = `${Math.round(top)}px`;
    bubble.style.setProperty('--tail-a', `${Math.round(root)}px`);
    bubble.style.setProperty('--tail-b', `${Math.round(root + TAIL.root)}px`);
    bubble.style.setProperty('--tail-tip', `${Math.round(tip)}px`);
    bubble.style.transformOrigin = `${Math.round(tip)}px ${Math.round(height + TAIL.drop)}px`;
  };

  const arm = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const run = nextFn;
      nextFn = null;
      run?.();
    }, Math.max(0, due - performance.now()));
  };

  const schedule = (ms: number, run: () => void) => {
    nextFn = run;
    due += ms;
    if (!held) arm();
  };

  const playAnim = (frames: Keyframe[], options: KeyframeAnimationOptions) => {
    if (typeof bubble.animate !== 'function') return;
    bubble.animate(frames, options);
  };

  const say = (n: number, loop = false) => {
    stepCount = n;
    lineIndex = n % GREETINGS.length;
    const text = GREETINGS[lineIndex].join('\n');
    setText(sizer, text);
    setText(said, reduced ? text : '');
    place();
    bubble.dataset.state = 'on';

    if (reduced) return;

    due = performance.now();
    playAnim(POP, { duration: TICK });

    let typed = 0;
    const typeNext = () => {
      setText(said, text.slice(0, ++typed));
      if (typed < text.length) {
        schedule(TYPE_MS, typeNext);
      } else if (loop || n < GREETINGS.length) {
        schedule(HOLD_MS, () => fade(n, loop));
      } else {
        // Landed back on greeting #0; rest until user clicks her
        io.disconnect();
      }
    };
    schedule(TICK, typeNext);
  };

  const fade = (n: number, loop: boolean) => {
    playAnim(DISSOLVE, {
      duration: FADE_MS,
      easing: `steps(${DISSOLVE.length - 1}, end)`,
      fill: 'forwards',
    });
    schedule(FADE_MS, () => {
      for (const anim of bubble.getAnimations()) anim.cancel();
      bubble.dataset.state = 'off';
      schedule(GAP_MS, () => say(n + 1, loop));
    });
  };

  const io = new IntersectionObserver(
    (entries) => {
      const ratio = entries[entries.length - 1]?.intersectionRatio ?? 0;
      if (ratio < 0.2 && !held) {
        held = true;
        window.clearTimeout(timer);
        if (nextFn) due = Math.max(0, due - performance.now());
        for (const anim of bubble.getAnimations()) {
          if (anim.playState === 'running') anim.pause();
        }
      } else if (ratio >= 0.4 && held) {
        held = false;
        for (const anim of bubble.getAnimations()) {
          if (anim.playState === 'paused') anim.play();
        }
        if (nextFn) {
          due += performance.now();
          arm();
        }
      }
    },
    { threshold: [0, 0.2, 0.4] },
  );

  if (reduced) {
    setText(sizer, GREETINGS[0].join('\n'));
    setText(said, GREETINGS[0].join('\n'));
    beginTimer = window.setTimeout(() => {
      place();
      bubble.dataset.state = 'on';
    }, 60);
  } else {
    beginTimer = window.setTimeout(() => say(0, false), 920);
    io.observe(stage);
  }

  const ro = new ResizeObserver(() => {
    if (bubble.dataset.state === 'on') place();
  });
  ro.observe(stage);
  ro.observe(sizer);

  const advance = () => {
    window.clearTimeout(beginTimer);
    window.clearTimeout(timer);
    nextFn = null;
    for (const anim of bubble.getAnimations()) anim.cancel();
    say(stepCount + 1, false);
  };

  return {
    place,
    advance,
    stop() {
      window.clearTimeout(beginTimer);
      window.clearTimeout(timer);
      nextFn = null;
      io.disconnect();
      ro.disconnect();
      for (const anim of bubble.getAnimations()) anim.cancel();
      bubble.dataset.state = 'off';
    },
  };
}
