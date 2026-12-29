import { MINIMAP } from '../../config/constants';
import type { Baked } from './paint';
import { toMapX, toMapY, triangleAngle } from './miniMapView';

/** One dot as drawn: px from the middle, its colour, and whether it is on a level above (1) or below (-1) the player's. */
export interface MapDot {
  index: number;
  x: number;
  y: number;
  color: string;
  level: number;
  pinned: boolean;
  /** Opponents in team modes: a diamond, so the two sides differ by more than colour. */
  diamond: boolean;
}
/** Capture the Flag: a home pad. */
export interface MapPad {
  x: number;
  y: number;
  color: string;
  level: number;
}
export interface MapFrame {
  /** Side of the map in CSS px, and drawn pixels per CSS px. */
  size: number;
  dpr: number;
  pxPerM: number;
  x: number;
  z: number;
  yaw: number;
  color: string;
  dots: MapDot[];
  dotCount: number;
  pads: MapPad[];
}

const DARK = 'rgba(20, 12, 40, 0.85)';

/** Draws one frame of the mini-map: the baked level slid under the player, pads, dots, and the triangle in the middle. */
export function drawMiniMap(c: CanvasRenderingContext2D, baked: Baked, f: MapFrame): void {
  const { size, dpr } = f;
  const mid = size / 2;
  const k = Math.max(size / 150, MINIMAP.minMark);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#1b1430';
  c.fillRect(0, 0, size, size);
  // Whole device pixels: the picture stays as sharp as it was painted.
  const side = (baked.canvas.width / baked.pxPerM) * f.pxPerM;
  const at = (v: number) => Math.round(v * dpr) / dpr;
  c.drawImage(baked.canvas, at(mid + toMapX(baked.origin, f.x, f.pxPerM)), at(mid + toMapY(baked.origin, f.z, f.pxPerM)), side, side);
  c.lineJoin = 'round';

  for (const p of f.pads) {
    const r = (p.level ? 4 : 5.5) * k;
    c.globalAlpha = p.level ? 0.6 : 1;
    // A little flag on a pole, in the team's colour.
    c.beginPath();
    c.arc(mid + p.x, mid + p.y, r * 1.25, 0, Math.PI * 2);
    c.fillStyle = DARK;
    c.fill();
    c.strokeStyle = p.color;
    c.lineWidth = 1.6 * k;
    c.stroke();
    c.beginPath();
    c.moveTo(mid + p.x - r * 0.45, mid + p.y + r * 0.75);
    c.lineTo(mid + p.x - r * 0.45, mid + p.y - r * 0.75);
    c.lineTo(mid + p.x + r * 0.75, mid + p.y - r * 0.25);
    c.lineTo(mid + p.x - r * 0.45, mid + p.y + r * 0.2);
    c.strokeStyle = '#fff';
    c.lineWidth = 1.2 * k;
    c.stroke();
    c.fillStyle = p.color;
    c.fill();
  }
  c.globalAlpha = 1;

  for (let i = 0; i < f.dotCount; i++) {
    const d = f.dots[i];
    const r = (d.pinned ? MINIMAP.dotRim : d.level ? MINIMAP.dotFar : MINIMAP.dot) * k;
    const x = mid + d.x;
    const y = mid + d.y;
    c.globalAlpha = d.level ? 0.75 : 1;
    c.beginPath();
    if (d.diamond) {
      const e = r * 1.22;
      c.moveTo(x, y - e);
      c.lineTo(x + e, y);
      c.lineTo(x, y + e);
      c.lineTo(x - e, y);
      c.closePath();
    } else c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = d.color;
    c.strokeStyle = DARK;
    c.lineWidth = 3.6 * k;
    c.stroke();
    c.strokeStyle = '#fff';
    c.lineWidth = 1.8 * k;
    c.stroke();
    c.fill();
    if (d.level) {
      // Upstairs: an arrow over the dot; downstairs: under it.
      const s = -d.level;
      const y0 = y + s * (r + 6.4 * k);
      const y1 = y + s * (r + 2.4 * k);
      c.beginPath();
      c.moveTo(x, y0);
      c.lineTo(x - 3.6 * k, y1);
      c.lineTo(x + 3.6 * k, y1);
      c.closePath();
      c.strokeStyle = DARK;
      c.lineWidth = 2.2 * k;
      c.stroke();
      c.fillStyle = '#fff';
      c.fill();
    }
  }
  c.globalAlpha = 1;

  const t = MINIMAP.triangle * k;
  c.save();
  c.translate(mid, mid);
  c.rotate(triangleAngle(f.yaw));
  c.beginPath();
  c.moveTo(0, -t);
  c.lineTo(t * 0.74, t * 0.72);
  c.lineTo(-t * 0.74, t * 0.72);
  c.closePath();
  c.strokeStyle = DARK;
  c.lineWidth = 5.4 * k;
  c.stroke();
  c.strokeStyle = '#fff';
  c.lineWidth = 3 * k;
  c.stroke();
  c.fillStyle = f.color;
  c.fill();
  c.restore();
}
