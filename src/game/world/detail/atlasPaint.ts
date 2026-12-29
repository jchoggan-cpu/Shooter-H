import { CanvasTexture, SRGBColorSpace } from 'three';
import { ATLAS_SIZE, FRAME_H, FRAME_W, GAME_NAMES, GAMES, TILES, WHITE_PX, type GameId } from './atlas';

/**
 * Draws the detail props' picture sheet: invented games, films, menus and shop pictures, all from simple shapes and
 * the browser's own lettering. No downloads, no real brands.
 */
type C = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 3.7) * 43758.5453;
  return s - Math.floor(s);
};
const FAT = '900 {}px "Arial Black", "Helvetica Neue", Impact, sans-serif';
const PLAIN_F = 'bold {}px "Trebuchet MS", "Segoe UI", Arial, sans-serif';

function fill(c: C, col: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
}
function dot(c: C, col: string, x: number, y: number, r: number, ry = r, rot = 0) {
  c.fillStyle = col;
  c.beginPath();
  c.ellipse(x, y, r, ry, rot, 0, TAU);
  c.fill();
}
function poly(c: C, col: string, ...p: number[]) {
  c.fillStyle = col;
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.closePath();
  c.fill();
}
function grad(c: C, w: number, h: number, ...cols: string[]) {
  const g = c.createLinearGradient(0, 0, 0, h);
  cols.forEach((k, i) => g.addColorStop(i / (cols.length - 1), k));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}
function text(c: C, s: string, x: number, y: number, size: number, col: string, max?: number, font = FAT, align: CanvasTextAlign = 'center') {
  c.font = font.replace('{}', String(size));
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillStyle = col;
  c.fillText(s, x, y, max);
}
function outlined(c: C, s: string, x: number, y: number, size: number, col: string, edge: string, max: number) {
  c.font = FAT.replace('{}', String(size));
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineWidth = size * 0.22;
  c.lineJoin = 'round';
  c.strokeStyle = edge;
  c.strokeText(s, x, y, max);
  c.fillStyle = col;
  c.fillText(s, x, y, max);
}
function star(c: C, col: string, x: number, y: number, r: number, n = 5, inner = 0.45, rot = -Math.PI / 2) {
  const p: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const k = i % 2 ? r * inner : r;
    p.push(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  poly(c, col, ...p);
}

/** One frame (0..3) of an invented game. */
const GAME: Record<GameId, (c: C, f: number, w: number, h: number) => void> = {
  comet(c, f, w, h) {
    grad(c, w, h, '#0a0830', '#1c1048');
    for (let i = 0; i < 30; i++) dot(c, '#cfe0ff', hash(i) * w, (hash(i + 50) * h + f * 9) % h, 0.9);
    for (let i = 0; i < 5; i++) {
      const y = (hash(i + 9) * h + f * 22) % h;
      const x = 14 + hash(i + 20) * (w - 28);
      poly(c, '#ff9a3c', x - 4, y - 4, x + 4, y - 4, x, y - 22);
      dot(c, '#c9b8a0', x, y, 7);
    }
    const x = w / 2 + [-10, 0, 12, 2][f];
    poly(c, '#59f0d8', x, h - 32, x - 11, h - 12, x + 11, h - 12);
    poly(c, '#ffe14a', x - 4, h - 12, x + 4, h - 12, x, h - 4 + (f % 2) * 3);
  },
  bricks(c, f, w, h) {
    grad(c, w, h, '#3a1d2c', '#6b3340');
    const col = ['#ffd27a', '#ff8fb0', '#8fe0c0', '#c79bff', '#ffb060'];
    for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) if (hash(r * 9 + i) > 0.18 * (3 - r)) fill(c, col[(r + i * 2) % 5], 14 + i * 15, h - 14 - r * 13, 13, 11);
    const y = 12 + f * 14;
    fill(c, '#fff0d0', 60, y, 28, 11);
    fill(c, '#fff0d0', 75, y + 13, 13, 11);
    c.strokeStyle = '#ffcf9a';
    c.lineWidth = 3;
    c.strokeRect(11, -4, w - 22, h);
  },
  snail(c, f, w, h) {
    grad(c, w, h, '#7ec8e8', '#bfe8c8');
    fill(c, '#4f9a48', 0, 46, w, h);
    for (let i = 0; i < 3; i++) {
      fill(c, i % 2 ? '#c9a56a' : '#d8b67c', 0, 50 + i * 23, w, 21);
      const x = 24 + i * 22 + f * (6 + i * 3);
      dot(c, '#e8e0a0', x + 6, 66 + i * 23, 13, 4);
      dot(c, ['#e8485a', '#3a7ae0', '#a050d0'][i], x, 60 + i * 23, 9);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(x, 60 + i * 23, 5, 0, 4.5);
      c.stroke();
    }
    for (let i = 0; i < 8; i++) fill(c, i % 2 ? '#111' : '#fff', w - 16, 50 + i * 9, 6, 9);
  },
  worm(c, f, w, h) {
    fill(c, '#12251a', 0, 0, w, h);
    for (let x = 0; x < w; x += 12) for (let y = 0; y < h; y += 12) if ((x + y) % 24) fill(c, '#17301f', x, y, 12, 12);
    c.strokeStyle = '#ffe08a';
    c.lineWidth = 9;
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    for (let i = 0; i < 26; i++) c.lineTo(18 + i * 4 + f * 3, 60 + Math.sin(i * 0.45 + f * 0.8) * 24);
    c.stroke();
    const e = 60 + Math.sin(25 * 0.45 + f * 0.8) * 24;
    dot(c, '#ffb347', 120 + f * 3, e, 8);
    dot(c, '#111', 123 + f * 3, e - 2, 2);
    dot(c, '#ff5a5a', 142, 26, 6);
  },
  race(c, f, w, h) {
    grad(c, w, 60, '#ff8a5a', '#ffd08a');
    dot(c, '#fff2b0', w * 0.7, 40, 13);
    fill(c, '#3d7a4a', 0, 50, w, h);
    poly(c, '#4a4a58', w / 2 - 8, 50, w / 2 + 8, 50, w + 20, h, -20, h);
    for (let i = 0; i < 5; i++) {
      const t = ((i + f / 4) / 5) ** 2;
      fill(c, '#fff', w / 2 - 1 - t * 4, 50 + t * 70, 2 + t * 8, 2 + t * 12);
      fill(c, i % 2 ? '#e84040' : '#fff', w / 2 - 10 - t * 80, 50 + t * 70, 4 + t * 12, 2 + t * 8);
      fill(c, i % 2 ? '#e84040' : '#fff', w / 2 + 6 + t * 68, 50 + t * 70, 4 + t * 12, 2 + t * 8);
    }
    const x = w / 2 - 16 + [-3, 2, 4, 0][f];
    c.strokeStyle = '#e8f0ff';
    c.lineWidth = 2.5;
    c.strokeRect(x, 80, 32, 17);
    for (let i = 1; i < 4; i++) fill(c, '#e8f0ff', x + i * 8, 80, 1.5, 17);
    dot(c, '#222', x + 5, 102, 4);
    dot(c, '#222', x + 27, 102, 4);
  },
  jelly(c, f, w, h) {
    grad(c, w, h, '#4a2a8a', '#c85a9a');
    for (let i = 0; i < 4; i++) fill(c, '#8ff0c0', 8 + i * 40, 92 - ((i * 37) % 50), 28, 7);
    const y = [70, 48, 40, 54][f];
    const s = [1.25, 0.85, 1, 0.9][f];
    c.globalAlpha = 0.85;
    dot(c, '#ff6fae', 62, y, 13 * s, 13 / s);
    c.globalAlpha = 1;
    dot(c, '#fff', 58, y - 3, 3);
    dot(c, '#fff', 67, y - 3, 3);
    dot(c, '#222', 58, y - 3, 1.4);
    dot(c, '#222', 67, y - 3, 1.4);
    star(c, '#ffe14a', 120, 30, 9 - (f % 2) * 2);
  },
  lander(c, f, w, h) {
    fill(c, '#05070f', 0, 0, w, h);
    for (let i = 0; i < 24; i++) dot(c, '#fff', hash(i + 80) * w, hash(i + 90) * 80, 0.8);
    poly(c, '#8a8f9c', 0, h, 0, 90, 24, 78, 44, 100, 90, 100, 112, 72, 140, 88, w, 70, w, h);
    fill(c, '#59f07a', 52, 98, 32, 3);
    const y = 26 + f * 13;
    fill(c, '#e8d8b0', 60, y, 16, 11);
    poly(c, '#c0c8d8', 58, y + 11, 78, y + 11, 83, y + 20, 53, y + 20);
    poly(c, '#ffae3c', 64, y + 20, 72, y + 20, 68, y + 28 + (f % 2) * 6);
  },
  fish(c, f, w, h) {
    grad(c, w, h, '#1c6a9a', '#0c2a4a');
    for (let i = 0; i < 6; i++) {
      const d = i % 2 ? 1 : -1;
      const x = (((hash(i) * w + d * f * 8) % w) + w) % w;
      const y = 18 + i * 16;
      const k = ['#ffb347', '#ff7a8a', '#8ff0c0', '#ffe14a'][i % 4];
      dot(c, k, x, y, 9, 5);
      poly(c, k, x - d * 7, y, x - d * 15, y - 5, x - d * 15, y + 5);
      dot(c, '#111', x + d * 5, y - 1, 1.3);
    }
    for (let i = 0; i < 7; i++) dot(c, 'rgba(255,255,255,.5)', 12 + i * 23, (h - f * 18 + i * 31) % h, 2);
  },
};
const MARQUEE: Record<string, [string, string, string]> = {
  comet: ['#1a0f55', '#59f0d8', '#ff9a3c'],
  bricks: ['#6a2136', '#ffd27a', '#ff8fb0'],
  snail: ['#1d6a3a', '#fff0a0', '#e8485a'],
  worm: ['#14482a', '#ffe08a', '#ff5a5a'],
  race: ['#a8321e', '#fff2d0', '#ffcf3a'],
  jelly: ['#5a2a9a', '#ffc0e0', '#8ff0c0'],
  lander: ['#101a38', '#c8d8f0', '#ffae3c'],
  fish: ['#0f4a78', '#ffe14a', '#8ff0f0'],
  whack: ['#2a6a2a', '#ffe14a', '#ff7ab0'],
  claw: ['#7a1f6a', '#ffe14a', '#59f0d8'],
  hoops: ['#8a3210', '#ffffff', '#ffb347'],
  dance: ['#2a1070', '#ff6fd0', '#59e0ff'],
  puck: ['#123a7a', '#ffffff', '#ff5a5a'],
  pinball: ['#3a1050', '#ffcf3a', '#ff5a8a'],
};
const TITLE: Record<string, string> = { ...GAME_NAMES, whack: 'BOP THAT DAISY', claw: 'PINCHY PETE', hoops: 'NEARLY IN!', dance: 'WIGGLY KNEES', puck: 'SLIDY DISC', pinball: 'MARBLE MAYHAP' };

