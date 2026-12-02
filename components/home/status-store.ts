'use client';

import { useSyncExternalStore } from 'react';

export interface FigureEntry {
  el: HTMLElement;
  id: string;
  label: string;
}

let status = 'system ready · hourly jules sync active';
let figures: readonly FigureEntry[] = [];
let active: HTMLElement | null = null;
const crossing = new Set<HTMLElement>();
let middle: IntersectionObserver | undefined;
const listeners = new Set<() => void>();
const EMPTY_FIGURES: readonly FigureEntry[] = [];

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit() {
  for (const listener of listeners) listener();
}

function update() {
  const [figure = null] = crossing;
  if (figure !== active) {
    active = figure;
    status = figure?.dataset.status ?? 'system ready · hourly jules sync active';
  }
  emit();
}

function onMiddle(records: IntersectionObserverEntry[]) {
  for (const record of records) {
    const figure = record.target as HTMLElement;
    if (record.isIntersecting) crossing.add(figure);
    else crossing.delete(figure);
  }
  update();
}

/** Figure ref callback: registers section into bottom StatusBar & tracks viewport midline */
export function registerFigure(el: HTMLElement | null): (() => void) | void {
  if (!el || typeof window === 'undefined') return;
  middle ??= new IntersectionObserver(onMiddle, { rootMargin: '-45% 0px -45% 0px' });
  const entry: FigureEntry = {
    el,
    id: el.id,
    label: el.getAttribute('aria-label') ?? el.id,
  };
  figures = [...figures.filter((item) => item.el !== el), entry].sort((a, b) =>
    a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
  middle.observe(el);
  emit();
  return () => {
    middle?.unobserve(el);
    crossing.delete(el);
    figures = figures.filter((item) => item.el !== el);
    update();
  };
}

export function setStatus(next: string) {
  if (next === status) return;
  status = next;
  emit();
}

/** Update a figure's own status line, displaying it immediately if active */
export function report(from: Element, text: string) {
  const figure = from.closest<HTMLElement>('[data-figure]');
  if (!figure || figure.dataset.status === text) return;
  figure.dataset.status = text;
  if (figure === active) setStatus(text);
}

/** Subscribe to active figure changes; invokes immediately with current active figure */
export function onActive(listener: (figure: HTMLElement | null) => void): () => void {
  let last = active;
  listener(last);
  return subscribe(() => {
    if (active === last) return;
    last = active;
    listener(active);
  });
}

export function onStatus(listener: (text: string) => void): () => void {
  let last = status;
  listener(last);
  return subscribe(() => {
    if (status === last) return;
    last = status;
    listener(status);
  });
}

export function useFigures(): readonly FigureEntry[] {
  return useSyncExternalStore(
    subscribe,
    () => figures,
    () => EMPTY_FIGURES,
  );
}

export function useActive(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => active?.id ?? null,
    () => null,
  );
}
