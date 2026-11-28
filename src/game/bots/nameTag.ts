import { CanvasTexture, SRGBColorSpace } from 'three';

/** A floating name tag: the bot's name in its team colour on a dark rounded label. */
export function nameTagTexture(name: string, color: string): { texture: CanvasTexture; aspect: number } {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  const font = 'bold 44px "Trebuchet MS", "Segoe UI Rounded", system-ui, sans-serif';
  g.font = font;
  const w = Math.ceil(g.measureText(name).width) + 48;
  canvas.width = w;
  canvas.height = 72;
  g.font = font;
  const r = 30;
  g.fillStyle = 'rgba(20, 16, 40, 0.72)';
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.beginPath();
  g.roundRect(4, 4, w - 8, 64, r);
  g.fill();
  g.stroke();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, w / 2, 38);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { texture, aspect: w / 72 };
}
