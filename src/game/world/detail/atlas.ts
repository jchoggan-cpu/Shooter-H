import type { UvRect } from './geoKit';

/**
 * The picture sheet every detail prop shares (screens, marquees, posters, menus, stair treads...): where each tile
 * lies. Pure layout, so props can be built and tested without a canvas; atlasPaint.ts draws the pictures.
 */
export const ATLAS_SIZE = 2048;
/** One frame of an animated arcade screen; four stand side by side. */
export const FRAME_W = 160;
export const FRAME_H = 120;
/** Kept clear between tiles so mip levels don't bleed. */
const PAD = 8;
/** The plain white corner (bottom left) for parts without a picture (WHITE_UV). */
export const WHITE_PX = 32;

export const GAMES = ['comet', 'bricks', 'snail', 'worm', 'race', 'jelly', 'lander', 'fish'] as const;
export type GameId = (typeof GAMES)[number];
/** The invented games' names, as lettered on their marquees. */
export const GAME_NAMES: Record<GameId, string> = {
  comet: 'MIND THAT COMET',
  bricks: 'BUNS & BRICKS',
  snail: 'SNAIL SATURDAY',
  worm: 'OODLE NOODLE',
  race: 'WONKY TROLLEY',
  jelly: 'WIBBLE UP',
  lander: 'PLOP ON THE MOON',
  fish: 'OI! FISH!',
};

const SIZES: Record<string, [number, number]> = {
  ...Object.fromEntries(GAMES.map((g) => [`game-${g}`, [FRAME_W * 4, FRAME_H]])),
  ...Object.fromEntries(GAMES.map((g) => [`marquee-${g}`, [256, 64]])),
  ...Object.fromEntries(['whack', 'claw', 'hoops', 'dance', 'puck', 'pinball'].map((g) => [`marquee-${g}`, [256, 64]])),
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`film${i}`, [192, 288]])),
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`ad${i}`, [192, 288]])),
  ...Object.fromEntries(['noodles', 'pizza', 'tacos', 'icecream', 'pretzels', 'bakery', 'cinema'].map((i) => [`menu-${i}`, [320, 160]])),
  ...Object.fromEntries(['paw', 'cone', 'shoe', 'candy', 'book', 'pretzel', 'block', 'ball', 'record', 'shirt', 'gadget', 'cake', 'joystick', 'film', 'balls'].map((i) => [`icon-${i}`, [128, 128]])),
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`scene${i}`, [160, 200]])),
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`cover${i}`, [96, 96]])),
  ...Object.fromEntries([0, 1, 2].map((i) => [`tv${i}`, [240, 136]])),
  ...Object.fromEntries(['shoes', 'books', 'records', 'toys', 'balls', 'jars', 'gadgets', 'hats', 'bread', 'folded', 'mixed'].map((i) => [`row-${i}`, [504, 104]])),
  'row-clothes': [504, 200],
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`side${i}`, [128, 256]])),
  pit: [256, 128],
  carpet: [256, 256],
  dancefloor: [192, 192],
  puckTable: [320, 160],
  playfield: [128, 256],
  vending: [160, 256],
  tread: [256, 64],
  riser: [256, 64],
  comb: [256, 64],
  keys: [320, 64],
  register: [96, 64],
  directory: [192, 288],
  popcorn: [128, 128],
};

export type TileId = string;

/** Shelf packing: tallest first, left to right, row by row; the same on every device. */
function pack(): Record<string, [number, number, number, number]> {
  const out: Record<string, [number, number, number, number]> = {};
  const order = Object.entries(SIZES).sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0] || (a[0] < b[0] ? -1 : 1));
  const rows: { y: number; h: number; x: number }[] = [];
  let bottom = 0;
  for (const [id, [w, h]] of order) {
    let row = rows.find((r) => r.h >= h && r.x + w + PAD <= ATLAS_SIZE);
    if (!row) {
      row = { y: bottom, h, x: 0 };
      rows.push(row);
      bottom += h + PAD;
    }
    out[id] = [row.x, row.y, w, h];
    row.x += w + PAD;
  }
  return out;
}

/** Tile rectangles in pixels from the sheet's top left: [x, y, w, h]. */
export const TILES = pack();

/** A tile's uv rectangle (inset half a pixel). `strip` tiles give their first frame. */
export function tile(id: TileId): UvRect {
  const t = TILES[id];
  if (!t) throw new Error(`no picture called "${id}"`);
  const w = id.startsWith('game-') ? FRAME_W : t[2];
  return [(t[0] + 1) / ATLAS_SIZE, 1 - (t[1] + t[3] - 1) / ATLAS_SIZE, (t[0] + w - 1) / ATLAS_SIZE, 1 - (t[1] + 1) / ATLAS_SIZE];
}

/** Part of a tile, in shares of it: [u0, v0, u1, v1] with v up. */
export function part(id: TileId, u0: number, v0: number, u1: number, v1: number): UvRect {
  const [a, b, c, d] = tile(id);
  return [a + (c - a) * u0, b + (d - b) * v0, a + (c - a) * u1, b + (d - b) * v1];
}
