import { CanvasTexture, DoubleSide, MeshStandardMaterial, SRGBColorSpace, type Texture } from 'three';
import { stylize } from '../paint/stylize';
import type { BotFace } from './botVariants';
import { FACE_CELLS, faceCell, type BrowMood, type EyeMood, type FaceStyle, type MouthMood } from './faceStyle';

/**
 * Painted faces: high-contrast cartoon eyes with real eyelids, brows and mouths drawn once per face style on a canvas
 * (one cell per expression, each as the character's own mood says), shown on a patch of the head sphere. Switching expression or blinking just moves the texture
 * offset, so it costs nothing per frame. Bold dark outlines and large shapes keep the face readable at 20 m.
 */
const CELL = 256;
const atlases = new Map<string, CanvasTexture>();

type G = CanvasRenderingContext2D;

function ellipse(g: G, x: number, y: number, rx: number, ry: number, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
}

/** Both ends of a lid or brow: `side` is -1 for the viewer's left eye, so "towards the nose" is always -side. */
function drawEye(g: G, st: FaceStyle, m: EyeMood, x: number, y: number, r0: number, side: number) {
  const ink = st.ink ?? '#1b1530';
  const r = r0 * (m.size ?? 1);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = ink;
  const kind = m.kind ?? 'open';
  if (kind === 'rest') {
    // Shut: a curved lash line with a little lash.
    g.lineWidth = r * 0.24;
    g.beginPath();
    g.moveTo(x - r * 0.9, y + r * 0.1);
    g.quadraticCurveTo(x, y + r * 0.75, x + r * 0.9, y + r * 0.1);
    g.stroke();
    g.lineWidth = r * 0.15;
    g.beginPath();
    g.moveTo(x + side * r * 0.85, y + r * 0.18);
    g.lineTo(x + side * r * 1.2, y + r * 0.02);
    g.stroke();
    return;
  }
  if (kind === 'arc') {
    // Shut and smiling.
    g.lineWidth = r * 0.3;
    g.beginPath();
    g.moveTo(x - r * 0.9, y + r * 0.38);
    g.quadraticCurveTo(x, y - r * 1.05, x + r * 0.9, y + r * 0.38);
    g.stroke();
    return;
  }
  if (kind === 'tight') {
    // Squeezed shut with laughter: > <
    g.lineWidth = r * 0.28;
    g.beginPath();
    g.moveTo(x + side * r * 0.75, y - r * 0.62);
    g.lineTo(x - side * r * 0.65, y + r * 0.02);
    g.lineTo(x + side * r * 0.75, y + r * 0.62);
    g.stroke();
    return;
  }
  const ry = r * 1.1;
  g.fillStyle = '#ffffff';
  ellipse(g, x, y, r, ry);
  g.fill();
  if (kind === 'spiral') {
    g.lineWidth = r * 0.14;
    g.stroke();
    g.beginPath();
    for (let a = 0; a < Math.PI * 5.2; a += 0.15) {
      const rr = r * 0.06 + (a / (Math.PI * 5.2)) * r * 0.75;
      const px = x + Math.cos(a * side) * rr;
      const py = y + Math.sin(a * side) * rr;
      if (a === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.lineWidth = r * 0.16;
    g.stroke();
    return;
  }

  const open = m.open ?? 1;
  const slant = m.slant ?? 0;
  const cheek = m.cheek ?? 0;
  const [lx, ly] = m.look ?? [0, 0];
  // The iris sits a little towards the middle, and down with the upper lid, so a half-shut eye still looks at you.
  const big = st.eyes === 'bead' ? 0.86 : st.eyes === 'cat' ? 0.8 : 0.68;
  const ir = r * big * (m.iris ?? 1);
  const ix = x - side * r * 0.08 + lx * (r * 1.12 - ir) * 0.9;
  const iy = y + r * 0.08 + (1 - open) * r * 0.42 - cheek * r * 0.3 + ly * (ry * 1.1 - ir) * 0.8;
  g.save();
  ellipse(g, x, y, r, ry);
  g.clip();
  const grad = g.createRadialGradient(ix, iy + ir * 0.35, ir * 0.1, ix, iy, ir);
  grad.addColorStop(0, lighten(st.iris, 0.45));
  grad.addColorStop(1, st.iris);
  g.fillStyle = grad;
  ellipse(g, ix, iy, ir, ir * 1.08);
  g.fill();
  g.fillStyle = ink;
  const pr = ir * 0.55;
  if (st.eyes === 'cat') ellipse(g, ix, iy, pr * 0.42, ir * 0.82);
  else ellipse(g, ix, iy, pr, pr * 1.06);
  g.fill();
  // Sparkles, under the lids (a lid's shadow never glints).
  g.fillStyle = '#ffffff';
  ellipse(g, ix - ir * 0.38, iy - ir * 0.36, r * 0.2, r * 0.22);
  g.fill();
  ellipse(g, ix + ir * 0.38, iy + ir * 0.44, r * 0.1, r * 0.1);
  g.fill();
  // The upper lid, its edge sloping by `slant`, and a smiling cheek from below.
  const edge = y - ry + 2 * ry * (1 - open);
  const inner = edge + slant * r;
  const outer = edge - slant * r;
  const lidPath = () => {
    g.moveTo(x - side * r * 1.25, inner);
    g.quadraticCurveTo(x, (inner + outer) / 2 - r * 0.16, x + side * r * 1.25, outer);
  };
  if (open < 0.99) {
    g.fillStyle = st.lid;
    g.beginPath();
    lidPath();
    g.lineTo(x + side * r * 1.3, y - ry * 2.4);
    g.lineTo(x - side * r * 1.3, y - ry * 2.4);
    g.closePath();
    g.fill();
    g.lineWidth = r * 0.24;
    g.beginPath();
    lidPath();
    g.stroke();
  }
  if (cheek > 0) {
    const low = y + ry - 2 * ry * cheek;
    g.fillStyle = st.lid;
    g.beginPath();
    g.moveTo(x - r * 1.3, y + ry * 1.3);
    g.lineTo(x - r * 1.3, low + r * 0.34);
    g.quadraticCurveTo(x, low - r * 0.34, x + r * 1.3, low + r * 0.34);
    g.lineTo(x + r * 1.3, y + ry * 1.3);
    g.closePath();
    g.fill();
    g.lineWidth = r * 0.12;
    g.beginPath();
    g.moveTo(x - r * 1.3, low + r * 0.34);
    g.quadraticCurveTo(x, low - r * 0.34, x + r * 1.3, low + r * 0.34);
    g.stroke();
  }
  g.restore();
  g.lineWidth = r * 0.14;
  ellipse(g, x, y, r, ry);
  g.stroke();
}

function drawBrow(g: G, st: FaceStyle, m: BrowMood, x: number, y: number, r: number, side: number) {
  if (!st.brow) return;
  const at = y - r * (0.95 + 0.62 * (m.lift ?? 1));
  const tilt = (m.slant ?? 0) * r * 0.52;
  const arch = (m.arch ?? 1) * r * 0.5;
  g.strokeStyle = st.brow;
  g.lineCap = 'round';
  g.lineWidth = r * 0.34 * (st.browThick ?? 1);
  g.beginPath();
  g.moveTo(x - side * r * 0.85, at + tilt);
  g.quadraticCurveTo(x + side * r * 0.1, at - arch, x + side * r * 0.95, at - tilt);
  g.stroke();
}

const MOUTH_DARK = '#5c1630';
const TONGUE = '#ff7c98';

function drawMouth(g: G, st: FaceStyle, m: MouthMood, x: number, y: number, w0: number) {
  const kind = m.kind;
  if (kind === 'none') return;
  const ink = st.ink ?? '#1b1530';
  const w = w0 * (m.size ?? 1);
  const s = m.side ?? 1;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = ink;
  g.lineWidth = w0 * 0.105;
  const fang = (fx: number, fy: number, k = 1) => {
    if (!m.fang) return;
    g.save();
    g.fillStyle = '#ffffff';
    g.lineWidth = w0 * 0.045;
    g.beginPath();
    g.moveTo(fx - w0 * 0.075 * k, fy - w0 * 0.02);
    g.lineTo(fx + w0 * 0.075 * k, fy - w0 * 0.03);
    g.lineTo(fx + w0 * 0.01, fy + w0 * 0.17 * k);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  };
  /** An open mouth: dark inside, a tongue, teeth along the top (and the bottom). */
  const openMouth = (path: () => void, tongueY: number, teeth: number, low = 0) => {
    g.save();
    path();
    g.fillStyle = MOUTH_DARK;
    g.fill();
    g.clip();
    g.fillStyle = TONGUE;
    ellipse(g, x, tongueY, w * 0.3, w * 0.2);
    g.fill();
    g.fillStyle = '#ffffff';
    if (teeth) g.fillRect(x - w, y - w * 0.3, w * 2, w * 0.3 + teeth);
    if (low) g.fillRect(x - w, low, w * 2, w);
    if (m.gap) {
      g.fillStyle = MOUTH_DARK;
      g.fillRect(x - w * 0.045, y - w * 0.3, w * 0.09, w * 0.3 + teeth + 1);
    }
    g.restore();
    path();
    g.stroke();
  };
  const bowl = (deep: number, lift: number) => () => {
    g.beginPath();
    g.moveTo(x - w * 0.5, y - lift);
    g.quadraticCurveTo(x, y + w * 0.08, x + w * 0.5, y - lift);
    g.bezierCurveTo(x + w * 0.46, y + deep * 0.75, x + w * 0.24, y + deep, x, y + deep);
    g.bezierCurveTo(x - w * 0.24, y + deep, x - w * 0.46, y + deep * 0.75, x - w * 0.5, y - lift);
    g.closePath();
  };
  switch (kind) {
    case 'smile':
      g.beginPath();
      g.moveTo(x - w * 0.45, y);
      g.quadraticCurveTo(x, y + w * 0.42, x + w * 0.45, y);
      g.stroke();
      return;
    case 'smirk':
      // One corner up, with a dimple.
      g.beginPath();
      g.moveTo(x - s * w * 0.4, y + w * 0.1);
      g.quadraticCurveTo(x + s * w * 0.12, y + w * 0.3, x + s * w * 0.48, y - w * 0.12);
      g.stroke();
      g.beginPath();
      g.moveTo(x + s * w * 0.4, y - w * 0.2);
      g.quadraticCurveTo(x + s * w * 0.55, y - w * 0.14, x + s * w * 0.56, y + w * 0.0);
      g.stroke();
      fang(x + s * w * 0.24, y + w * 0.12);
      return;
    case 'cat':
      // A little "w", one corner higher.
      g.beginPath();
      g.moveTo(x - s * w * 0.42, y + w * 0.02);
      g.quadraticCurveTo(x - s * w * 0.21, y + w * 0.24, x, y + w * 0.02);
      g.quadraticCurveTo(x + s * w * 0.24, y + w * 0.26, x + s * w * 0.5, y - w * 0.12);
      g.stroke();
      fang(x + s * w * 0.24, y + w * 0.13);
      return;
    case 'grin':
      openMouth(bowl(w * 0.5, w * 0.06), y + w * 0.47, w * 0.13);
      return;
    case 'laugh':
      openMouth(bowl(w * 0.72, w * 0.1), y + w * 0.62, w * 0.12);
      fang(x - w * 0.27, y + w * 0.02, 1.1);
      fang(x + w * 0.27, y + w * 0.02, 1.1);
      return;
    case 'roar':
      openMouth(() => {
        g.beginPath();
        g.moveTo(x - w * 0.34, y - w * 0.12);
        g.quadraticCurveTo(x, y - w * 0.22, x + w * 0.34, y - w * 0.12);
        g.quadraticCurveTo(x + w * 0.56, y + w * 0.3, x + w * 0.42, y + w * 0.52);
        g.quadraticCurveTo(x, y + w * 0.62, x - w * 0.42, y + w * 0.52);
        g.quadraticCurveTo(x - w * 0.56, y + w * 0.3, x - w * 0.34, y - w * 0.12);
        g.closePath();
      }, y + w * 0.38, w * 0.02, y + w * 0.48);
      return;
    case 'grit': {
      const box = () => {
        g.beginPath();
        // (Corners rounded by the line's own joins: roundRect is missing on iOS 15.)
        g.rect(x - w * 0.42, y - w * 0.06, w * 0.84, w * 0.3);
      };
      g.fillStyle = '#ffffff';
      box();
      g.fill();
      g.save();
      g.lineWidth = w0 * 0.05;
      g.beginPath();
      for (const k of [-0.21, 0, 0.21]) {
        g.moveTo(x + k * w, y - w * 0.05);
        g.lineTo(x + k * w, y + w * 0.23);
      }
      g.moveTo(x - w * 0.4, y + w * 0.09);
      g.lineTo(x + w * 0.4, y + w * 0.09);
      g.stroke();
      g.restore();
      box();
      g.stroke();
      return;
    }
    case 'hmph':
      g.beginPath();
      g.moveTo(x - w * 0.36, y + w * 0.2);
      g.quadraticCurveTo(x, y - w * 0.12, x + w * 0.36, y + w * 0.2);
      g.stroke();
      return;
    case 'tongue':
      // The tongue out at one corner of a closed smile.
      g.beginPath();
      g.ellipse(x + s * w * 0.22, y + w * 0.24, w * 0.15, w * 0.2, -s * 0.3, 0, Math.PI * 2);
      g.fillStyle = TONGUE;
      g.fill();
      g.stroke();
      g.fillRect(x + s * w * 0.22 - w * 0.13, y + w * 0.02, w * 0.26, w * 0.12);
      g.beginPath();
      g.moveTo(x - w * 0.46, y - w * 0.04);
      g.quadraticCurveTo(x, y + w * 0.3, x + w * 0.46, y - w * 0.04);
      g.stroke();
      return;
    case 'puff':
      // Cheeks full of air, a tiny mouth between them.
      g.fillStyle = st.blush ?? '#ff9fb2';
      g.save();
      g.globalAlpha = 0.5;
      for (const k of [-1, 1]) {
        ellipse(g, x + k * w * 0.62, y + w * 0.05, w * 0.32, w * 0.28);
        g.fill();
      }
      g.restore();
      g.beginPath();
      g.moveTo(x - w * 0.12, y + w * 0.06);
      g.quadraticCurveTo(x, y + w * 0.16, x + w * 0.12, y + w * 0.06);
      g.stroke();
      g.lineWidth = w0 * 0.06;
      for (const k of [-1, 1]) {
        g.beginPath();
        g.arc(x + k * w * 0.5, y + w * 0.06, w * 0.3, k > 0 ? -0.9 : Math.PI - 0.5, k > 0 ? 0.5 : Math.PI + 0.9);
        g.stroke();
      }
      return;
    case 'wobble':
      g.beginPath();
      g.moveTo(x - w * 0.5, y + w * 0.05);
      for (let i = 1; i <= 8; i++) g.lineTo(x - w * 0.5 + (i / 8) * w, y + w * 0.05 + (i % 2 ? -1 : 1) * w * 0.1);
      g.stroke();
      return;
    default: {
      // oh, yawn: round, or tall.
      const [rx, ry] = kind === 'yawn' ? [w * 0.25, w * 0.34] : [w * 0.2, w * 0.25];
      g.fillStyle = MOUTH_DARK;
      ellipse(g, x, y + w * 0.1, rx, ry);
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = TONGUE;
      ellipse(g, x, y + w * 0.1 + ry * 0.75, rx * 0.8, ry * 0.5);
      g.fill();
      g.restore();
      ellipse(g, x, y + w * 0.1, rx, ry);
      g.stroke();
    }
  }
}

function lighten(hex: string, k: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * k);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

/** The atlas for a face style: one transparent cell per expression. `aspect` = patch width / height (angles). */
export function faceAtlas(style: FaceStyle, aspect: number): CanvasTexture {
  const key = JSON.stringify(style) + aspect.toFixed(3);
  const hit = atlases.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * FACE_CELLS.length;
  canvas.height = CELL;
  const g = canvas.getContext('2d')!;
  const gap = (style.gap ?? 0.2) * CELL;
  const r = (style.size ?? 0.13) * CELL;
  FACE_CELLS.forEach((cell, i) => {
    const mood = style.moods[cell];
    g.save();
    g.translate(i * CELL, 0);
    g.beginPath();
    g.rect(0, 0, CELL, CELL);
    g.clip();
    // Uniform drawing space: canvas y is squashed so circles stay round on the head.
    g.scale(1, aspect);
    const cx = CELL / 2;
    const ey = ((style.y ?? 0.45) * CELL) / aspect;
    const my = ((style.mouthY ?? 0.72) * CELL) / aspect;
    if (style.muzzle) {
      g.fillStyle = style.muzzle;
      const mw = (style.mouthW ?? 0.36) * CELL;
      for (const s of [-1, 1]) {
        ellipse(g, cx + s * mw * 0.32, my + mw * 0.02, mw * 0.42, mw * 0.34);
        g.fill();
      }
    }
    if (style.freckles) {
      g.fillStyle = style.freckles;
      for (const s of [-1, 1])
        for (const [dx, dy] of [[0.3, 1.25], [0.75, 1.15], [0.55, 1.55], [1.0, 1.45]]) {
          ellipse(g, cx + s * (gap + r * (dx - 0.4)), ey + r * dy, r * 0.09, r * 0.09);
          g.fill();
        }
    }
    if (style.blush) {
      g.fillStyle = style.blush;
      g.globalAlpha = 0.55;
      for (const s of [-1, 1]) {
        ellipse(g, cx + s * (gap + r * 0.55), ey + r * 1.45, r * 0.62, r * 0.36);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    for (const s of [-1, 1]) {
      drawEye(g, style, (s > 0 && mood.right) || mood.eyes, cx + s * gap, ey, r, s);
      drawBrow(g, style, (s > 0 && mood.rightBrow) || mood.brows, cx + s * gap, ey, r, s);
    }
    drawMouth(g, style, mood.mouth, cx, my, (style.mouthW ?? 0.36) * CELL);
    g.restore();
  });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  atlases.set(key, tex);
  return tex;
}

/** A face's material (its own texture copy, so each character's expression is its own). */
export function faceMaterial(style: FaceStyle, aspect: number): { material: MeshStandardMaterial; map: Texture } {
  const map = faceAtlas(style, aspect).clone();
  map.repeat.set(1 / FACE_CELLS.length, 1);
  const material = stylize(
    new MeshStandardMaterial({ map, transparent: true, alphaTest: 0.05, roughness: 0.32, metalness: 0, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }),
    { rimColor: '#ffe6c4', rimStrength: 0.3, rimPower: 2.6 },
  );
  return { material, map };
}

/** Shows an expression (or a blink) on a painted face or a screen (both have the same cells). */
export function showFaceCell(map: Texture, face: BotFace, blinking: boolean): void {
  map.offset.x = FACE_CELLS.indexOf(faceCell(face, blinking)) / FACE_CELLS.length;
}
