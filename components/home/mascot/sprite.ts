/**
 * Direct port of fumadocs.dev components/mascot/sprite.ts:
 * Hand-drawn 30x57 pixel anime mascot sitting on top of the Hero moon's crown
 * with blinking/glancing eyes, sitting pose (`SIT`), waving/raised arm pose (`SIT_WAVE`),
 * and halo-ring canvas padding (`MATE_W = 48, MATE_H = 64`).
 */

const SPRITE = [
  '................##............',
  '...............#..#...........',
  '...............#.#............',
  '...........########...........',
  '.........##wwwwwwww##.........',
  '.......##wwwwwwwwwwww##.......',
  '......#wwwwwwwwwwwwwwww#......',
  '.....#wwwwwwwwwwwwwwwwww#.....',
  '....#wwwwwwwwwwwwwwwwwwww#....',
  '...#wwwwwwwwwwwwwwwwwwwwww#...',
  '...#wwwwwwwwwwwwwwwwwwwwww#...',
  '...#wwwwwwwwwwwwwwwwwwwwwww#..',
  '..#wwwwww#wwwwwwwwwwwwwwwww#..',
  '..#wwwwww#wwwwwwwwwwwwwwwww#..',
  '..#wwwwww#wwwwwwwwwwwwwwwww#..',
  '..#wwwwww#wwwwwwwwwwwwwwwww#..',
  '..#wwwwwww#wwwwwwwwwwwwwwww#..',
  '..#wwwwwww#wwwwwwwwwwwwwwww#..',
  '..#wwwwwww#wwwwwwwwwwwwwwww#..',
  '..#wwwwwwww###w##wwwwwwwwww#..',
  '..##wwww#ww#ww#ww##ww#wwww##..',
  '.#w#www#w####wwww####w#www#w#.',
  '.#w#www#ww#w#wwww#w#ww#www#w#.',
  '.#w#www#ww###wwww###ww#www#w#.',
  '.#w#www#wwwwwwwwwwwwww#www#w#.',
  '.#w#www#wwwwww##wwwwww#www#w#.',
  '##w#www##wwwwwwwwwwww##www#w##',
  '.#ww#w#::##wwwwwwww##::#w#ww#.',
  '..#####:::##########:::#####..',
  '.....###w###wwwwww###w###.....',
  '.....#wwwww###yy###wwwww#.....',
  '.....#wwwww########wwwww#.....',
  '......#wwww#wwwwww#www####....',
  '......#wwww#wwwwww#www#ww##...',
  '...#######yywwwwwwyy#w#yy##...',
  '....#www##yywwwwwwyy#######...',
  '....#wwww#w#wwwwww#w#wwww#....',
  '....#wwwww##wwwwww##wwwww#....',
  '....#wwwww##wwwwww##wwwww#....',
  '...#######w#wwwwww#w#######...',
  '...#######w########w#######...',
  '....#wwww############wwww#....',
  '....#wwww############wwww#....',
  '....######################....',
  '....######################....',
  '.....###w##w######w##w###.....',
  '........#ww#......#ww#........',
  '........####......####........',
  '........####......####........',
  '........####......####........',
  '........####......####........',
  '........####......####........',
  '.......######....######.......',
  '......#y####......####y#......',
  '......#wwww##....##wwww#......',
  '.....#wwwwww#....#wwwwww#.....',
  '.....########....########.....',
];

const LAP = [
  '...########################...',
  '..##########################..',
  '..#w##w################w##w#..',
  '.....#wwwww#......#wwwww#.....',
  '.....#wwwww#......#wwwww#.....',
  '......#####........#####......',
  '.......####........####.......',
  '.......####........####.......',
  '.......####........####.......',
  '.......####........####.......',
  '......######......######......',
  '......#y####......####y#......',
  '......#wwww#......#wwww#......',
  '.......####........####.......',
];

const SITTING = [...SPRITE.slice(0, SPRITE.length - LAP.length), ...LAP];

type Run = readonly [row: number, x: number, cells: string];

const LIFTED_LEFT: readonly Run[] = [
  [30, 19, '##'],
  [31, 20, '#'],
  [32, 20, '# w ..'],
  [33, 20, '# w#...'],
  [34, 22, 'w#...'],
  [35, 21, 'ww ...'],
  [36, 23, '#..'],
  [37, 19, 'w#  #..'],
  [38, 19, 'w#  #..'],
  [39, 21, 'ww ...'],
  [40, 21, 'ww ...'],
  [41, 21, '#....'],
  [42, 21, '#....'],
];

