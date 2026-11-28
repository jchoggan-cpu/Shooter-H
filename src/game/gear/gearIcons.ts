import { GEAR_DEFS, type GearId } from './gearDefs';

/**
 * Gear icons, drawn on a canvas (no image files): a round badge in the item's colour with a simple white symbol.
 * One atlas (4 × 2 cells) serves the floating badges over pickups (one instanced draw for all of them) and each
 * icon is also available as a data URL for the HUD card.
 */

export const ICON_ORDER: readonly GearId[] = ['splatShot', 'bloopPump', 'rapidSplatter', 'hoseSprayer', 'longDrip', 'waterBalloons', 'splatMine', 'popShield'];
export const ICON_COLS = 4;
export const ICON_ROWS = 2;
const CELL = 128;

/** Atlas cell of an icon (column, row), counted from the top left. */
export const iconCell = (id: GearId): [number, number] => {
  const k = Math.max(0, ICON_ORDER.indexOf(id));
  return [k % ICON_COLS, Math.floor(k / ICON_COLS)];
};

type Ctx = CanvasRenderingContext2D;

function symbol(c: Ctx, id: GearId) {
  c.fillStyle = '#ffffff';
  c.strokeStyle = '#ffffff';
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.lineWidth = 7;
  const dot = (x: number, y: number, r: number) => {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };
  switch (id) {
    case 'splatShot': {
      // A paintball with a splash star behind it.
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        dot(64 + Math.cos(a) * 26, 64 + Math.sin(a) * 26, 7);
      }
      dot(64, 64, 22);
      break;
    }
    case 'bloopPump': {
      // A fan of blobs spreading out to the right from a bell on the left.
      c.beginPath();
      c.moveTo(26, 50);
      c.lineTo(44, 58);
      c.lineTo(44, 70);
      c.lineTo(26, 78);
      c.closePath();
      c.fill();
      for (const [x, y, r] of [
        [70, 64, 9],
        [86, 44, 8],
        [86, 84, 8],
        [102, 30, 7],
        [104, 64, 8],
        [102, 98, 7],
      ])
        dot(x, y, r);
      break;
    }
    case 'rapidSplatter': {
      // Six barrels in a spinning ring with speed swooshes.
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        dot(64 + Math.cos(a) * 24, 64 + Math.sin(a) * 24, 9);
      }
      c.beginPath();
      c.arc(64, 64, 40, -0.6, 0.6);
      c.stroke();
      c.beginPath();
      c.arc(64, 64, 40, Math.PI - 0.6, Math.PI + 0.6);
      c.stroke();
      break;
    }
    case 'hoseSprayer': {
      // Three wavy streams.
      for (const y of [44, 64, 84]) {
        c.beginPath();
        c.moveTo(24, y);
        c.bezierCurveTo(44, y - 14, 64, y + 14, 84, y);
        c.stroke();
        dot(98, y, 6);
      }
      break;
    }
    case 'longDrip': {
      // A drop inside a spyglass ring.
      c.beginPath();
      c.arc(64, 64, 36, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.moveTo(64, 38);
      c.bezierCurveTo(78, 58, 82, 66, 82, 74);
      c.arc(64, 74, 18, 0, Math.PI);
      c.bezierCurveTo(46, 66, 50, 58, 64, 38);
      c.fill();
      break;
    }
    case 'waterBalloons': {
      // A balloon with its knot and string.
      c.beginPath();
      c.ellipse(64, 54, 26, 31, 0, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.moveTo(58, 88);
      c.lineTo(70, 88);
      c.lineTo(64, 80);
      c.fill();
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(64, 90);
      c.bezierCurveTo(54, 100, 74, 106, 62, 116);
      c.stroke();
      break;
    }
    case 'splatMine': {
      // A dome with a blinking light and splash dots.
      c.beginPath();
      c.arc(64, 78, 30, Math.PI, 0);
      c.closePath();
      c.fill();
      c.fillRect(28, 76, 72, 10);
      c.fillStyle = '#ff3355';
      dot(64, 58, 8);
      c.fillStyle = '#ffffff';
      for (const [x, y] of [
        [28, 40],
        [100, 40],
        [64, 22],
      ])
        dot(x, y, 6);
      break;
    }
    case 'popShield': {
      // An open umbrella.
      c.beginPath();
      c.moveTo(22, 64);
      c.quadraticCurveTo(64, 10, 106, 64);
      for (let k = 3; k >= 0; k--) c.quadraticCurveTo(22 + (k + 0.5) * 21, 54, 22 + k * 21, 64);
      c.fill();
      c.beginPath();
      c.moveTo(64, 60);
      c.lineTo(64, 98);
      c.arc(56, 98, 8, 0, Math.PI);
      c.stroke();
      break;
    }
  }
}

function drawIcon(c: Ctx, id: GearId, x: number, y: number) {
  c.save();
  c.translate(x, y);
  const color = GEAR_DEFS[id].color;
  c.fillStyle = 'rgba(0,0,0,0.25)';
  c.beginPath();
  c.arc(64, 68, 58, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = color;
  c.beginPath();
  c.arc(64, 62, 58, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 6;
  c.strokeStyle = '#ffffff';
  c.stroke();
  symbol(c, id);
  c.restore();
}

let atlas: HTMLCanvasElement | null = null;

/** The icon atlas canvas (made once). */
export function gearIconAtlas(): HTMLCanvasElement {
  if (atlas) return atlas;
  atlas = document.createElement('canvas');
  atlas.width = CELL * ICON_COLS;
  atlas.height = CELL * ICON_ROWS;
  const c = atlas.getContext('2d')!;
  for (const id of ICON_ORDER) {
    const [col, row] = iconCell(id);
    drawIcon(c, id, col * CELL, row * CELL);
  }
  return atlas;
}

const urls = new Map<GearId, string>();

/** One icon as a data URL, for the HUD (made once per icon). */
export function gearIconUrl(id: GearId): string {
  let u = urls.get(id);
  if (u) return u;
  if (typeof document === 'undefined') return '';
  const cv = document.createElement('canvas');
  cv.width = cv.height = CELL;
  drawIcon(cv.getContext('2d')!, id, 0, 0);
  u = cv.toDataURL('image/png');
  urls.set(id, u);
  return u;
}