function marquee(c: C, id: string, w: number, h: number) {
  const [bg, fg, hi] = MARQUEE[id];
  fill(c, bg, 0, 0, w, h);
  c.save();
  c.globalAlpha = 0.35;
  for (let i = 0; i < 14; i++) poly(c, hi, w / 2, h / 2, w / 2 + Math.cos((i / 14) * TAU) * w, h / 2 + Math.sin((i / 14) * TAU) * w, w / 2 + Math.cos(((i + 0.45) / 14) * TAU) * w, h / 2 + Math.sin(((i + 0.45) / 14) * TAU) * w);
  c.restore();
  outlined(c, TITLE[id], w / 2, h / 2 + 2, 40, fg, '#160c1c', w - 28);
  star(c, hi, 18, 18, 9);
  star(c, hi, w - 18, h - 18, 9);
}

/** Small emblems for hanging signs, on a transparent-looking dark round. */
const ICON: Record<string, (c: C) => void> = {
  paw(c) {
    dot(c, '#fff', 64, 78, 24, 20);
    for (const [x, y] of [[36, 54], [54, 38], [75, 38], [93, 54]]) dot(c, '#fff', x, y, 10, 13);
  },
  cone(c) {
    poly(c, '#e0a860', 40, 62, 88, 62, 64, 112);
    dot(c, '#ff9fc8', 64, 46, 25);
    dot(c, '#e8485a', 64, 20, 7);
  },
  shoe(c) {
    poly(c, '#ff7a4a', 22, 46, 52, 46, 66, 64, 104, 74, 106, 90, 22, 90);
    fill(c, '#fff', 20, 88, 88, 9);
    c.strokeStyle = '#fff';
    c.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(56 + i * 9, 58 + i * 6);
      c.lineTo(48 + i * 9, 68 + i * 6);
      c.stroke();
    }
  },
  candy(c) {
    poly(c, '#ffd84a', 40, 64, 12, 44, 12, 84);
    poly(c, '#ffd84a', 88, 64, 116, 44, 116, 84);
    dot(c, '#ff5f9a', 64, 64, 30);
    c.strokeStyle = '#fff';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(64, 64, 16, 0.3, 4.6);
    c.stroke();
  },
  book(c) {
    poly(c, '#f4e6c8', 64, 40, 20, 30, 20, 88, 64, 100, 108, 88, 108, 30);
    c.strokeStyle = '#5a4030';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(64, 40);
    c.lineTo(64, 100);
    for (let i = 0; i < 3; i++) {
      c.moveTo(30, 46 + i * 13);
      c.lineTo(54, 52 + i * 13);
      c.moveTo(98, 46 + i * 13);
      c.lineTo(74, 52 + i * 13);
    }
    c.stroke();
  },
  pretzel(c) {
    c.strokeStyle = '#c87a34';
    c.lineWidth = 13;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(40, 98);
    c.bezierCurveTo(130, 60, 104, 14, 64, 48);
    c.bezierCurveTo(24, 14, -2, 60, 88, 98);
    c.stroke();
    for (let i = 0; i < 9; i++) dot(c, '#fff', 30 + hash(i) * 68, 34 + hash(i + 4) * 34, 2.4);
  },
  block(c) {
    for (const [x, y, k, l] of [[18, 64, '#e8485a', 'A'], [66, 64, '#3a8ae0', 'B'], [42, 16, '#ffcf3a', 'C']] as const) {
      fill(c, k, x, y, 44, 44);
      text(c, l, x + 22, y + 24, 30, '#fff');
    }
  },
  ball(c) {
    dot(c, '#f0883a', 64, 64, 42);
    c.strokeStyle = '#3a2010';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(22, 64);
    c.lineTo(106, 64);
    c.moveTo(64, 22);
    c.lineTo(64, 106);
    c.stroke();
  },
  record(c) {
    dot(c, '#101014', 64, 64, 46);
    c.strokeStyle = '#3a3a44';
    for (let r = 24; r < 46; r += 6) {
      c.beginPath();
      c.arc(64, 64, r, 0, TAU);
      c.stroke();
    }
    dot(c, '#ffb347', 64, 64, 17);
    dot(c, '#101014', 64, 64, 4);
  },
  shirt(c) {
    poly(c, '#ff6fa8', 44, 24, 84, 24, 116, 46, 102, 66, 90, 58, 90, 106, 38, 106, 38, 58, 26, 66, 12, 46);
    dot(c, '#2a1822', 64, 24, 13, 9);
  },
  gadget(c) {
    c.strokeStyle = '#8ff0ff';
    c.lineWidth = 9;
    c.beginPath();
    c.arc(64, 64, 34, 2.4, 0.75);
    c.stroke();
    fill(c, '#8ff0ff', 59, 16, 10, 40);
  },
  cake(c) {
    poly(c, '#c87a5a', 34, 66, 94, 66, 84, 108, 44, 108);
    dot(c, '#ffd0e0', 64, 56, 36, 20);
    dot(c, '#ffe0ec', 64, 42, 22, 14);
    dot(c, '#e8283a', 64, 26, 8);
  },
  joystick(c) {
    fill(c, '#b08aff', 30, 84, 68, 22);
    fill(c, '#d8d8e8', 59, 42, 10, 44);
    dot(c, '#ff5a5a', 64, 36, 17);
  },
  film(c) {
    fill(c, '#f0f0f0', 22, 54, 84, 52);
    for (let i = 0; i < 5; i++) poly(c, i % 2 ? '#f0f0f0' : '#222', 22 + i * 17, 50, 39 + i * 17, 50, 45 + i * 17, 32, 28 + i * 17, 32);
  },
  balls(c) {
    for (const [x, y, k] of [[42, 80, '#e8485a'], [84, 82, '#3a8ae0'], [64, 48, '#ffcf3a']] as const) {
      dot(c, k, x, y, 23);
      dot(c, 'rgba(255,255,255,.6)', x - 8, y - 8, 5);
    }
  },
};