/** Cheerful raised greeting wave arm (left arm raised up, two slight angle frames) */
const WAVE_UP: readonly Run[] = [
  [18, 28, '###'],
  [19, 27, '#ww#'],
  [20, 27, '#ww#'],
  [21, 26, '#www#'],
  [22, 26, '#www#'],
  [23, 25, '#www#'],
  [24, 25, '#www#'],
  [25, 24, '#www#'],
  [26, 23, '#wwww#'],
  [27, 22, 'ww#w#www#'],
  [28, 21, 'wwwww#ww#'],
  [29, 21, 'wwwwww###'],
  [30, 21, 'wwwww#'],
  [31, 21, 'www###'],
];

const WAVE_OUT: readonly Run[] = [
  [20, 29, '###'],
  [21, 28, '#ww#'],
  [22, 28, '#ww#'],
  [23, 27, '#www#'],
  [24, 26, '#www#'],
  [25, 25, '#wwww#'],
  [26, 24, '#wwww#'],
  [27, 22, 'ww#w#www#'],
  [28, 21, 'wwwww#ww#'],
  [29, 21, 'wwwwww###'],
  [30, 21, 'wwwww#'],
  [31, 21, 'www###'],
];

export const SPRITE_W = 30;
export const SPRITE_H = 57;
export const SEAT_CELL = [15, 45] as const;
export const CROWN_CELL = [14.5, 6] as const;
export const MATE_PAD = [9, 6] as const;
export const MATE_W = SPRITE_W + 2 * MATE_PAD[0];
export const MATE_H = SPRITE_H + MATE_PAD[1] + 1;
/** Rows hanging below her seat on the moon's crown */
export const LEGS = MATE_H - MATE_PAD[1] - SEAT_CELL[1] - 1;

/** Eyes (rows 21..23): 1 = blink/shut, 2 = glance left, 3 = glance right */
const EYES = [
  ['wwww', '####', 'wwww'],
  ['####', '#w#w', '###w'],
  ['####', 'w#w#', 'w###'],
];

export const SIT = 0;
export const SIT_WAVE_A = 1;
export const SIT_WAVE_B = 2;

export function leanOf(pose: number): number {
  return pose === SIT ? 0 : 1;
}

function eachCell(runs: readonly Run[], visit: (x: number, y: number, cell: string) => void) {
  for (const [y, x0, cells] of runs) {
    for (let k = 0; k < cells.length; k++) {
      if (cells[k] === ' ') continue;
      visit(x0 + k + MATE_PAD[0], y + MATE_PAD[1], cells[k]);
    }
  }
}

const grids: string[][] = [];

function gridOf(pose: number): string[] {
  const cached = grids[pose];
  if (cached) return cached;
  const rows: string[][] = [];
  const lean = leanOf(pose);
  for (let y = 0; y < MATE_H; y++) {
    const row: string[] = [];
    for (let x = 0; x < MATE_W; x++) {
      const sy = y - MATE_PAD[1];
      const sx = x - MATE_PAD[0] - (sy <= 28 ? lean : 0);
      row.push(sx >= 0 && sy >= 0 && sx < SPRITE_W && sy < SPRITE_H ? SITTING[sy][sx] : '.');
    }
    rows.push(row);
  }
  if (pose === SIT_WAVE_A || pose === SIT_WAVE_B) {
    const put = (x: number, y: number, cell: string) => {
      if (y >= 0 && y < MATE_H && x >= 0 && x < MATE_W) rows[y][x] = cell;
    };
    eachCell(LIFTED_LEFT, put);
    eachCell(pose === SIT_WAVE_A ? WAVE_UP : WAVE_OUT, put);
  }
  grids[pose] = rows.map((row) => row.join(''));
  return grids[pose];
}

export function cellOf(pose: number, frame: number, x: number, y: number): string {
  if (frame > 0 && y >= 21 && y <= 23) {
    const ex = x - leanOf(pose);
    if (ex >= 9 && ex <= 12) return EYES[frame - 1][y - 21][ex - 9];
    if (ex >= 17 && ex <= 20) return EYES[frame - 1][y - 21][ex - 17];
  }
  const gx = x + MATE_PAD[0];
  const gy = y + MATE_PAD[1];
  if (gx < 0 || gy < 0 || gx >= MATE_W || gy >= MATE_H) return '.';
  return gridOf(pose)[gy][gx];
}
