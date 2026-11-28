import {
  AdditiveBlending,
  CanvasTexture,
  CapsuleGeometry,
  CylinderGeometry,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterialParameters,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TEAM_COLORS } from '../../config/constants';
import { makeSplatAtlas, SPLAT_VARIANTS, stylize } from '../paint/stylize';
import type { TeamId } from '../match/teams';

/**
 * Shared geometry and materials for every paint-bot (one set per match): built from primitives in the style of the
 * Step 1 practice buddy (rounded body, goggles, a smile), tinted in the team colour, holding a chunky toy blaster
 * (bright yellow body, a round hopper of team paint on top, an orange safety tip; nothing like a real gun).
 */
export interface BotKit {
  geo: Record<'body' | 'head' | 'lens' | 'strap' | 'smile' | 'arm' | 'foot' | 'blaster' | 'barrel' | 'tip' | 'hopper' | 'bubble', BufferGeometry> & {
    blobs: BufferGeometry[];
  };
  team: Record<TeamId, { body: Material; hopper: Material; paint: Material; bubble: Material }>;
  mat: Record<'head' | 'lens' | 'strap' | 'smile' | 'foot' | 'blaster' | 'tip', Material>;
  dispose: () => void;
}

export function makeBotKit(): BotKit {
  const opts = { rimColor: '#ffe6b8', rimStrength: 0.5, rimPower: 2.5 };
  const mat = (color: string, roughness = 0.55, extra: MeshStandardMaterialParameters = {}) =>
    stylize(new MeshStandardMaterial({ color, roughness, ...extra }), opts);
  const atlas = makeSplatAtlas(256);
  const blobs = Array.from({ length: SPLAT_VARIANTS }, (_, v) => {
    const g = new PlaneGeometry(1, 1);
    const uv = g.getAttribute('uv');
    const ox = (v % 2) * 0.5;
    const oy = Math.floor(v / 2) * 0.5;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + ox, uv.getY(i) * 0.5 + oy);
    return g;
  });
  const teamSet = (team: TeamId) => {
    const color = TEAM_COLORS[team];
    return {
      body: mat(color, 0.5),
      hopper: mat(color, 0.15, { emissive: color, emissiveIntensity: 0.2 }),
      paint: new MeshStandardMaterial({
        color,
        map: atlas,
        roughness: 0.18,
        alphaTest: 0.5,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      }),
      // Spawn shield: a soft glowing soap bubble.
      bubble: new MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.6,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: AdditiveBlending,
        roughness: 0.1,
      }),
    };
  };
  const geo = {
    body: new CapsuleGeometry(0.3, 0.55, 8, 18),
    head: new SphereGeometry(0.25, 20, 14),
    lens: new CylinderGeometry(0.075, 0.075, 0.05, 16),
    strap: new TorusGeometry(0.245, 0.022, 6, 28),
    smile: new TorusGeometry(0.09, 0.016, 6, 14, Math.PI),
    arm: new CapsuleGeometry(0.07, 0.28, 4, 8),
    foot: new SphereGeometry(0.12, 12, 8),
    blaster: new RoundedBoxGeometry(0.13, 0.14, 0.36, 2, 0.045),
    barrel: new CylinderGeometry(0.035, 0.04, 0.18, 12),
    tip: new CylinderGeometry(0.046, 0.046, 0.05, 12),
    hopper: new SphereGeometry(0.085, 14, 10),
    bubble: new SphereGeometry(1, 24, 16),
    blobs,
  };
  const kit: BotKit = {
    geo,
    team: { pink: teamSet('pink'), teal: teamSet('teal') },
    mat: {
      head: mat('#fff0d8', 0.5),
      lens: mat('#59d0ff', 0.08, { metalness: 0.2, envMapIntensity: 1.5 }),
      strap: mat('#3b3f5c', 0.6),
      smile: mat('#3b2a2a', 0.6),
      foot: mat('#3b3f5c', 0.7),
      blaster: mat('#ffcc33', 0.4),
      tip: mat('#ff7a1a', 0.5, { emissive: '#ff5a00', emissiveIntensity: 0.15 }),
    },
    dispose: () => {
      Object.values(geo).flat().forEach((g) => g.dispose());
      Object.values(kit.mat).forEach((m) => m.dispose());
      for (const t of Object.values(kit.team)) Object.values(t).forEach((m) => m.dispose());
      atlas.dispose();
    },
  };
  return kit;
}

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