/** Invented films for the cinema's posters. */
const FILMS: ((c: C, w: number, h: number) => void)[] = [
  (c, w, h) => {
    grad(c, w, h, '#0d1a40', '#3a2a6a', '#e07a5a');
    dot(c, '#f4ecd0', w * 0.62, 92, 44);
    poly(c, '#0a0f20', 0, h, 0, 200, 50, 168, 96, 204, 140, 176, w, 210, w, h);
    dot(c, '#0a0f20', 66, 168, 12, 18);
    outlined(c, 'WHO LEFT THE', w / 2, 26, 24, '#ffe8b0', '#0d1a40', w - 16);
    outlined(c, 'MOON ON?', w / 2, 250, 30, '#ffe8b0', '#0d1a40', w - 16);
  },
  (c, w, h) => {
    grad(c, w, h, '#f0b03a', '#d8502a');
    for (let i = 0; i < 12; i++) poly(c, 'rgba(255,240,180,.35)', w / 2, 150, w / 2 + Math.cos((i / 12) * TAU) * 260, 150 + Math.sin((i / 12) * TAU) * 260, w / 2 + Math.cos(((i + 0.5) / 12) * TAU) * 260, 150 + Math.sin(((i + 0.5) / 12) * TAU) * 260);
    dot(c, '#5a3a2a', w / 2, 158, 50, 56);
    dot(c, '#f0d8b0', w / 2, 172, 32, 34);
    dot(c, '#111', w / 2 - 16, 142, 6);
    dot(c, '#111', w / 2 + 16, 142, 6);
    dot(c, '#111', w / 2, 160, 9, 6);
    outlined(c, 'SIR CRUMBLY', w / 2, 34, 28, '#fff', '#7a1a10', w - 16);
    outlined(c, 'BEAR', w / 2, 252, 38, '#fff', '#7a1a10', w - 16);
  },
  (c, w, h) => {
    grad(c, w, h, '#0a3a3a', '#0f6a5a', '#0a2020');
    for (let i = 0; i < 5; i++) {
      c.strokeStyle = `rgba(150,255,220,${0.25 + i * 0.1})`;
      c.lineWidth = 9 - i;
      c.beginPath();
      c.arc(w / 2, 150, 88 - i * 16, i, i + 4.6);
      c.stroke();
    }
    dot(c, '#d8fff0', w / 2, 150, 12);
    outlined(c, 'ROUND & ROUND', w / 2, 32, 30, '#c8ffe8', '#06201c', w - 16);
    text(c, 'and round again', w / 2, 262, 17, '#c8ffe8', w - 16, PLAIN_F);
  },
  (c, w, h) => {
    grad(c, w, h, '#f4d8e0', '#e88aa8');
    for (let i = 0; i < 6; i++) {
      const [x, y] = [30 + (i % 3) * 66, 104 + Math.floor(i / 3) * 74];
      dot(c, ['#7a3a5a', '#fff', '#c83a5a'][i % 3], x, y, 25);
      dot(c, '#2a1420', x - 7, y - 4, 3);
      dot(c, '#2a1420', x + 7, y - 4, 3);
    }
    outlined(c, 'MY SIX DAFT', w / 2, 30, 28, '#8a1a4a', '#fff', w - 16);
    outlined(c, 'COUSINS', w / 2, 252, 32, '#8a1a4a', '#fff', w - 16);
  },
];
/** Shop posters: seasons, a sale, a lost umbrella. */
const ADS: ((c: C, w: number, h: number) => void)[] = [
  (c, w, h) => {
    grad(c, w, h, '#c83a6a', '#7a1f4a');
    dot(c, 'rgba(255,220,230,.25)', w * 0.5, 130, 78);
    poly(c, '#ffe0ea', 70, 70, 122, 70, 148, 200, 44, 200);
    dot(c, '#ffe0ea', 96, 50, 16, 19);
    outlined(c, 'NEW IN', w / 2, 246, 40, '#fff', '#4a0f2a', w - 20);
  },
  (c, w, h) => {
    grad(c, w, h, '#1f8a86', '#0f4a50');
    for (let i = 0; i < 6; i++) {
      c.strokeStyle = 'rgba(200,255,250,.5)';
      c.lineWidth = 6;
      c.beginPath();
      for (let x = 0; x <= w; x += 8) c.lineTo(x, 80 + i * 26 + Math.sin(x * 0.06 + i) * 9);
      c.stroke();
    }
    outlined(c, 'FRESH', w / 2, 36, 40, '#fff', '#0a3036', w - 20);
    outlined(c, 'LOOKS', w / 2, 256, 40, '#fff', '#0a3036', w - 20);
  },
  (c, w, h) => {
    fill(c, '#e8b83a', 0, 0, w, h);
    star(c, '#c8342a', w / 2, 134, 88, 12, 0.78);
    text(c, 'HALF', w / 2, 114, 38, '#fff', 130);
    text(c, 'PRICE', w / 2, 152, 38, '#fff', 130);
    text(c, 'most things', w / 2, 254, 24, '#5a2a10', w - 20, PLAIN_F);
  },
  (c, w, h) => {
    fill(c, '#d8d0bc', 0, 0, w, h);
    text(c, 'LOST', w / 2, 38, 46, '#a8322a', w - 20);
    dot(c, '#3a5a8a', w / 2, 140, 62, 52);
    fill(c, '#d8d0bc', 20, 140, 152, 60);
    c.strokeStyle = '#4a3a2a';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(w / 2, 90);
    c.lineTo(w / 2, 200);
    c.arc(w / 2 - 10, 200, 10, 0, Math.PI);
    c.stroke();
    text(c, 'one umbrella', w / 2, 250, 22, '#3a3228', w - 20, PLAIN_F);
  },
];

