import type { ScreenEffect } from '../mapTypes';

/** Canvas size for every screen texture: 16:10, small enough to redraw several times a second. */
export const SCREEN_W = 256;
export const SCREEN_H = 160;

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

const WORDS = ['SYNC', 'CORE', 'O2', 'PWR', 'GRID', 'NODE', 'LINK', 'TEMP', 'SEAL', 'COMMS', 'NAV', 'DOCK', 'FLUX', 'CRYO'];
const STATUS = ['OK', 'OK', 'OK', 'NOMINAL', 'STBY', 'ACK', '98%', 'WARN'];

/** A deterministic pseudo log line for row n (the console scrolls through these). */
const logLine = (n: number) =>
  `> ${WORDS[Math.floor(hash(n) * WORDS.length)]}.${WORDS[Math.floor(hash(n + 0.5) * WORDS.length)]} ${(hash(n + 0.3) * 0xffff).toString(16).padStart(4, '0').toUpperCase().slice(0, 4)} ${'.'.repeat(3 + Math.floor(hash(n + 0.7) * 6))} ${STATUS[Math.floor(hash(n + 0.9) * STATUS.length)]}`;

function frame(ctx: CanvasRenderingContext2D, color: string, title: string) {
  ctx.fillStyle = '#02060b';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 2;
  ctx.strokeRect(3, 3, SCREEN_W - 6, SCREEN_H - 6);
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = color;
  ctx.fillRect(3, 3, SCREEN_W - 6, 16);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#02060b';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(title, 9, 15);
}

function scanlines(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let y = 0; y < SCREEN_H; y += 3) ctx.fillRect(0, y, SCREEN_W, 1);
}

function console_(ctx: CanvasRenderingContext2D, color: string, t: number) {
  frame(ctx, color, 'SYS // TERMINAL 07');
  ctx.font = '10px monospace';
  ctx.fillStyle = color;
  const first = Math.floor(t * 1.5);
  for (let i = 0; i < 10; i++) {
    ctx.globalAlpha = 0.45 + 0.55 * (i / 9);
    ctx.fillText(logLine(first + i), 9, 32 + i * 12);
  }
  ctx.globalAlpha = 1;
  if (Math.floor(t * 2) % 2) ctx.fillRect(9, 32 + 10 * 12 - 9, 6, 10);
  // Load bars on the right.
  for (let i = 0; i < 4; i++) {
    const v = 0.3 + 0.6 * (0.5 + 0.5 * Math.sin(t * (0.7 + i * 0.4) + i * 2));
    ctx.globalAlpha = 0.3;
    ctx.fillRect(SCREEN_W - 60 + i * 13, 28, 8, 120);
    ctx.globalAlpha = 0.9;
    ctx.fillRect(SCREEN_W - 60 + i * 13, 28 + 120 * (1 - v), 8, 120 * v);
  }
  ctx.globalAlpha = 1;
}

function graph(ctx: CanvasRenderingContext2D, color: string, t: number) {
  frame(ctx, color, `REACTOR OUTPUT  ${(92 + 4 * Math.sin(t * 0.7)).toFixed(1)}%`);
  const x0 = 12;
  const y0 = 26;
  const w = SCREEN_W - 24;
  const h = 84;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 8; i++) ctx.strokeRect(x0 + (w / 8) * i, y0, 0, h);
  for (let i = 0; i <= 4; i++) ctx.strokeRect(x0, y0 + (h / 4) * i, w, 0);
  const line = (f: (x: number) => number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const x = i / 64;
      const y = y0 + h * (0.5 - 0.42 * f(x));
      if (i) ctx.lineTo(x0 + w * x, y);
      else ctx.moveTo(x0 + w * x, y);
    }
    ctx.stroke();
  };
  line((x) => 0.6 * Math.sin(x * 9 - t * 2) * Math.cos(x * 3 + t * 0.4), 1);
  line((x) => 0.4 * Math.sin(x * 17 + t * 1.3) + 0.2 * Math.sin(x * 41 - t * 3), 0.5);
  ctx.fillStyle = color;
  for (let i = 0; i < 16; i++) {
    const v = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(t * 1.7 + i * 0.9) * Math.sin(t * 0.6 + i * 2.3));
    ctx.globalAlpha = 0.75;
    ctx.fillRect(x0 + i * (w / 16) + 2, SCREEN_H - 12 - 34 * v, w / 16 - 4, 34 * v);
  }
  ctx.globalAlpha = 1;
}

