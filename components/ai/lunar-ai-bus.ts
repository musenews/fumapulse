'use client';

export interface LunarAIOpenPayload {
  prompt?: string;
  source?: 'mascot' | 'mascot-quiz' | 'article' | 'shortcut';
}

const EVENT_NAME = 'fumapulse:open-lunar-ai';

export function openLunarAI(payload: LunarAIOpenPayload = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<LunarAIOpenPayload>(EVENT_NAME, { detail: payload }));
}

export function onOpenLunarAI(handler: (payload: LunarAIOpenPayload) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => {
    const custom = event as CustomEvent<LunarAIOpenPayload>;
    handler(custom.detail ?? {});
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