const MENUS: Record<string, [string, string, string[]]> = {
  noodles: ['SLURPITY', '#d9682a', ['Curly bowl', 'Extra curly bowl', 'Broth & bits', 'Tiny dumplings']],
  pizza: ['OODLES OF CHEESE', '#c83a4a', ['Plain wedge', 'Mushroom wedge', 'Very big wedge', 'Garlic knots']],
  tacos: ['CRUNCHABOO', '#3f9a5a', ['Crunchy one', 'Soft one', 'Bean blast', 'Lime fizz']],
  icecream: ['DRIPPITY SCOOP', '#d8517f', ['One scoop', 'Two scoops', 'Too many scoops', 'Sprinkles']],
  pretzels: ['KNOTTY NELL', '#d99a2b', ['Salty twist', 'Cinnamon twist', 'Cheese dip', 'Lemonade']],
  bakery: ['CRUMB & DOLLOP', '#c87a3a', ['Sticky bun', 'Jam tart', 'Cake of the day', 'Hot cocoa']],
  cinema: ['TONIGHT', '#d99a2b', ['Who Left the Moon On?', 'Sir Crumbly Bear', 'Round & Round', 'My Six Daft Cousins']],
};
function menu(c: C, id: string, w: number, h: number) {
  const [name, col, lines] = MENUS[id];
  fill(c, '#17130f', 0, 0, w, h);
  fill(c, col, 0, 0, w, 36);
  text(c, name, w / 2, 20, 25, '#fff4dc', w - 20);
  lines.forEach((l, i) => {
    text(c, l, 16, 58 + i * 27, 20, '#f0e4c8', 210, PLAIN_F, 'left');
    text(c, id === 'cinema' ? `${5 + i}:${i % 2 ? '45' : '15'}` : `${2 + ((i * 3) % 5)}.${i % 2 ? '50' : '00'}`, w - 16, 58 + i * 27, 20, col, 60, PLAIN_F, 'right');
  });
}

/** Painted scenes for the carousel's centre and canopy: hills by day and night, sea, desert. */
function scene(c: C, i: number, w: number, h: number) {
  const sky = [['#8ab8d8', '#f0dcb0'], ['#1a2a5a', '#6a5a9a'], ['#78c0c8', '#e8f0d8'], ['#e8a05a', '#f4dca0']][i];
  grad(c, w, h, ...sky);
  dot(c, i === 1 ? '#f4f0d8' : '#fff4c8', w * 0.68, 50, 17);
  if (i === 2) {
    for (let k = 0; k < 4; k++) fill(c, ['#3a8a9a', '#2f7888', '#286878', '#205868'][k], 0, 110 + k * 24, w, 30);
    poly(c, '#f4ecd8', 62, 106, 62, 54, 100, 106);
    poly(c, '#8a4a30', 44, 108, 116, 108, 102, 124, 58, 124);
  } else {
    dot(c, ['#6a9a5a', '#2a4a5a', '', '#c87a44'][i], 30, 172, 92, 62);
    dot(c, ['#4f8048', '#1f3a4a', '', '#a85f34'][i], 130, 184, 84, 56);
    for (let k = 0; k < 3; k++) {
      fill(c, '#5a4030', 40 + k * 34, 128 + (k % 2) * 12, 5, 24);
      dot(c, ['#3a6a3a', '#16303c', '', '#7a8a44'][i], 42 + k * 34, 122 + (k % 2) * 12, 13, 18);
    }
  }
  // A gilt frame painted round it.
  c.strokeStyle = '#8a6420';
  c.lineWidth = 16;
  c.strokeRect(0, 0, w, h);
  c.strokeStyle = '#e0b860';
  c.lineWidth = 7;
  c.strokeRect(4, 4, w - 8, h - 8);
  for (const [x, y] of [[8, 8], [w - 8, 8], [8, h - 8], [w - 8, h - 8]]) dot(c, '#f0d080', x, y, 9);
}