function mapView(ctx: CanvasRenderingContext2D, color: string, t: number) {
  frame(ctx, color, 'SECTOR SCAN // B3');
  const cx = 82;
  const cy = 90;
  const r = 62;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.35;
  for (const k of [1, 0.66, 0.33]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeRect(cx - r, cy, 2 * r, 0);
  ctx.strokeRect(cx, cy - r, 0, 2 * r);
  // Sweep with a fading trail.
  const a = t * 1.6;
  for (let i = 0; i < 12; i++) {
    ctx.globalAlpha = 0.5 * (1 - i / 12);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, a - (i + 1) * 0.06, a - i * 0.06);
    ctx.fillStyle = color;
    ctx.fill();
  }
  // Blips glow as the sweep passes them.
  for (let i = 0; i < 7; i++) {
    const ba = hash(i) * Math.PI * 2;
    const br = (0.2 + 0.75 * hash(i + 0.4)) * r;
    const since = (((a - ba) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    ctx.globalAlpha = Math.max(0.15, 1 - since / 3);
    ctx.fillRect(cx + Math.cos(ba) * br - 2, cy + Math.sin(ba) * br - 2, 4, 4);
  }
  // Floor plan on the right.
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) ctx.strokeRect(160 + hash(i + 3) * 40, 30 + i * 19, 20 + hash(i + 5) * 50, 14);
  ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 5);
  ctx.fillStyle = color;
  ctx.fillRect(170 + 40 * hash(Math.floor(t / 3)), 38 + 90 * hash(Math.floor(t / 3) + 1), 6, 6);
  ctx.globalAlpha = 1;
}

function warning(ctx: CanvasRenderingContext2D, color: string, t: number) {
  ctx.fillStyle = '#0b0402';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  // Hazard stripes along top and bottom, crawling sideways.
  ctx.fillStyle = color;
  const shift = (t * 20) % 24;
  for (const y of [0, SCREEN_H - 18]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, SCREEN_W, 18);
    ctx.clip();
    for (let x = -24; x < SCREEN_W + 24; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x + shift, y + 18);
      ctx.lineTo(x + shift + 12, y);
      ctx.lineTo(x + shift + 24, y);
      ctx.lineTo(x + shift + 12, y + 18);
      ctx.fill();
    }
    ctx.restore();
  }
  const on = Math.floor(t * 2) % 2 === 0;
  ctx.globalAlpha = on ? 1 : 0.35;
  // Warning triangle and text.
  ctx.beginPath();
  ctx.moveTo(40, 52);
  ctx.lineTo(62, 100);
  ctx.lineTo(18, 100);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0b0402';
  ctx.font = 'bold 30px monospace';
  ctx.fillText('!', 33, 96);
  ctx.fillStyle = color;
  ctx.font = 'bold 28px monospace';
  ctx.fillText('WARNING', 76, 84);
  ctx.globalAlpha = 0.85;
  ctx.font = '11px monospace';
  ctx.fillText('HULL PRESSURE LOSS', 78, 104);
  ctx.fillText(`SECTOR ${String.fromCharCode(65 + (Math.floor(t / 4) % 6))}-${(Math.floor(t / 4) % 9) + 1}  EVAC`, 78, 120);
  ctx.globalAlpha = 1;
}

const DRAW: Record<ScreenEffect['variant'], (ctx: CanvasRenderingContext2D, color: string, t: number) => void> = {
  console: console_,
  graph,
  map: mapView,
  warning,
};

/** Draws one frame of a screen variant at time t (seconds) in the given colour. */
export function drawScreen(ctx: CanvasRenderingContext2D, variant: ScreenEffect['variant'], color: string, t: number) {
  DRAW[variant](ctx, color, t);
  scanlines(ctx);
}

/** Default colour of a variant. */
export const screenColor = (s: ScreenEffect) => s.color ?? (s.variant === 'warning' ? '#ffb020' : '#3ad8ff');
