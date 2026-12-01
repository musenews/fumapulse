/** 4x4 ordered Bayer dither matrix (0..15) ported from fumadocs.dev */
export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

/** 8x8 ordered Bayer dither matrix (0..63) for high-resolution moon shading */
export const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
] as const;

export function bayer8Threshold(x: number, y: number): number {
  const ix = ((x % 8) + 8) % 8;
  const iy = ((y % 8) + 8) % 8;
  return (BAYER8[iy * 8 + ix] + 0.5) / 64;
}

export function ditherPath(level: number): string {
  let d = '';
  for (let i = 0; i < 16; i++) {
    if (BAYER4[i] < level) d += `M${i % 4} ${Math.floor(i / 4)}h1v1h-1z`;
  }
  return d;
}

/** 17 SVG mask-image levels keeping `level` of 16 pixels per 4x4 tile */
export const DITHER_MASKS: readonly string[] = Array.from(
  { length: 17 },
  (_, level) =>
    `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4' shape-rendering='crispEdges'%3E%3Cpath d='${ditherPath(level)}'/%3E%3C/svg%3E")`,
);

/** WAAPI keyframes that Bayer-dither an element in (`cell` CSS px per dither pixel) */
export function ditherKeyframes(cell: number): Keyframe[] {
  const size = `${cell * 4}px ${cell * 4}px`;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 16; i++) frames.push({ maskImage: DITHER_MASKS[i], maskSize: size });
  return frames;
}

/** Speech bubble Bayer dissolve-out keyframes (2px cells) */
export const DISSOLVE: Keyframe[] = ditherKeyframes(2).reverse();

/** GLSL `bayer8(p)`: 8x8 ordered dither threshold in (0, 1) ported from fumadocs.dev */
export const bayer8 = `
const int BAYER8[64] = int[64](
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21
);

float bayer8(vec2 p) {
  ivec2 i = ivec2(mod(p, 8.0));
  return (float(BAYER8[i.y * 8 + i.x]) + 0.5) / 64.0;
}
`;