function cover(c: C, i: number, w: number, h: number) {
  const a = ['#c8442f', '#2a5a8a', '#d8a02a', '#3a7a4a', '#7a3a8a', '#d86a8a', '#22282f', '#e8dcc0'][i];
  const b = ['#ffe0a0', '#a0e0ff', '#5a1f1a', '#f0f0c0', '#ffb0e0', '#fff', '#59e0d0', '#c8342a'][i];
  fill(c, a, 0, 0, w, h);
  if (i % 4 === 0) for (let k = 4; k > 0; k--) dot(c, k % 2 ? b : a, w / 2, h / 2, k * 9);
  else if (i % 4 === 1) for (let k = 0; k < 6; k++) poly(c, b, k * 20 - 10, h, k * 20, h, k * 20 + 26, 30, k * 20 + 16, 30);
  else if (i % 4 === 2) star(c, b, w / 2, h / 2 + 6, 32, 6, 0.5);
  else {
    poly(c, b, 14, h - 14, w / 2, 26, w - 14, h - 14);
    dot(c, a, w / 2, h - 34, 13);
  }
  fill(c, b, 10, 9, 50, 6);
}

const SHOP_COLOURS = ['#b8453c', '#c98a2e', '#3f7f58', '#3c6a9c', '#8a4f86', '#c9b68a', '#4f9a98', '#c4668a'];
const hue = (i: number, s: number) => SHOP_COLOURS[Math.floor(hash(i * 3.1 + s) * 8) % 8];
const shine = (c: C, x: number, y: number, r: number) => dot(c, 'rgba(255,255,255,.35)', x - r * 0.35, y - r * 0.35, r * 0.28);
/**
 * A stretch of shelf as seen from across the shop: goods standing in the shade with a price strip below. Stands in for
 * the modelled goods from afar and on the low tier.
 */
function row(c: C, theme: string, w: number, h: number) {
  grad(c, w, h, '#0f0a07', '#2a1c12');
  const y = h - 9;
  const each = (step: number, f: (x: number, i: number) => void) => {
    for (let i = 0; i < Math.floor(w / step); i++) if (hash(i * 7.3 + step) > 0.08) f((i + 0.5) * (w / Math.floor(w / step)), i);
  };
  const shoeAt = (x: number, k: string) => {
    poly(c, k, x - 17, y - 5, x - 17, y - 27, x - 4, y - 27, x + 3, y - 17, x + 16, y - 13, x + 18, y - 5);
    fill(c, '#d8d0c0', x - 18, y - 6, 37, 6);
    c.strokeStyle = 'rgba(255,255,255,.7)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x - 2, y - 21);
    c.lineTo(x - 8, y - 17);
    c.moveTo(x + 4, y - 17);
    c.lineTo(x - 2, y - 13);
    c.stroke();
  };
  const jarAt = (x: number, i: number, top: number) => {
    fill(c, hue(i, 2), x - 14, y - top + 14, 28, top - 14);
    for (let q = 0; q < 9; q++) dot(c, 'rgba(255,255,255,.22)', x - 10 + hash(i + q) * 20, y - 6 - hash(q + i * 2) * (top - 26), 3);
    fill(c, 'rgba(220,240,245,.28)', x - 14, y - top + 8, 5, top - 8);
    fill(c, '#a8803c', x - 13, y - top, 26, 9);
  };
  switch (theme) {
    case 'shoes':
      each(46, (x, i) => shoeAt(x, ['#c4564e', '#d09a40', '#4f9468', '#4c7cb0', '#d2c096', '#5aa8a4', '#cc7898'][Math.floor(i / 2) % 7]));
      break;
    case 'books':
      for (let x = 2, i = 0; x < w - 8; i++) {
        const bw = 8 + hash(i) * 9;
        const bh = 62 + hash(i + 40) * 26;
        if (hash(i + 90) > 0.07) {
          fill(c, hue(i, 5), x, y - bh, bw - 1, bh);
          fill(c, 'rgba(255,235,190,.55)', x + 1, y - bh + 10, bw - 3, 3);
          fill(c, 'rgba(0,0,0,.3)', x + bw - 3, y - bh, 2, bh);
        }
        x += bw;
      }
      break;
    case 'toys':
      each(52, (x, i) => {
        const k = ['#a8703f', '#c890a8', '#8098b8', '#b8a060', '#80a07c'][i % 5];
        if (i % 4 === 3) {
          fill(c, hue(i, 3), x - 19, y - 50, 38, 50);
          star(c, '#ffe08a', x, y - 25, 14);
          return;
        }
        for (const s of [-1, 1]) {
          dot(c, k, x + s * 10, y - 56, i % 2 ? 5 : 7, i % 2 ? 16 : 7);
          dot(c, k, x + s * 13, y - 7, 9, 7);
          dot(c, k, x + s * 16, y - 24, 6, 9);
        }
        dot(c, k, x, y - 20, 17, 19);
        dot(c, '#e0cda8', x, y - 18, 10, 12);
        dot(c, k, x, y - 46, 15, 14);
        dot(c, '#e0cda8', x, y - 42, 7, 5);
        dot(c, '#18110f', x, y - 44, 2.4);
        for (const s of [-1, 1]) dot(c, '#18110f', x + s * 6, y - 50, 2.4);
      });
      break;
    case 'balls':
      each(62, (x, i) => {
        const k = ['#c8662a', '#d8d4ca', '#b83a34', '#c8b83a', '#3a6ab0'][i % 5];
        dot(c, k, x, y - 28, 28);
        c.strokeStyle = 'rgba(20,10,8,.6)';
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(x - 20, y - 28, 26, -0.8, 0.8);
        c.moveTo(x - 27, y - 32);
        c.lineTo(x + 27, y - 24);
        c.stroke();
        shine(c, x, y - 28, 26);
      });
      break;
    case 'records':
      each(74, (x, i) => {
        c.save();
        c.translate(x - 33, y - 68);
        c.scale(66 / 96, 66 / 96);
        cover(c, (i * 3) % 8, 96, 96);
        c.restore();
      });
      break;
    case 'gadgets':
      each(54, (x, i) => {
        if (i % 3 === 0) {
          fill(c, '#33373e', x - 21, y - 38, 42, 34);
          fill(c, '#58b8d0', x - 17, y - 34, 34, 24);
          fill(c, '#d0f0f8', x - 13, y - 28, 16, 4);
        } else if (i % 3 === 1) {
          fill(c, '#c8c8c4', x - 11, y - 46, 22, 46);
          fill(c, '#58e098', x - 11, y - 38, 22, 4);
        } else {
          c.strokeStyle = hue(i, 4);
          c.lineWidth = 6;
          c.beginPath();
          c.arc(x, y - 24, 17, Math.PI, 0);
          c.stroke();
          dot(c, hue(i, 4), x - 17, y - 18, 7, 11);
          dot(c, hue(i, 4), x + 17, y - 18, 7, 11);
        }
      });
      break;
    case 'hats':
      each(66, (x, i) => {
        const k = hue(i, 6);
        if (i % 2) {
          dot(c, k, x, y - 5, 29, 6);
          poly(c, k, x - 17, y - 6, x - 14, y - 27, x + 14, y - 27, x + 17, y - 6);
          fill(c, 'rgba(0,0,0,.4)', x - 17, y - 13, 34, 6);
        } else {
          c.strokeStyle = k;
          c.lineWidth = 4;
          c.beginPath();
          c.arc(x, y - 34, 13, Math.PI, 0);
          c.stroke();
          poly(c, k, x - 20, y - 36, x + 20, y - 36, x + 25, y - 2, x - 25, y - 2);
          fill(c, '#d8b050', x - 4, y - 32, 8, 6);
        }
      });
      break;
    case 'bread':
      each(50, (x, i) => {
        const k = ['#c08a4a', '#a86a34', '#d8a868'][i % 3];
        dot(c, k, x, y - 13, 22, 14);
        c.strokeStyle = 'rgba(255,235,190,.6)';
        c.lineWidth = 3;
        c.beginPath();
        for (const d of [-9, 0, 9]) {
          c.moveTo(x + d - 3, y - 20);
          c.lineTo(x + d + 4, y - 10);
        }
        c.stroke();
      });
      break;
    case 'folded':
      each(66, (x, i) => {
        for (let j = 0; j < 5; j++) {
          fill(c, hue(i + j, 7), x - 27, y - 13 - j * 13, 54, 12);
          fill(c, 'rgba(0,0,0,.35)', x - 27, y - 3 - j * 13, 54, 2);
        }
      });
      break;
    case 'clothes':
      for (let i = 0; i < 26; i++) {
        const x = 10 + i * 19;
        const k = hue(Math.floor(i / 2), 8);
        const l = 120 + hash(Math.floor(i / 3)) * 60;
        poly(c, k, x + 2, 8, x + 16, 16, x + 21, 40, x + 18, l, x - 2, l + 5, x - 4, 40, x - 2, 14);
        fill(c, 'rgba(0,0,0,.35)', x + 14, 18, 4, l - 18);
        fill(c, 'rgba(255,255,255,.14)', x, 18, 3, l - 18);
      }
      return;
    case 'jars':
      each(40, (x, i) => jarAt(x, i, 56 + (i % 3) * 8));
      break;
    default:
      each(42, (x, i) => {
        if (i % 3 === 0) jarAt(x, i, 58);
        else if (i % 3 === 1) {
          fill(c, hue(i, 1), x - 16, y - 58, 32, 58);
          fill(c, 'rgba(255,245,220,.8)', x - 12, y - 46, 24, 16);
        } else {
          fill(c, hue(i, 9), x - 9, y - 44, 18, 44);
          fill(c, hue(i, 9), x - 4, y - 66, 8, 24);
          fill(c, 'rgba(255,245,220,.8)', x - 9, y - 32, 18, 14);
        }
      });
  }
  fill(c, 'rgba(0,0,0,.35)', 0, 0, w, 8);
  fill(c, '#6b4a30', 0, h - 9, w, 9);
  for (let i = 0; i < 9; i++) fill(c, '#d8c890', 16 + i * 58, h - 8, 26, 7);
}

/** Cabinet side art: a planet, a racing stripe, a wave of noodles, a burst. */
function sideArt(c: C, i: number, w: number, h: number) {
  const [a, b, d] = [['#1c1650', '#59d8f0', '#ff9a3c'], ['#7a2030', '#ffd27a', '#ff6fa0'], ['#14482a', '#ffe08a', '#59f0c0'], ['#3a1a66', '#ff6fd0', '#ffe14a']][i];
  grad(c, w, h, a, '#0c0a16');
  if (i === 0) {
    for (let k = 0; k < 22; k++) dot(c, '#fff', hash(k) * w, hash(k + 30) * h, 1.4);
    dot(c, d, w * 0.6, h * 0.36, 32);
    dot(c, 'rgba(0,0,0,.25)', w * 0.72, h * 0.4, 24);
    c.strokeStyle = b;
    c.lineWidth = 6;
    c.beginPath();
    c.ellipse(w * 0.6, h * 0.36, 54, 13, -0.35, 0, TAU);
    c.stroke();
    poly(c, b, 22, h * 0.86, 44, h * 0.66, 58, h * 0.9);
  } else if (i === 1) for (let k = 0; k < 4; k++) poly(c, k % 2 ? b : d, 0, h * (0.5 + k * 0.13), w, h * (0.2 + k * 0.13), w, h * (0.27 + k * 0.13), 0, h * (0.57 + k * 0.13));
  else if (i === 2) {
    c.lineWidth = 11;
    for (let k = 0; k < 5; k++) {
      c.strokeStyle = k % 2 ? b : d;
      c.beginPath();
      for (let x = -8; x <= w + 8; x += 6) c.lineTo(x, h * (0.25 + k * 0.13) + Math.sin(x * 0.07 + k) * 17);
      c.stroke();
    }
  } else {
    star(c, b, w / 2, h * 0.42, 58, 11, 0.55);
    star(c, d, w / 2, h * 0.42, 34, 11, 0.55);
    for (let k = 0; k < 6; k++) dot(c, k % 2 ? b : d, 16 + k * 19, h * (0.76 + 0.1 * hash(k)), 7);
  }
}

const OTHER: Record<string, (c: C, w: number, h: number) => void> = {
  pit(c, w, h) {
    fill(c, '#2a3f58', 0, 0, w, h);
    const k = ['#b8453c', '#3c78ac', '#d0a434', '#4f9a5a', '#c4668a'];
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 10; i++) {
        const [x, y] = [((i + (j % 2) * 0.5) * w) / 9.5, 14 + j * 26];
        dot(c, k[Math.floor(hash(i + j * 11) * 5)], x, y, 16);
        shine(c, x, y, 15);
      }
  },
  carpet(c, w, h) {
    fill(c, '#1a1430', 0, 0, w, h);
    const k = ['#c83a8a', '#2f9ab0', '#d8a02a', '#6a4ac0'];
    for (let i = 0; i < 26; i++) {
      const [x, y] = [14 + hash(i) * (w - 28), 14 + hash(i + 40) * (h - 28)];
      if (i % 4 === 0) star(c, k[i % 4], x, y, 10);
      else if (i % 4 === 1) {
        c.strokeStyle = k[(i >> 2) % 4];
        c.lineWidth = 3;
        c.beginPath();
        c.arc(x, y, 9, hash(i) * 6, hash(i) * 6 + 4);
        c.stroke();
      } else if (i % 4 === 2) poly(c, k[(i >> 1) % 4], x, y - 8, x + 9, y + 7, x - 9, y + 7);
      else dot(c, k[(i >> 2) % 4], x, y, 3);
    }
  },
  dancefloor(c, w) {
    const s = w / 3;
    for (let i = 0; i < 9; i++) {
      const [x, y] = [(i % 3) * s, Math.floor(i / 3) * s];
      fill(c, i % 2 ? ['#e0408a', '#2fa0d0', '#e0b030', '#50b060'][(i >> 1) % 4] : '#2a2a38', x + 2, y + 2, s - 4, s - 4);
      if (i % 2) {
        c.save();
        c.translate(x + s / 2, y + s / 2);
        c.rotate([0, 0, 0, -Math.PI / 2, 0, Math.PI / 2, 0, Math.PI][i]);
        poly(c, '#fff', 0, -20, 20, 2, 8, 2, 8, 20, -8, 20, -8, 2, -20, 2);
        c.restore();
      }
    }
  },
  puckTable(c, w, h) {
    fill(c, '#dfe8f0', 0, 0, w, h);
    c.strokeStyle = '#d0404a';
    c.lineWidth = 4;
    c.strokeRect(w / 2 - 1, 0, 2, h);
    c.beginPath();
    c.arc(w / 2, h / 2, 30, 0, TAU);
    c.stroke();
    c.strokeStyle = '#3a6ab0';
    for (const x of [0, w]) {
      c.beginPath();
      c.arc(x, h / 2, 42, 0, TAU);
      c.stroke();
    }
    for (let x = 8; x < w; x += 14) for (let y = 8; y < h; y += 14) dot(c, '#9aa8b8', x, y, 1);
  },
  playfield(c, w, h) {
    grad(c, w, h, '#2a1050', '#6a1f5a');
    dot(c, '#f4e8c0', w / 2, 70, 36);
    dot(c, '#d8c8a0', w / 2 - 10, 62, 7);
    dot(c, '#d8c8a0', w / 2 + 13, 80, 9);
    for (const [x, y, k] of [[36, 124, '#ff5a5a'], [92, 124, '#59e0ff'], [64, 154, '#ffcf3a']] as const) {
      dot(c, '#fff', x, y, 14);
      dot(c, k, x, y, 10);
    }
    poly(c, '#ff8a3a', 26, 214, 56, 230, 54, 236, 24, 222);
    poly(c, '#ff8a3a', 102, 214, 72, 230, 74, 236, 104, 222);
  },
  vending(c, w, h) {
    fill(c, '#14202a', 0, 0, w, h);
    const k = ['#d8483a', '#e8a02a', '#3a9a5a', '#3a7ac0', '#c85a9a', '#e8dcc0'];
    for (let r = 0; r < 5; r++) {
      for (let i = 0; i < 5; i++) {
        fill(c, k[(r * 2 + i) % 6], 8 + i * 30, 10 + r * 48, 22, 32);
        fill(c, 'rgba(255,255,255,.75)', 11 + i * 30, 20 + r * 48, 16, 8);
      }
      fill(c, '#9aa4ac', 4, 43 + r * 48, w - 8, 4);
    }
  },
  tread(c, w, h) {
    // Ridged aluminium with the yellow safety lines round three sides.
    fill(c, '#4a4d52', 0, 0, w, h);
    for (let x = 0; x < w; x += 8) fill(c, '#a4a8ad', x, 0, 4, h);
    fill(c, '#e0ae22', 0, 0, 11, h);
    fill(c, '#e0ae22', w - 11, 0, 11, h);
    fill(c, '#e0ae22', 0, h - 10, w, 10);
  },
  riser(c, w, h) {
    grad(c, w, h, '#3c3f44', '#22242a');
    for (let x = 0; x < w; x += 8) fill(c, '#5d6168', x, 0, 3, h);
  },
  comb(c, w, h) {
    fill(c, '#8a8d90', 0, 0, w, h);
    for (let y = 6; y < h - 16; y += 9) for (let x = (y % 2) * 6; x < w; x += 12) fill(c, '#6a6d72', x, y, 7, 3);
    fill(c, '#e0ae22', 0, h - 16, w, 16);
    for (let x = 0; x < w; x += 8) fill(c, '#3a3d42', x, h - 7, 4, 7);
  },
  keys(c, w, h) {
    fill(c, '#f0ece0', 0, 0, w, h);
    for (let i = 0; i < 28; i++) {
      fill(c, '#888', (i * w) / 28, 0, 1.2, h);
      if ([0, 1, 3, 4, 5].includes(i % 7)) fill(c, '#141418', ((i + 0.68) * w) / 28, 0, 7, h * 0.6);
    }
  },
  register(c, w, h) {
    fill(c, '#0c1a14', 0, 0, w, h);
    text(c, '4.50', w / 2, h / 2, 34, '#7affb0', w - 8, PLAIN_F);
  },
  sale(c, w, h) {
    fill(c, '#b8302a', 0, 0, w, h);
    outlined(c, 'SALE', w / 2, h / 2 + 2, 66, '#fff', '#6a1410', w - 20);
  },
  ribbon(c, w, h) {
    fill(c, '#7a1f34', 0, 0, w, h);
    fill(c, '#e0b860', 0, 5, w, 5);
    fill(c, '#e0b860', 0, h - 10, w, 5);
    for (let i = 0; i < 4; i++) {
      star(c, '#e0b860', 32 + i * 64, h / 2, 13, 8, 0.55);
      dot(c, '#7a1f34', 32 + i * 64, h / 2, 4);
      dot(c, '#e0b860', 64 + i * 64, h / 2, 4);
    }
  },
  directory(c, w, h) {
    fill(c, '#1c2a34', 0, 0, w, h);
    text(c, 'YOU ARE HERE', w / 2, 26, 22, '#f0e4c8', w - 16);
    for (let f = 0; f < 3; f++) {
      const y = 48 + f * 78;
      fill(c, '#304450', 14, y, w - 28, 66);
      for (let i = 0; i < 3; i++) {
        fill(c, ['#c85a7a', '#d8a02a', '#3a9a9a', '#7a68c0'][(f + i) % 4], 20 + i * 52, y + 5, 46, 18);
        fill(c, ['#5a9a5a', '#c87a3a', '#4a7ac0', '#c85a7a'][(f * 2 + i) % 4], 20 + i * 52, y + 43, 46, 18);
      }
    }
    dot(c, '#ff4a4a', w / 2 - 20, 238, 6);
  },
  popcorn(c, w, h) {
    fill(c, '#c89a4a', 0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const [x, y] = [hash(i) * w, hash(i + 200) * h];
      for (let k = 0; k < 4; k++) dot(c, ['#fff4d0', '#ffe8a8', '#f4d888'][(i + k) % 3], x + (hash(i * 5 + k) - 0.5) * 11, y + (hash(i * 7 + k) - 0.5) * 11, 5);
    }
  },
  weave(c, w, h) {
    fill(c, '#ffffff', 0, 0, w, h);
    for (let x = 0; x < w; x += 16) for (let y = 0; y < h; y += 16) fill(c, (x + y) % 32 ? '#c8c8c8' : '#e8e8e8', x + 1, y + 1, 14, 14);
  },
};

/** A shop television: a weather map, a cookery show, a wildlife film. */
function tv(c: C, i: number, w: number, h: number) {
  if (i === 0) {
    grad(c, w, h, '#2a6aa8', '#1a3a6a');
    poly(c, '#6aa85a', 40, 30, 130, 16, 190, 56, 160, 116, 80, 120, 30, 80);
    dot(c, '#ffd84a', 90, 56, 13);
    dot(c, '#fff', 142, 82, 17, 10);
    dot(c, '#fff', 154, 76, 13, 9);
    fill(c, '#c8342a', 0, h - 20, w, 20);
    text(c, 'DAMP LATER', w / 2, h - 9, 14, '#fff', w - 10, PLAIN_F);
  } else if (i === 1) {
    grad(c, w, h, '#e8c88a', '#c88a5a');
    fill(c, '#7a4a30', 0, 98, w, 40);
    dot(c, '#d8d8e0', 120, 96, 52, 13);
    dot(c, '#e8a03a', 120, 86, 36, 17);
    for (let k = 0; k < 6; k++) dot(c, '#c83a2a', 96 + k * 10, 80 + (k % 2) * 6, 4);
  } else {
    grad(c, w, h, '#f0a050', '#7a3a4a');
    dot(c, '#fff0c0', 176, 48, 19);
    fill(c, '#2a1a20', 0, 104, w, 34);
    fill(c, '#2a1a20', 66, 42, 7, 66);
    dot(c, '#2a1a20', 70, 40, 46, 14);
    dot(c, '#2a1a20', 154, 90, 20, 12);
    fill(c, '#2a1a20', 170, 62, 6, 30);
  }
}

function paintTile(c: C, id: string, w: number, h: number) {
  const [kind, arg] = [id.replace(/[-\d].*$/, ''), id.replace(/^[a-z]+-?/, '')];
  if (id.startsWith('game-')) {
    for (let f = 0; f < 4; f++) {
      c.save();
      c.translate(f * FRAME_W, 0);
      c.beginPath();
      c.rect(0, 0, FRAME_W, FRAME_H);
      c.clip();
      GAME[arg as GameId](c, f, FRAME_W, FRAME_H);
      text(c, `${(3 + GAMES.indexOf(arg as GameId)) * 1250 + f * 10}`, 6, 10, 11, '#ffffff', 60, PLAIN_F, 'left');
      c.fillStyle = 'rgba(0,0,0,.2)';
      for (let y = 0; y < FRAME_H; y += 3) c.fillRect(0, y, FRAME_W, 1);
      c.restore();
    }
  } else if (id.startsWith('row-')) row(c, arg, w, h);
  else if (kind === 'side') sideArt(c, +arg, w, h);
  else if (id.startsWith('marquee-')) marquee(c, arg, w, h);
  else if (id.startsWith('menu-')) menu(c, arg, w, h);
  else if (id.startsWith('icon-')) {
    fill(c, '#1c1618', 0, 0, w, h);
    ICON[arg](c);
  } else if (kind === 'film') FILMS[+arg](c, w, h);
  else if (kind === 'ad') ADS[+arg](c, w, h);
  else if (kind === 'scene') scene(c, +arg, w, h);
  else if (kind === 'cover') cover(c, +arg, w, h);
  else if (kind === 'tv') tv(c, +arg, w, h);
  else OTHER[id](c, w, h);
}

/** The picture sheet: plain grey at once, painted a tile per `next()` (a few milliseconds each), shown when done. */
export function paintAtlas(size: number): { texture: CanvasTexture; paint: Generator<void> } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const k = size / ATLAS_SIZE;
  c.scale(k, k);
  fill(c, '#808080', 0, 0, ATLAS_SIZE, ATLAS_SIZE);
  fill(c, '#ffffff', 0, ATLAS_SIZE - WHITE_PX, WHITE_PX, WHITE_PX);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, paint: paintTiles(c, texture) };
}

function* paintTiles(c: CanvasRenderingContext2D, texture: CanvasTexture): Generator<void> {
  for (const [id, [x, y, w, h]] of Object.entries(TILES)) {
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    paintTile(c, id, w, h);
    c.restore();
    yield;
  }
  texture.needsUpdate = true;
}
