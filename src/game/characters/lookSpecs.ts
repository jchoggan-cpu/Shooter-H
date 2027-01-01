import type { BotVariant } from './botVariants';
import type { CharacterId } from './characters';
import type { LookContext, LookSpec, Proportions } from './looks';
import type { Shapes } from './shapes';
import type { Spot } from './bodySurface';
import type { Region } from './characterKit';
import type { Surface } from './surfaces';
import { MOODS } from './personalities';
import { HELD_OFFSET, worldGearGeometry } from '../gear/gearModels';

/**
 * The looks: original chunky toy characters on the shared rig (big heads, mitten hands, big boots, short thick limbs,
 * layered costumes), inspired by (not copied from) the owner's reference sheets. Shapes are placed in rig space:
 * metres at model scale 1, feet at y 0, facing +z, the character's left is +x. Accessories are placed relative to
 * bone positions (`c.bone`) in the look's own proportions, so changing proportions keeps everything attached.
 */

type V3 = readonly [number, number, number];
const PI = Math.PI;
const SIDES = [1, -1] as const;

/** The stocky toy build every character starts from (short legs and torso, thick limbs, a wide chest). */
const CHUNKY: Proportions = { legs: 0.72, arms: 0.8, torso: 0.82, neck: 0.55, armThick: 1.35, legThick: 1.4, chest: 1.22, hips: 1.15 };

const add = (a: V3, x: number, y: number, z: number): V3 => [a[0] + x, a[1] + y, a[2] + z];

/** Where the big head's centre goes: above the head bone by `lift` of its radius. */
function headCenter(c: LookContext, r: number, lift = 0.62, forward = 0.02): V3 {
  const hb = c.bone('head');
  return [0, hb[1] + r * lift, hb[2] + forward];
}

/** The body's outline in the plane of `u` and `v` round `center`: what a belt, a sock or an arm band runs along. */
function ring(c: LookContext, center: V3, regions: Region[], u: V3 = [0, 0, 1], v: V3 = [1, 0, 0], n = 26, side?: number): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * PI * 2;
    const [a, b] = [Math.cos(t), Math.sin(t)];
    const s = c.skin(center, [u[0] * a + v[0] * b, u[1] * a + v[1] * b, u[2] * a + v[2] * b], regions, side);
    if (s) out.push(s);
  }
  return out;
}

/** A band round each knee, over the seam between thigh and shin (a hem, a gaiter), with an optional row of stitching. */
function kneeBands(c: LookContext, of: Surface, color: string, width: number, thick: number, stitch?: string): void {
  for (const [bone, side] of [['shinL', 1], ['shinR', -1]] as const) {
    const loop = ring(c, add(c.bone(bone), 0, 0.005, 0), ['shin', 'thigh'], undefined, undefined, 22, side);
    c.worn((s) => {
      s.as(of).strap(loop, width, thick, color, true);
      if (stitch) s.as('cloth').strap(loop, 0.007, thick + 0.003, stitch, true);
    }, { limb: side });
  }
}

/** The waist at height `y`, and where on it something at `angle` (0 = the front, towards its left) sits. */
const waist = (c: LookContext, y: number) => ring(c, [0, y, c.bone('hips')[2]], ['belly', 'thigh', 'torso']);
const TORSO: Region[] = ['torso', 'belly'];
/** The front of the body at (x, y): what badges, buckles and panels sit on. */
const front = (c: LookContext, x: number, y: number): Spot => c.skin([x, y, c.bone('spine2')[2]], [0, 0, 1], TORSO) ?? { p: [x, y, 0.2], n: [0, 0, 1] };
/** The waist straight out at `angle` from the front. */
const hip = (c: LookContext, angle: number, y: number): Spot => c.skin([0, y, c.bone('hips')[2]], [Math.sin(angle), 0, Math.cos(angle)], ['belly', 'thigh', 'torso']) ?? { p: [0, y, 0.2], n: [0, 0, 1] };
/** A spot moved `d` off the surface. */
const off = (s: Spot, d: number): V3 => [s.p[0] + s.n[0] * d, s.p[1] + s.n[1] * d, s.p[2] + s.n[2] * d];

/** Down the back, over the shoulder and down the front at `x`, both ends at height `y` (tucked in a belt). */
function overShoulder(c: LookContext, x: number, y: number, n = 30): Spot[] {
  const mid: V3 = [x, c.bone('spine3')[1] - 0.06, c.bone('spine2')[2]];
  const reach = Math.atan2(mid[1] - y, 0.2);
  const out: Spot[] = [];
  for (let i = 0; i < n; i++) {
    const t = -reach + (i / (n - 1)) * (PI + 2 * reach);
    const s = c.skin(mid, [0, Math.sin(t), Math.cos(t)], TORSO);
    if (s && s.p[1] >= y - 0.02) out.push(s);
  }
  return out;
}
const shift = (spots: Spot[], dx: number): Spot[] => spots.map((s) => ({ p: [s.p[0] + dx, s.p[1], s.p[2]] as V3, n: s.n }));

/** Round mittens over the hands (with a thumb), an optional cuff, and optional paw beans. */
function mittens(c: LookContext, color: string, opts: { cuff?: string; size?: number; beans?: string; thumb?: string; of?: Surface; fur?: number; cuffOf?: Surface; claws?: string; seam?: string } = {}) {
  const r = opts.size ?? 0.085;
  for (const side of SIDES) {
    const bone = side > 0 ? 'handL' : 'handR';
    const h = c.bone(bone);
    c.part(bone, (s) => {
      s.as(opts.of ?? 'cloth', opts.fur);
      s.sphere(r, color, { at: add(h, side * r * 0.85, -r * 0.05, 0), scale: [1.25, 0.95, 1.1] });
      s.sphere(r * 0.45, opts.thumb ?? color, { at: add(h, side * r * 0.35, r * 0.05, r * 0.85) });
      s.as('plastic');
      // Claws at the fingertips, or a raised seam round the glove.
      if (opts.claws) for (const dz of [-0.55, 0, 0.55]) s.cone(r * 0.14, r * 0.42, opts.claws, { at: add(h, side * r * 2.08, -r * 0.12, dz * r), rot: [0, 0, -side * 1.75] }, 6);
      if (opts.seam) s.torus(r * 1.0, r * 0.07, opts.seam, { at: add(h, side * r * 0.85, -r * 0.05, 0), rot: [PI / 2, 0, 0], scale: [1.27, 1.12, 1] }, PI * 2, [5, 22]);
      s.as(opts.cuffOf ?? 'knit');
      if (opts.cuff) s.torus(r * 0.75, r * 0.28, opts.cuff, { at: add(h, side * r * 0.05, 0, 0), rot: [0, PI / 2, 0] }, PI * 2, [8, 18]);
      if (opts.beans) {
        s.as('skin');
        s.sphere(r * 0.38, opts.beans, { at: add(h, side * r * 1.0, -r * 0.82, 0), scale: [1.2, 0.4, 1] });
        for (const dz of [-0.55, 0, 0.55]) s.sphere(r * 0.17, opts.beans, { at: add(h, side * r * 1.75, -r * 0.6, dz * r), scale: [1, 0.5, 1] });
      }
    });
  }
}

/** Chunky boots (or sneakers) round the feet: a rounded upper, a thick sole, an optional toe cap and laces. */
function boots(c: LookContext, color: string, opts: { sole?: string; toe?: string; lace?: string; height?: number; width?: number; length?: number; cuff?: string; of?: Surface; toeOf?: Surface; cuffOf?: Surface; cuffFur?: number; bolts?: string } = {}) {
  const h = opts.height ?? 0.17;
  const w = opts.width ?? 0.2;
  const l = opts.length ?? 0.34;
  for (const side of SIDES) {
    const bone = side > 0 ? 'footL' : 'footR';
    const f = c.bone(bone);
    const x = f[0];
    c.part(bone, (s) => {
      s.as(opts.of ?? 'leather').box(w, h, l, 0.07, color, { at: [x, h / 2 + 0.035, f[2] + 0.05] });
      // A back tab, a welt above the sole and a treaded sole.
      s.box(0.05, h * 0.55, 0.03, 0.012, opts.sole ?? '#ffffff', { at: [x, h * 0.75, f[2] + 0.05 - l * 0.5] });
      s.as('rubber');
      for (const k of [-0.36, -0.12, 0.12, 0.36]) s.box(w + 0.034, 0.026, l * 0.11, 0.008, opts.sole ?? '#ffffff', { at: [x, 0.017, f[2] + 0.05 + k * l] });
      s.box(w + 0.025, 0.06, l + 0.03, 0.025, opts.sole ?? '#ffffff', { at: [x, 0.03, f[2] + 0.05] });
      s.as(opts.toeOf ?? 'rubber');
      if (opts.toe) s.sphere(w * 0.52, opts.toe, { at: [x, 0.075, f[2] + 0.05 + l * 0.32], scale: [1, 0.62, 0.9] });
      s.as('cloth');
      if (opts.lace) for (const k of [0, 1, 2]) s.capsule(0.012, w * 0.35, opts.lace, { at: [x, h + 0.037 - k * k * 0.003, f[2] + 0.1 + k * 0.03], rot: [0, 0, PI / 2] });
      s.as('bare');
      if (opts.bolts) for (const k of [-0.28, 0, 0.28]) for (const e of SIDES) s.sphere(0.014, opts.bolts, { at: [x + e * w * 0.5, 0.075, f[2] + 0.05 + k * l] }, [7, 5]);
      s.as(opts.cuffOf ?? 'knit', opts.cuffFur);
      if (opts.cuff) s.torus(w * 0.48, 0.03, opts.cuff, { at: [x, h + 0.03, f[2] + 0.03], rot: [PI / 2, 0, 0], scale: [1, 1.2, 1] }, PI * 2, [6, 18]);
    });
  }
}

/** The chunky toy blaster every character holds (barrel along +z): yellow body, team-paint hopper, orange tip. */
export function blasterShapes(s: Shapes, paint: string) {
  // Step 2.6: the Paint Popper toy (gearModels.ts), its hopper in the team's paint, shifted so its muzzle sits at
  // BLASTER_MUZZLE like the Step 2 blaster's did.
  s.addColored(worldGearGeometry('splatShot', paint), { at: HELD_OFFSET });
}

export const CHARACTER_LOOKS: Record<CharacterId, LookSpec> = {
  whiskers: {
    id: 'whiskers',
    palette: {
      head: '#ffa94d',
      torso: '#7b5cff',
      belly: '#7b5cff',
      upperArm: '#7b5cff',
      forearm: '#7b5cff',
      hand: '#fff1dc',
      thigh: '#14c9b0',
      shin: '#fff1dc',
      foot: '#ffffff',
    },
    surfaces: { torso: 'wool', belly: 'wool', upperArm: 'wool', forearm: 'wool', thigh: 'denim', shin: 'fur' },
    fur: 0.012,
    hidden: ['hand', 'foot'],
    body: { ...CHUNKY, chest: 1.26 },
    inflate: { torso: 0.035, belly: 0.04, upperArm: 0.03, forearm: 0.035, thigh: 0.03 },
    scales: { handL: 1.25, handR: 1.25, footL: 1.5, footR: 1.5, head: 0.5 },
    build(c) {
      const R = 0.33;
      const H = headCenter(c, R);
      const n = c.bone('neck');
      c.head(H, R);
      c.part('head', (s) => {
        s.as('tabby', 0.026).sphere(R, '#ffa94d', { at: H, scale: [1.1, 0.95, 1] }, [36, 26]);
        // A pale chin and cheek ruff.
        s.as('fur', 0.03);
        for (const side of SIDES) for (const k of [0, 1, 2]) s.cone(0.05 - k * 0.006, 0.13, k ? '#ffe2bd' : '#fff1dc', { at: [side * R * (0.86 - k * 0.2), H[1] - R * (0.62 + k * 0.14), H[2] + R * 0.18], rot: [-0.3, 0, -side * (2.45 + k * 0.2)] }, 9);
        s.as('fur', 0.018);
        // Tabby stripes on the forehead and cheeks, a pink nose, fluffy cheek tufts.
        for (const x of [-0.09, 0, 0.09]) s.capsule(0.022, 0.08, '#e0701c', { at: [x, H[1] + R * 0.72, H[2] + R * 0.6], rot: [-0.85, 0, x * 2.5] });
        for (const side of SIDES) {
          s.capsule(0.018, 0.07, '#e0701c', { at: [side * R * 1.0, H[1] + R * 0.1, H[2] + R * 0.25], rot: [0, 0, PI / 2] });
          s.cone(0.07, 0.13, '#ffa94d', { at: [side * R * 1.08, H[1] - R * 0.3, H[2] + R * 0.1], rot: [0, 0, -side * 2.0] });
        }
        s.as('skin').sphere(0.04, '#ff6f91', { at: [0, H[1] - R * 0.08, H[2] + R * 0.95], scale: [1.35, 0.85, 0.8] });
        s.as('plastic');
        for (const side of SIDES)
          for (const k of [-1, 0, 1])
            s.cone(0.006, 0.26, '#ffffff', { at: [side * R * 0.92, H[1] - R * 0.18 + k * 0.03, H[2] + R * 0.72], rot: [0, side * 0.35, -side * (PI / 2 - k * 0.16)] }, 5);
      });
      c.face('head', H, R, { eyes: 'cat', iris: '#6fdc5a', brow: '#7a2f08', moods: MOODS.whiskers, lid: '#ffa94d', mouthY: 0.68, mouthW: 0.3, muzzle: '#fff4e6', blush: '#ff8fab', size: 0.14, gap: 0.21, y: 0.42 }, { scale: [1.1, 0.95, 1] });
      // Pointy ears (springy), pink inside.
      for (const side of SIDES)
        c.spring(
          'head',
          [side * R * 0.62, H[1] + R * 0.68, H[2] - 0.02],
          (s) => {
            s.as('tabby', 0.018).cone(0.11, 0.2, '#ffa94d', { at: [0, 0.08, 0], rot: [0, 0, -side * 0.38] });
            // Ear tufts.
            s.as('fur', 0.01);
            for (const k of [-1, 0, 1]) s.cone(0.014, 0.1, '#fff1dc', { at: [k * 0.024, 0.05, 0.062], rot: [0.35, 0, -side * 0.3 - k * 0.3] }, 5);
            s.as('skin');
            s.cone(0.065, 0.13, '#ff9fb2', { at: [-side * 0.008, 0.06, 0.045], rot: [0, 0, -side * 0.38] });
          },
          { stiffness: 160, damping: 7, gain: 0.02, limit: 0.5 },
        );
      // The chunky hoodie: a fat rolled hood round the neck and down the back, drawstrings, a front pocket.
      c.part('spine3', (s) => {
        s.as('wool');
        s.torus(0.2, 0.085, '#6a4be8', { at: add(n, 0, 0.0, -0.02), rot: [PI / 2 - 0.2, 0, 0], scale: [1.1, 1, 1] }, PI * 2, [10, 24]);
        s.shell(0.27, '#6a4be8', [PI * 0.15, PI * 0.7], [0.5, 1.4], { at: add(n, 0, 0.12, -0.12), rot: [0, PI, 0], scale: [1, 1, 0.8] });
        for (const side of SIDES) {
          s.capsule(0.013, 0.15, '#ffffff', { at: add(n, side * 0.06, -0.14, 0.2), rot: [0.15, 0, 0] });
          s.cylinder(0.017, 0.013, 0.035, '#ffd166', { at: add(n, side * 0.06, -0.235, 0.214) }, 10);
          s.torus(0.017, 0.007, '#ffd166', { at: add(n, side * 0.06, -0.055, 0.192), rot: [0.3, 0, 0] }, PI * 2, [5, 12]);
        }
      });
      const sp = c.bone('spine1');
      c.part('spine1', (s) => {
        s.as('cloth').box(0.3, 0.13, 0.06, 0.04, '#6a4be8', { at: add(sp, 0, -0.03, 0.19) });
        // Pocket stitching and a fish patch sewn on.
        for (let k = -4; k <= 4; k++) s.capsule(0.004, 0.012, '#cfc2ff', { at: add(sp, k * 0.03, 0.022, 0.221), rot: [0, 0, PI / 2] });
        s.sphere(0.036, '#ffd166', { at: add(sp, 0.06, 0.085, 0.2), scale: [1.25, 0.75, 0.35] });
        s.cone(0.026, 0.035, '#ffd166', { at: add(sp, 0.008, 0.085, 0.2), rot: [0, 0, -PI / 2], scale: [1, 1, 0.35] }, 4);
      });
      // Shorts waistband, hoodie cuffs, paw mittens with pink beans, sneakers.
      const hp = c.bone('hips');
      c.worn((s) => s.as('denim').strap(waist(c, hp[1] + 0.03), 0.07, 0.018, '#0fa894', true));
      // Striped socks: pink rings round each shin.
      for (const bone of ['shinL', 'shinR'] as const) {
        const k = c.bone(bone);
        const side = bone === 'shinL' ? 1 : -1;
        c.worn((s) => {
          s.as('knit');
          for (const dy of [-0.08, -0.15, -0.22]) s.strap(ring(c, add(k, 0, dy, 0), ['shin'], undefined, undefined, 18, side), 0.036, 0.014, '#ff5d8f', true);
        }, { limb: side });
      }
      kneeBands(c, 'denim', '#0fa894', 0.05, 0.02, '#ffe2a8');
      mittens(c, '#fff1dc', { cuff: '#6a4be8', beans: '#ff8fab', size: 0.09, of: 'fur', fur: 0.014, claws: '#fffaf0' });
      boots(c, '#ffffff', { sole: '#ff5d8f', toe: '#ffffff', lace: '#7b5cff', height: 0.15 });
      // Tail: five springy segments curling up, striped, with a white tip.
      let parent = -1;
      const t0 = add(hp, 0, 0.02, -0.17);
      const segs: V3[] = [t0, add(t0, 0, 0.04, -0.12), add(t0, 0, 0.13, -0.2), add(t0, 0, 0.25, -0.23), add(t0, 0, 0.37, -0.2)];
      segs.forEach((p, i) => {
        const next = segs[i + 1] ?? add(p, 0, 0.1, 0.03);
        const dy = next[1] - p[1];
        const dz = next[2] - p[2];
        const len = Math.hypot(dy, dz);
        parent = c.spring(
          'hips',
          p,
          (s) => s.as('fur', 0.03).capsule(0.055 - i * 0.004, len, i === 4 ? '#fff4e6' : i % 2 ? '#e0701c' : '#ffa94d', { at: [0, dy / 2, dz / 2], rot: [Math.atan2(dz, dy), 0, 0] }),
          { parent, stiffness: 70 - i * 8, damping: 5, gain: 0.03, limit: 0.7, droop: 0.05 },
        );
      });
    },
  },

  bigBonk: {
    id: 'bigBonk',
    hunch: 0.08,
    palette: {
      head: '#e3f2ff',
      torso: '#e3f2ff',
      belly: '#e3f2ff',
      upperArm: '#e3f2ff',
      forearm: '#e3f2ff',
      hand: '#5b8def',
      thigh: '#e3f2ff',
      shin: '#e3f2ff',
      foot: '#5b8def',
    },
    front: { belly: '#a9d6ff', torso: '#c3e3ff' },
    patterns: [{ kind: 'spots', regions: ['torso', 'belly', 'upperArm', 'thigh', 'shin', 'forearm'], color: ['#cfe6fb', '#f4faff'], size: 0.05, density: 0.55 }],
    surfaces: { torso: 'fur', belly: 'fur', upperArm: 'fur', forearm: 'fur', thigh: 'fur', shin: 'fur' },
    fur: 0.04,
    hidden: ['hand', 'foot'],
    furOf: { torso: 0.022, belly: 0.018 },
    body: { ...CHUNKY, legs: 0.68, chest: 1.42, hips: 1.3, armThick: 1.65, legThick: 1.6, arms: 0.86 },
    inflate: { torso: 0.05, belly: 0.06, upperArm: 0.03, forearm: 0.04, thigh: 0.03, shin: 0.02 },
    scales: { handL: 1.3, handR: 1.3, footL: 1.6, footR: 1.6, head: 0.5 },
    build(c) {
      const R = 0.34;
      const H = headCenter(c, R, 0.5, 0.05);
      const n = c.bone('neck');
      c.head(H, R);
      c.part('head', (s) => {
        s.as('fur', 0.045).sphere(R, '#e3f2ff', { at: H, scale: [1.12, 0.98, 1] }, [30, 22]);
        // The blue face and a shaggy fringe.
        s.as('skin').sphere(R * 0.82, '#7cb8ff', { at: add(H, 0, -R * 0.1, R * 0.42), scale: [1.12, 0.86, 0.75] }, [26, 18]);
        s.as('fur', 0.02);
        for (let i = -3; i <= 3; i++) s.cone(0.07, 0.15, i % 2 ? '#f4faff' : '#d6ebff', { at: add(H, i * 0.07, R * 0.62, R * 0.55 - Math.abs(i) * 0.02), rot: [2.4, 0, i * 0.12] });
        // Curly horns.
        for (const side of SIDES) {
          s.as('leather');
          s.torus(0.1, 0.045, '#ffe0a3', { at: add(H, side * R * 0.95, R * 0.62, -0.02), rot: [0, PI / 2, side * 0.3] }, PI * 1.3, [8, 16]);
          // Growth rings round the horns, and a tip where the curl ends.
          const curl = (t: number): V3 => add(H, side * R * 0.95, R * 0.62 + Math.sin(t) * 0.1, -0.02 - Math.cos(t) * 0.1);
          for (let k = 0; k < 6; k++) {
            const t = 0.5 + k * 0.6 + side * 0.3;
            s.torus(0.043, 0.008, '#d9ab66', { at: curl(t), rot: [t - PI / 2, 0, 0] }, PI * 2, [4, 14]);
          }
          const start = side * 0.3;
          s.cone(0.045, 0.12, '#fff0cf', { at: add(curl(start), 0, -Math.cos(start) * 0.058, -Math.sin(start) * 0.058), rot: [PI + start, 0, 0] });
        }
        // Fur tufts on the cheeks.
        s.as('fur', 0.03);
        for (const side of SIDES) for (const k of [0, 1, 2]) s.cone(0.05, 0.14, k % 2 ? '#d6ebff' : '#f4faff', { at: add(H, side * R * (0.92 - k * 0.17), -R * (0.6 + k * 0.14), R * 0.2), rot: [-0.35, 0, -side * (2.3 + k * 0.25)] }, 9);
        // Two stubby teeth.
        s.as('plastic');
        for (const side of SIDES) s.cone(0.02, 0.05, '#fffdf2', { at: add(H, side * 0.085, -R * 0.5, R * 0.985), rot: [-0.15, 0, 0] }, 8);
        s.as('fur', 0.03);
        for (const side of SIDES) s.cone(0.08, 0.16, '#e3f2ff', { at: add(H, side * R * 1.05, -R * 0.35, 0.05), rot: [0, 0, -side * 1.9] });
      });
      c.face('head', add(H, 0, -R * 0.1, R * 0.42), R * 0.82, { eyes: 'round', iris: '#2f6fe0', brow: '#1f4f9e', moods: MOODS.bigBonk, browThick: 1.35, lid: '#7cb8ff', mouthW: 0.5, mouthY: 0.72, size: 0.12, gap: 0.2, y: 0.43, blush: null }, { scale: [1.12, 0.86, 0.75], span: [1.05, 0.9] });
      // Fur crest, springy.
      c.spring('head', add(H, 0, R * 0.9, -0.02), (s) => {
        s.as('fur', 0.03).cone(0.09, 0.2, '#e3f2ff', { at: [0, 0.08, 0.03], rot: [0.3, 0, 0] });
        s.cone(0.065, 0.15, '#d6ebff', { at: [0.08, 0.05, -0.02], rot: [0, 0, -0.5] });
        s.cone(0.065, 0.15, '#d6ebff', { at: [-0.08, 0.05, -0.02], rot: [0, 0, 0.5] });
      }, { stiffness: 140, damping: 6, gain: 0.02, limit: 0.5 });
      // Shaggy fur clumps on the shoulders, chest and hips; a leather harness and belt with a gold buckle.
      const s3 = c.bone('spine3');
      const hp = c.bone('hips');
      c.part('spine3', (s) => {
        s.as('fur', 0.045);
        for (const side of SIDES) {
          s.sphere(0.15, '#f4faff', { at: add(s3, side * 0.25, 0.08, -0.02), scale: [1, 0.8, 1] });
          for (let k = 0; k < 4; k++) s.cone(0.06, 0.15, '#e3f2ff', { at: add(s3, side * (0.2 + k * 0.05), 0.2 - k * 0.04, -0.06 + k * 0.03), rot: [0, 0, -side * (0.6 + k * 0.3)] });
        }
        s.torus(0.22, 0.07, '#f4faff', { at: add(n, 0, -0.02, 0.0), rot: [PI / 2 - 0.15, 0, 0], scale: [1.15, 1, 1] }, PI * 2, [10, 24]);
      });
      // Harness: straps from the belt up the back, over the shoulders and down the front, with pale stitching.
      const beltY = hp[1] + 0.085;
      for (const side of SIDES) {
        const path = overShoulder(c, side * 0.12, beltY);
        c.worn((s) => {
          s.as('leather').strap(path, 0.08, 0.018, '#9a5b34');
          s.as('cloth');
          for (const e of SIDES) s.strap(shift(path, e * 0.03), 0.006, 0.0215, '#e8c79a');
        });
        const b = front(c, side * 0.12, s3[1] - 0.02);
        c.worn((s) => {
          s.as('bare').cylinder(0.036, 0.036, 0.02, '#ffc300', { at: off(b, 0.022), rot: [PI / 2, 0, 0] });
          s.sphere(0.014, '#b8860b', { at: off(b, 0.034) }, [8, 6]);
        }, { rigid: true });
      }
      const chestY = s3[1] - 0.13;
      c.worn((s) => s.as('leather').strap([-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15].map((x) => front(c, x, chestY)), 0.07, 0.016, '#9a5b34'));
      const badge = front(c, 0, chestY);
      c.worn((s) => {
        s.as('bare').cylinder(0.07, 0.07, 0.03, '#ffc300', { at: off(badge, 0.02), rot: [PI / 2, 0, 0] });
        s.torus(0.066, 0.009, '#ffe07a', { at: off(badge, 0.035) }, PI * 2, [6, 24]);
        s.star(0.05, '#e84855', { at: off(badge, 0.036), scale: [1, 1, 0.4] });
      }, { rigid: true });
      c.worn((s) => s.as('leather').strap(waist(c, beltY), 0.095, 0.028, '#9a5b34', true));
      const bk = hip(c, 0, beltY);
      c.worn((s) => {
        s.as('bare').box(0.14, 0.11, 0.04, 0.02, '#ffc300', { at: off(bk, 0.03) });
        s.as('leather').box(0.07, 0.05, 0.03, 0.01, '#9a5b34', { at: off(bk, 0.048) });
      }, { rigid: true });
      c.worn((s) => {
        s.as('bare');
        for (const a of [-1.15, -0.75, 1.2, 1.6, -1.6]) s.sphere(0.016, '#ffc300', { at: off(hip(c, a, beltY), 0.026) }, [8, 6]);
        // A pouch on the belt.
        const at = hip(c, 0.72, beltY);
        s.as('leather').box(0.1, 0.12, 0.08, 0.025, '#7d4526', { at: add(off(at, 0.035), 0, -0.05, 0), rot: [0, 0.72, 0] });
        s.box(0.108, 0.05, 0.088, 0.02, '#9a5b34', { at: add(off(at, 0.037), 0, -0.01, 0), rot: [0, 0.72, 0] });
      }, { rigid: true });
      for (const [bone, sx] of [['thighL', 1], ['thighR', -1]] as const) {
        const t = c.bone(bone);
        c.part(bone, (s) => {
          s.as('fur', 0.03);
          for (let k = 0; k < 3; k++) s.cone(0.06, 0.13, '#f4faff', { at: add(t, sx * 0.1, -0.08 - k * 0.07, 0.06 - k * 0.04), rot: [0.3, 0, -sx * 1.1] });
        });
      }
      mittens(c, '#5b8def', { size: 0.12, beans: '#2f5fc0', cuff: '#f4faff', of: 'fur', fur: 0.02, cuffOf: 'fur', claws: '#fff3d6' });
      boots(c, '#5b8def', { sole: '#2f5fc0', toe: '#7aa7ff', width: 0.25, length: 0.38, height: 0.15, cuff: '#f4faff', cuffOf: 'fur', cuffFur: 0.03, bolts: '#ffc300' });
    },
  },

  pip: {
    id: 'pip',
    palette: {
      head: '#ffcf9e',
      torso: '#ff4d4d',
      belly: '#2f7cff',
      upperArm: '#ff4d4d',
      forearm: '#ffcf9e',
      hand: '#ffcf9e',
      thigh: '#2f7cff',
      shin: '#ffcf9e',
      foot: '#ffffff',
    },
    front: { torso: '#2f7cff' },
    patterns: [
      { kind: 'stripes', regions: ['torso', 'upperArm'], color: '#ffffff', period: 0.08, duty: 0.4, axis: 'y' },
      { kind: 'stripes', regions: ['shin'], color: '#ffffff', period: 1, duty: 0.14, axis: 'y' },
    ],
    surfaces: { head: 'skin', torso: 'cloth', belly: 'denim', upperArm: 'cloth', forearm: 'skin', hand: 'skin', thigh: 'denim', shin: 'skin', foot: 'leather' },
    frontSurfaces: { torso: 'denim' },
    hidden: ['hand', 'foot'],
    body: { ...CHUNKY, legs: 0.7, torso: 0.76, arms: 0.78, chest: 1.18 },
    inflate: { torso: 0.03, belly: 0.04, upperArm: 0.025, forearm: 0.02, thigh: 0.035, shin: 0.02 },
    scales: { handL: 1.2, handR: 1.2, footL: 1.5, footR: 1.5, head: 0.5 },
    build(c) {
      const R = 0.37;
      const H = headCenter(c, R, 0.6);
      c.head(H, R);
      c.part('head', (s) => {
        s.as('skin').sphere(R, '#ffcf9e', { at: H, scale: [1.04, 0.97, 1] }, [32, 24]);
        // Brown hair peeking out under the cap, round ears, a button nose.
        s.as('fur', 0.02).shell(R * 1.02, '#8a4f2a', [PI * 1.05, PI * 0.9], [0.45, 1.2], { at: H });
        // Locks of hair sticking out from under the cap.
        for (let k = 0; k < 9; k++) {
          const t = PI * (0.62 + k * 0.095);
          s.cone(0.045, 0.13, k % 2 ? '#a5622f' : '#8a4f2a', { at: add(H, Math.sin(t) * R * 1.0, -R * (0.28 + (k % 2) * 0.08), Math.cos(t) * R * 1.0), rot: [PI - 0.35 * Math.cos(t), 0, 0.35 * Math.sin(t)] }, 7);
        }
        for (const side of SIDES) {
          s.as('fur', 0.015).sphere(0.07, '#8a4f2a', { at: add(H, side * R * 0.9, -R * 0.02, -0.04) });
          s.as('skin').sphere(0.075, '#ffbf85', { at: add(H, side * R * 1.0, -R * 0.15, 0.0), scale: [0.55, 1, 0.9] });
        }
        s.sphere(0.04, '#ffb07a', { at: add(H, 0, -R * 0.15, R * 0.98) });
        // Propeller cap: four colourful panels, a brim and a button.
        s.as('cloth');
        const cols = ['#ff3b3b', '#ffd23f', '#2f7cff', '#38b000'];
        cols.forEach((col, i) => s.shell(R * 1.05, col, [i * (PI / 2), PI / 2], [0, 0.95], { at: add(H, 0, 0.02, 0) }));
        // Piping along the cap's seams, and eyelets.
        for (let i = 0; i < 2; i++) s.torus(R * 1.055, 0.008, '#fff3d6', { at: add(H, 0, 0.02, 0), rot: [0, i * (PI / 2), PI / 2 - 0.94] }, 1.88, [5, 22]);
        for (let i = 0; i < 4; i++) s.torus(0.013, 0.005, '#fff3d6', { at: add(H, Math.sin((i + 0.5) * (PI / 2)) * R * 0.62, 0.02 + R * 0.86, Math.cos((i + 0.5) * (PI / 2)) * R * 0.62), rot: [-0.9, (i + 0.5) * (PI / 2), 0] }, PI * 2, [4, 10]);
        s.cylinder(0.27, 0.27, 0.03, '#ff3b3b', { at: add(H, 0, R * 0.55, R * 0.72), rot: [0.3, 0, 0], scale: [1, 1, 0.72] });
        s.sphere(0.045, '#ffd23f', { at: add(H, 0, R * 1.07, 0) });
      });
      c.face('head', H, R, { eyes: 'round', iris: '#7a4a26', brow: '#8a4f2a', moods: MOODS.pip, lid: '#ffcf9e', blush: '#ff8f8f', freckles: '#d9895b', size: 0.135, gap: 0.2, y: 0.47, mouthY: 0.75, mouthW: 0.34 }, { scale: [1.04, 0.97, 1] });
      const prop = c.spring('head', add(H, 0, R * 1.08, 0), (s) => s.as('bare').cylinder(0.014, 0.014, 0.08, '#8a94a6', { at: [0, 0.035, 0] }), { stiffness: 200, damping: 8, gain: 0.015, limit: 0.4 });
      c.spring(
        'head',
        add(H, 0, R * 1.08 + 0.08, 0),
        (s) => {
          s.as('metal').box(0.42, 0.016, 0.07, 0.008, '#2f7cff', { rot: [0.25, 0, 0] });
          s.box(0.07, 0.016, 0.42, 0.008, '#ff3b3b', { rot: [0, 0, 0.25] });
          s.sphere(0.03, '#ffd23f');
        },
        { parent: prop, spin: 6, stiffness: 200, damping: 8, gain: 0.01, limit: 0.3 },
      );
      // Denim overalls: a bib with a pocket, straps over the shoulders with yellow buttons, turned-up hems.
      const s2 = c.bone('spine2');
      const s3 = c.bone('spine3');
      c.part('spine2', (s) => {
        s.as('denim').box(0.3, 0.24, 0.05, 0.035, '#2f7cff', { at: add(s2, 0, 0.06, 0.17) });
        s.box(0.13, 0.08, 0.02, 0.015, '#1d5fd6', { at: add(s2, 0, 0.06, 0.2) });
        // Yellow stitching round the bib and pocket, a pencil and copper rivets.
        for (let k = -4; k <= 4; k++) s.capsule(0.004, 0.012, '#ffd98a', { at: add(s2, k * 0.029, 0.162, 0.196), rot: [0, 0, PI / 2] });
        for (const e of SIDES) for (let k = 0; k < 6; k++) s.capsule(0.004, 0.012, '#ffd98a', { at: add(s2, e * 0.132, 0.14 - k * 0.032, 0.196) });
        for (let k = -2; k <= 2; k++) s.capsule(0.0035, 0.01, '#ffd98a', { at: add(s2, k * 0.024, 0.03, 0.212), rot: [0, 0, PI / 2] });
        s.as('plastic').cylinder(0.009, 0.009, 0.09, '#ffb703', { at: add(s2, -0.045, 0.115, 0.206), rot: [0, 0, 0.12] }, 6);
        s.cone(0.009, 0.02, '#ff8fab', { at: add(s2, -0.051, 0.168, 0.206), rot: [0, 0, 0.12] }, 6);
        s.as('bare');
        for (const e of SIDES) s.sphere(0.009, '#d98b4a', { at: add(s2, e * 0.06, 0.092, 0.213) }, [7, 5]);
        s.as('plastic');
        s.star(0.025, '#ffd23f', { at: add(s2, 0, 0.065, 0.215), scale: [1, 1, 0.4] });
      });
      for (const side of SIDES) {
        const path = overShoulder(c, side * 0.1, s2[1] + 0.05);
        c.worn((s) => {
          s.as('denim').strap(path, 0.066, 0.016, '#2f7cff');
          s.as('cloth');
          for (const e of SIDES) s.strap(shift(path, e * 0.024), 0.005, 0.019, '#ffd98a');
        });
        c.part('spine3', (s) => s.as('bare').cylinder(0.03, 0.03, 0.02, '#ffd23f', { at: off(front(c, side * 0.1, s3[1] - 0.05), 0.022), rot: [PI / 2, 0, 0] }));
      }
      // Turned-up hems with a row of stitching.
      kneeBands(c, 'denim', '#1d5fd6', 0.062, 0.024, '#ffd98a');
      // A little green backpack.
      c.part('spine2', (s) => {
        // Bedroll, side pockets and buckles.
        s.as('knit').capsule(0.055, 0.2, '#ff9f1c', { at: add(s2, 0, 0.235, -0.24), rot: [0, 0, PI / 2] });
        s.as('leather');
        for (const e of SIDES) {
          s.torus(0.058, 0.01, '#6b3f1d', { at: add(s2, e * 0.07, 0.235, -0.24), rot: [0, PI / 2, 0] }, PI * 2, [5, 16]);
          s.box(0.05, 0.14, 0.09, 0.02, '#2a8a00', { at: add(s2, e * 0.155, -0.01, -0.22) });
        }
        s.as('bare').box(0.04, 0.03, 0.015, 0.005, '#ffd23f', { at: add(s2, 0, 0.03, -0.325) });
        s.as('cloth').box(0.28, 0.3, 0.14, 0.06, '#38b000', { at: add(s2, 0, 0.05, -0.22) });
        s.box(0.22, 0.1, 0.05, 0.03, '#2a8a00', { at: add(s2, 0, -0.02, -0.3) });
      });
      mittens(c, '#ffcf9e', { size: 0.075, of: 'skin' });
      boots(c, '#ff3b3b', { sole: '#ffffff', toe: '#ffffff', lace: '#ffffff', height: 0.14, width: 0.19, length: 0.32 });
    },
  },

  glub: {
    id: 'glub',
    palette: {
      head: '#1f8a8a',
      torso: '#1f8a8a',
      belly: '#1f8a8a',
      upperArm: '#1f8a8a',
      forearm: '#1f8a8a',
      hand: '#ff7b29',
      thigh: '#1f8a8a',
      shin: '#1f8a8a',
      foot: '#22314f',
    },
    front: { belly: '#27a3a3' },
    surfaces: { head: 'rubber', torso: 'rubber', belly: 'rubber', upperArm: 'rubber', forearm: 'rubber', hand: 'rubber', thigh: 'rubber', shin: 'rubber' },
    hidden: ['hand', 'foot'],
    body: { ...CHUNKY, chest: 1.32, armThick: 1.5, legThick: 1.5 },
    inflate: { torso: 0.05, belly: 0.06, upperArm: 0.035, forearm: 0.04, thigh: 0.035, shin: 0.04 },
    scales: { handL: 1.3, handR: 1.3, footL: 1.55, footR: 1.55, head: 0.5 },
    build(c) {
      const R = 0.36;
      const H = headCenter(c, R, 0.55);
      const n = c.bone('neck');
      const s3 = c.bone('spine3');
      c.head(H, R);
      // How much further out than authored the chest is where the panel sits.
      const zp = front(c, 0, s3[1] - 0.07).p[2] - s3[2] - 0.24;
      // Brass helmet collar with rivets, a chest panel with dials, the air tanks and a hose.
      c.part(
        'spine3',
        (s) => {
          s.as('bare').torus(0.25, 0.065, '#e0a526', { at: add(n, 0, 0.0, 0.0), rot: [PI / 2, 0, 0] }, PI * 2, [10, 28]);
          s.cylinder(0.26, 0.3, 0.08, '#e0a526', { at: add(n, 0, -0.06, 0.0) });
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * PI * 2;
            s.cylinder(0.02, 0.022, 0.022, '#fff0b3', { at: add(n, Math.sin(a) * 0.295, -0.06, Math.cos(a) * 0.295), rot: [PI / 2, 0, -a] }, 6);
          }
          // Brass guard ribs over the dome from the sides and back, meeting at the valve (the face stays clear).
          s.torus(R * 1.015, 0.012, '#c98f1e', { at: H, rot: [0, 0, -0.56] }, PI + 1.12, [6, 36]);
          s.torus(R * 1.015, 0.012, '#c98f1e', { at: H, rot: [0, PI / 2, -0.56] }, PI / 2 + 0.56, [6, 22]);
          s.torus(R * 0.86, 0.018, '#e0a526', { at: add(H, 0, -R * 0.53, 0), rot: [PI / 2, 0, 0] }, PI * 2, [6, 36]);
          s.box(0.24, 0.16, 0.12, 0.03, '#e0a526', { at: add(s3, 0, -0.07, 0.215 + zp) });
          for (const ex of SIDES) for (const ey of SIDES) s.sphere(0.01, '#fff0b3', { at: add(s3, ex * 0.1, -0.07 + ey * 0.06, 0.276 + zp) }, [7, 5]);
          s.torus(0.042, 0.009, '#fff0b3', { at: add(s3, -0.055, -0.06, 0.29 + zp) }, PI * 2, [6, 18]);
          // A little valve wheel.
          s.torus(0.03, 0.008, '#e84855', { at: add(s3, 0.06, -0.07, 0.3 + zp) }, PI * 2, [6, 16]);
          s.cylinder(0.011, 0.011, 0.04, '#e0a526', { at: add(s3, 0.06, -0.07, 0.285 + zp), rot: [PI / 2, 0, 0] }, 8);
          for (const k of [0, 1]) s.box(0.055, 0.009, 0.008, 0.003, '#e84855', { at: add(s3, 0.06, -0.07, 0.3 + zp), rot: [0, 0, (k * PI) / 2] });
        },
        'shiny',
      );
      c.part('spine3', (s) => {
        for (const side of SIDES) {
          s.as('metal').capsule(0.085, 0.3, '#ff7b29', { at: add(s3, side * 0.1, -0.12, -0.26) });
          s.as('leather');
          for (const dy of [0.0, -0.24]) s.torus(0.088, 0.011, '#22314f', { at: add(s3, side * 0.1, dy, -0.26), rot: [PI / 2, 0, 0] }, PI * 2, [5, 20]);
          s.as('rubber');
          s.cylinder(0.04, 0.04, 0.05, '#22314f', { at: add(s3, side * 0.1, 0.1, -0.26) });
        }
        // A hose from each tank's valve up into the back of the collar.
        for (const side of SIDES) s.tube([add(s3, side * 0.1, 0.11, -0.26), add(s3, side * 0.105, 0.17, -0.3), [side * 0.085, n[1] - 0.02, n[2] - 0.32], [side * 0.05, n[1] + 0.01, n[2] - 0.25]], 0.022, '#22314f');
        s.as('plastic').cylinder(0.038, 0.038, 0.03, '#ffffff', { at: add(s3, -0.055, -0.06, 0.279 + zp), rot: [PI / 2, 0, 0] });
        s.box(0.006, 0.03, 0.004, 0.002, '#e84855', { at: add(s3, -0.05, -0.052, 0.296 + zp), rot: [0, 0, -0.5] });
        for (let k = 0; k < 5; k++) s.box(0.004, 0.009, 0.004, 0.001, '#22314f', { at: add(s3, -0.055 + Math.sin(k * 0.6 - 1.2) * 0.028, -0.06 + Math.cos(k * 0.6 - 1.2) * 0.028, 0.296 + zp), rot: [0, 0, -(k * 0.6 - 1.2)] });
      });
      const beltY = c.bone('hips')[1] + 0.085;
      for (const side of SIDES) c.worn((s) => s.as('leather').strap(overShoulder(c, side * 0.14, beltY), 0.06, 0.016, '#22314f'));
      // The goldfish captain inside the dome: body, fins and a little captain's hat.
      const F = add(H, 0, -0.035, 0.025);
      const FR = 0.235;
      c.part('head', (s) => {
        s.as('feather').sphere(FR, '#ff8c1a', { at: F, scale: [0.95, 0.95, 1] }, [26, 18]);
        s.sphere(FR * 0.55, '#ffc266', { at: add(F, 0, -FR * 0.45, FR * 0.45), scale: [1, 0.7, 0.9] });
        s.as('cloth').cylinder(0.1, 0.11, 0.06, '#ffffff', { at: add(F, 0, FR * 0.9, -0.02), rot: [-0.2, 0, 0] });
        s.cylinder(0.13, 0.13, 0.015, '#22314f', { at: add(F, 0, FR * 0.78, 0.03), rot: [-0.2, 0, 0], scale: [1, 1, 0.8] });
        s.star(0.025, '#ffd23f', { at: add(F, 0, FR * 0.95, 0.09), scale: [1, 1, 0.4] });
        for (const side of SIDES) s.cone(0.07, 0.12, '#ff6a00', { at: add(F, side * FR * 0.95, -0.04, 0), rot: [0, 0, -side * 2.2], scale: [0.35, 1, 1.4] });
      });
      c.face('head', F, FR, { eyes: 'round', iris: '#1d3557', brow: '#c24a00', moods: MOODS.glub, lid: '#ff8c1a', mouthW: 0.3, size: 0.15, gap: 0.2, y: 0.44, mouthY: 0.74, blush: '#ff5d73' }, { scale: [0.95, 0.95, 1] });
      c.spring('head', add(F, 0, 0, -FR * 0.9), (s) => s.cone(0.11, 0.18, '#ff6a00', { at: [0, 0, -0.07], rot: [-PI / 2, 0, 0], scale: [0.35, 1, 1.4] }), { stiffness: 40, damping: 3, gain: 0.04, limit: 0.5 });
      // Glass dome (see-through) with a few bubbles and a brass top valve.
      c.part(
        'head',
        (s) => {
          s.sphere(R, '#dff6ff', { at: H }, [32, 24]);
          s.sphere(0.025, '#ffffff', { at: add(H, 0.16, 0.14, 0.2) });
          s.sphere(0.016, '#ffffff', { at: add(H, 0.2, 0.06, 0.24) });
          for (const [x, y, zz, r] of [[-0.19, 0.12, 0.18, 0.018], [-0.22, 0.02, 0.16, 0.012], [0.12, 0.24, 0.12, 0.014], [0.02, 0.29, -0.08, 0.02], [-0.1, 0.26, 0.1, 0.01]]) s.sphere(r, '#ffffff', { at: add(H, x, y, zz) }, [10, 8]);
        },
        'glass',
      );
      c.part('head', (s) => s.as('bare').cylinder(0.05, 0.06, 0.07, '#e0a526', { at: add(H, 0, R + 0.02, 0) }), 'shiny');
      // Orange bands round the upper arms and thighs.
      for (const bone of ['upperArmL', 'upperArmR', 'thighL', 'thighR'] as const) {
        const p = c.bone(bone);
        const arm = bone.startsWith('upper');
        const side = bone.endsWith('L') ? 1 : -1;
        const loop = arm ? ring(c, add(p, side * 0.1, 0, 0), ['upperArm', 'torso'], [0, 1, 0], [0, 0, 1], 18, side) : ring(c, add(p, 0, -0.14, 0), ['thigh'], undefined, undefined, 24, side);
        c.worn((s) => s.as('rubber').strap(loop, 0.052, 0.02, '#ff7b29', true), { limb: side });
      }
      kneeBands(c, 'rubber', '#22314f', 0.075, 0.024);
      // Orange diving gloves with cuffs, heavy navy boots with brass toes.
      mittens(c, '#ff7b29', { size: 0.095, cuff: '#e0a526', of: 'rubber', cuffOf: 'bare', seam: '#c95a12' });
      boots(c, '#22314f', { sole: '#121a2c', toe: '#e0a526', height: 0.19, width: 0.23, length: 0.36, cuff: '#e0a526', of: 'rubber', toeOf: 'bare', cuffOf: 'bare', bolts: '#fff0b3' });
      c.worn((s) => s.as('leather').strap(waist(c, beltY), 0.07, 0.02, '#22314f', true));
      for (const [t, w, col] of [[0, 0.09, '#e0a526'], [-0.62, 0.07, '#8a94a6'], [0.62, 0.07, '#8a94a6']] as const)
        c.worn((s) => s.as('bare').box(w, 0.085, 0.05, 0.014, col, { at: off(hip(c, t, beltY), 0.02), rot: [0, t, 0] }), { rigid: true });
    },
  },

  zappy: {
    id: 'zappy',
    palette: {
      head: '#eef2f7',
      torso: '#eef2f7',
      belly: '#2ec4b6',
      upperArm: '#2ec4b6',
      forearm: '#eef2f7',
      hand: '#ffbe0b',
      thigh: '#2ec4b6',
      shin: '#eef2f7',
      foot: '#ffbe0b',
    },
    surfaces: { head: 'metal', torso: 'metal', belly: 'rubber', upperArm: 'metal', forearm: 'metal', hand: 'metal', thigh: 'metal', shin: 'metal' },
    hidden: ['hand', 'foot'],
    body: { ...CHUNKY, chest: 1.3, armThick: 1.45, legThick: 1.45 },
    inflate: { torso: 0.04, belly: 0.03, upperArm: 0.03, forearm: 0.035, thigh: 0.03, shin: 0.035 },
    scales: { handL: 1.3, handR: 1.3, footL: 1.5, footR: 1.5, head: 0.5 },
    build(c) {
      const H = headCenter(c, 0.3, 0.75);
      const s3 = c.bone('spine3');
      const hp = c.bone('hips');
      c.head(H, 0.3);
      c.part('head', (s) => {
        s.as('metal').box(0.64, 0.5, 0.5, 0.14, '#eef2f7', { at: H });
        // Vents at the back, bolts at the corners, a bezel round the screen.
        for (let k = 0; k < 4; k++) s.box(0.24, 0.018, 0.02, 0.006, '#4a5568', { at: add(H, 0, 0.07 - k * 0.045, -0.247) });
        s.as('bare');
        for (const ex of SIDES) for (const ey of SIDES) s.cylinder(0.018, 0.018, 0.02, '#aab4c3', { at: add(H, ex * 0.245, ey * 0.185, -0.235), rot: [PI / 2, 0, 0] }, 6);
        s.as('plastic').box(0.56, 0.4, 0.04, 0.08, '#141833', { at: add(H, 0, 0, 0.24) });
        for (const side of SIDES) {
          s.as('metal').cylinder(0.11, 0.11, 0.07, '#2ec4b6', { at: add(H, side * 0.33, 0, 0), rot: [0, 0, PI / 2] });
          s.as('bare').cylinder(0.06, 0.06, 0.04, '#ffbe0b', { at: add(H, side * 0.38, 0, 0), rot: [0, 0, PI / 2] });
        }
        s.as('metal').box(0.3, 0.05, 0.2, 0.02, '#2ec4b6', { at: add(H, 0, 0.26, -0.02) });
      });
      // (Curved: its edges lie 2 cm behind its middle, and must still clear the bezel.)
      c.screen('head', add(H, 0, 0, 0.283), 0.5, 0.34, 1.6);
      const stalk = c.spring('head', add(H, 0.1, 0.28, -0.02), (s) => {
        s.as('bare').cylinder(0.014, 0.018, 0.2, '#8a94a6', { at: [0, 0.1, 0] });
        for (const k of [0, 1, 2, 3]) s.torus(0.024, 0.006, '#c9d2de', { at: [0, 0.03 + k * 0.022, 0], rot: [PI / 2, 0, 0] }, PI * 2, [5, 12]);
      }, { stiffness: 90, damping: 4, gain: 0.03, limit: 0.6 });
      c.spring('head', add(H, 0.1, 0.48, -0.02), (s) => s.sphere(0.055, '#ff4d6d'), { parent: stalk, stiffness: 60, damping: 3, gain: 0.03, limit: 0.6 }, 'glow');
      // Armour: a chest plate with a glowing core, shoulder pads, a belt of lights, knee pads, a battery pack.
      c.part('spine3', (s) => {
        s.as('metal').box(0.4, 0.3, 0.08, 0.05, '#ffffff', { at: add(s3, 0, -0.08, 0.17) });
        s.as('bare');
        for (const ex of SIDES) for (const ey of SIDES) s.sphere(0.014, '#aab4c3', { at: add(s3, ex * 0.155, -0.08 + ey * 0.105, 0.212) }, [8, 6]);
        // Cooling slots and a hazard stripe under the core.
        s.as('plastic');
        for (const ex of SIDES) for (let k = 0; k < 3; k++) s.box(0.05, 0.01, 0.012, 0.004, '#4a5568', { at: add(s3, ex * 0.14, -0.045 - k * 0.026, 0.212) });
        for (let k = -3; k <= 3; k++) s.box(0.022, 0.03, 0.01, 0.003, k % 2 ? '#141833' : '#ffbe0b', { at: add(s3, k * 0.022, -0.2, 0.212), rot: [0, 0, 0.35] });
        s.as('bare').torus(0.08, 0.022, '#2ec4b6', { at: add(s3, 0, -0.08, 0.215) }, PI * 2, [8, 20]);
        s.as('metal');
        for (const side of SIDES) {
          s.box(0.24, 0.12, 0.3, 0.05, '#2ec4b6', { at: add(s3, side * 0.3, 0.06, 0), rot: [0, 0, -side * 0.3] });
          s.box(0.2, 0.04, 0.26, 0.02, '#ffbe0b', { at: add(s3, side * 0.32, 0.12, 0), rot: [0, 0, -side * 0.3] });
        }
        s.box(0.32, 0.3, 0.14, 0.05, '#c9d2de', { at: add(s3, 0, -0.08, -0.2) });
        s.box(0.08, 0.2, 0.03, 0.02, '#2ec4b6', { at: add(s3, -0.07, -0.08, -0.28) });
        s.box(0.08, 0.2, 0.03, 0.02, '#ff4d6d', { at: add(s3, 0.07, -0.08, -0.28) });
      });
      c.part('spine3', (s) => s.sphere(0.06, '#7df9ff', { at: add(s3, 0, -0.08, 0.215), scale: [1, 1, 0.55] }), 'glow');
      const beltY = hp[1] + 0.045;
      c.worn((s) => s.as('rubber').strap(waist(c, beltY), 0.075, 0.024, '#141833', true));
      for (const t of [-0.3, 0, 0.3]) c.worn((s) => s.sphere(0.024, t === 0 ? '#ffbe0b' : '#ff4d6d', { at: off(hip(c, t, beltY), 0.022) }), { rigid: true, material: 'glow' });
      for (const bone of ['shinL', 'shinR'] as const) {
        const k = c.bone(bone);
        c.part(bone, (s) => {
          s.as('metal').box(0.16, 0.13, 0.08, 0.04, '#2ec4b6', { at: add(k, 0, 0.0, 0.1) });
          s.as('bare').cylinder(0.03, 0.03, 0.02, '#aab4c3', { at: add(k, 0, 0, 0.142), rot: [PI / 2, 0, 0] }, 6);
        });
      }
      kneeBands(c, 'rubber', '#2b3350', 0.075, 0.02);
      // Rubber bellows at the elbows.
      for (const bone of ['forearmL', 'forearmR'] as const) {
        const p = c.bone(bone);
        c.part(bone, (s) => {
          s.as('rubber');
          for (const k of [-1, 0, 1]) s.torus(0.068, 0.016, '#2b3350', { at: add(p, k * 0.026, 0, 0), rot: [0, PI / 2, 0] }, PI * 2, [6, 18]);
        });
      }
      mittens(c, '#ffbe0b', { size: 0.09, cuff: '#141833', of: 'metal', cuffOf: 'rubber', seam: '#8a94a6' });
      boots(c, '#ffbe0b', { sole: '#141833', toe: '#ffd75e', height: 0.17, width: 0.22, of: 'metal', toeOf: 'metal', bolts: '#aab4c3' });
    },
  },

  bloop: {
    id: 'bloop',
    palette: {
      head: '#3fa7ff',
      torso: '#ff4d6d',
      belly: '#ff4d6d',
      upperArm: '#ff4d6d',
      forearm: '#3fa7ff',
      hand: '#ffffff',
      thigh: '#e9b949',
      shin: '#3fa7ff',
      foot: '#7a4b2a',
    },
    patterns: [{ kind: 'spots', regions: ['torso', 'belly', 'upperArm'], color: ['#ffd166', '#06d6a0', '#ffffff', '#7b5cff'], size: 0.045, density: 0.7 }],
    surfaces: { head: 'slime', torso: 'cloth', belly: 'cloth', upperArm: 'cloth', forearm: 'slime', hand: 'cloth', thigh: 'denim', shin: 'slime' },
    hidden: ['hand', 'foot'],
    body: { ...CHUNKY, legs: 0.7, torso: 0.8, chest: 1.26 },
    inflate: { torso: 0.04, belly: 0.06, upperArm: 0.03, forearm: 0.025, thigh: 0.04, shin: 0.02 },
    scales: { handL: 1.25, handR: 1.25, footL: 1.5, footR: 1.5, head: 0.5 },
    build(c) {
      const R = 0.43;
      const H = headCenter(c, R, 0.62);
      const s3 = c.bone('spine3');
      const s2 = c.bone('spine2');
      const n = c.bone('neck');
      c.head(H, R);
      c.part('head', (s) => {
        s.as('slime').sphere(R, '#3fa7ff', { at: H }, [40, 28]);
        // Drips running down from the chin and cheeks.
        for (const [t, y, len, r] of [[0.75, -0.62, 0.07, 0.035], [-0.95, -0.6, 0.1, 0.042], [2.0, -0.55, 0.12, 0.045], [-2.2, -0.5, 0.08, 0.05], [3.1, -0.58, 0.14, 0.04], [1.35, -0.45, 0.05, 0.032]]) {
          const k = Math.sqrt(1 - y * y) * R * 0.98;
          s.capsule(r, len, '#3fa7ff', { at: add(H, Math.sin(t) * k, y * R - len * 0.35, Math.cos(t) * k) });
          s.sphere(r * 1.22, '#3fa7ff', { at: add(H, Math.sin(t) * k, y * R - len * 0.85, Math.cos(t) * k) }, [12, 9]);
        }
      });
      c.face('head', H, R, { eyes: 'round', iris: '#1d3557', brow: '#1d3557', moods: MOODS.bloop, lid: '#3fa7ff', blush: '#ff8fb1', size: 0.15, gap: 0.2, y: 0.42, mouthY: 0.72, mouthW: 0.44 });
      // The wobbly golden crown with gems.
      c.spring(
        'head',
        add(H, 0.06, R * 0.9, -0.02),
        (s) => {
          s.as('bare').torus(0.152, 0.012, '#ffe07a', { at: [0, -0.005, 0], rot: [PI / 2, 0, 0] }, PI * 2, [6, 26]);
          s.torus(0.16, 0.009, '#ffe07a', { at: [0, 0.088, 0], rot: [PI / 2, 0, 0] }, PI * 2, [6, 26]);
          s.cylinder(0.16, 0.15, 0.1, '#ffc300', { at: [0, 0.04, 0] }, 20, true);
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * PI * 2;
            s.cone(0.04, 0.1, '#ffc300', { at: [Math.sin(a) * 0.155, 0.13, Math.cos(a) * 0.155] });
            s.sphere(0.022, i % 2 ? '#e63946' : '#2ec4b6', { at: [Math.sin(a) * 0.163, 0.04, Math.cos(a) * 0.163] });
          }
        },
        { stiffness: 80, damping: 4, gain: 0.025, limit: 0.45 },
        'shiny',
      );
      // Yellow neckerchief with a woggle, colourful badges on the shirt, backpack straps and the backpack.
      c.part('spine3', (s) => {
        s.as('cloth').torus(0.2, 0.05, '#ffd23f', { at: add(n, 0, -0.02, 0.0), rot: [PI / 2 - 0.1, 0, 0], scale: [1.1, 1, 1] }, PI * 2, [8, 24]);
        s.cone(0.17, 0.22, '#ffd23f', { at: add(n, 0, -0.16, 0.17), rot: [PI + 0.2, 0, 0], scale: [1, 1, 0.35] });
        s.as('leather').torus(0.03, 0.014, '#9a5b34', { at: add(n, 0, -0.08, 0.22) }, PI * 2, [6, 12]);
        s.as('knit');
        const badges = ['#e63946', '#ffd166', '#06d6a0', '#7b5cff', '#ffffff'];
        badges.forEach((col, i) => {
          const x = i < 3 ? 0.16 + (i % 2) * 0.05 : -0.17;
          const y = -0.06 - i * 0.055 + (i >= 3 ? 0.12 : 0);
          const at = front(c, x * 0.45, s3[1] + y);
          s.cylinder(0.036, 0.036, 0.024, '#ffffff', { at: off(at, 0.004), rot: [PI / 2, 0, 0] });
          s.cylinder(0.027, 0.027, 0.026, col, { at: off(at, 0.008), rot: [PI / 2, 0, 0] });
        });
      });
      for (const side of SIDES) {
        c.worn((s) => s.as('leather').strap(overShoulder(c, side * 0.15, s2[1] - 0.02), 0.06, 0.018, '#4f6d3a'));
        c.worn((s) => s.as('bare').box(0.07, 0.05, 0.03, 0.01, '#c9a227', { at: off(front(c, side * 0.15, s2[1] + 0.05), 0.012) }), { rigid: true });
      }
      c.part('spine2', (s) => {
        // A bedroll on top, a tin mug and buckled straps.
        s.as('knit').capsule(0.06, 0.24, '#d9534f', { at: add(s2, 0, 0.335, -0.24), rot: [0, 0, PI / 2] });
        s.as('leather');
        for (const e of SIDES) {
          // Down over the flap and the pocket, tucked in at both ends.
          const down: [number, number][] = [[0.33, -0.302], [0.285, -0.318], [0.255, -0.342], [0.2, -0.346], [0.145, -0.342], [0.115, -0.312], [0.085, -0.312], [0.05, -0.338], [0, -0.341], [-0.045, -0.336], [-0.065, -0.305]];
          s.strap(down.map(([y, z]) => ({ p: add(s2, e * 0.085, y, z), n: [0, 0, -1] as V3 })), 0.032, 0.012, '#7a4b2a');
          s.torus(0.063, 0.01, '#7a4b2a', { at: add(s2, e * 0.085, 0.335, -0.24), rot: [0, PI / 2, 0] }, PI * 2, [5, 16]);
        }
        s.as('bare');
        for (const e of SIDES) s.box(0.042, 0.032, 0.014, 0.005, '#c9a227', { at: add(s2, e * 0.085, 0.17, -0.354) });
        s.cylinder(0.04, 0.036, 0.07, '#aab4c3', { at: add(s2, 0.2, 0.05, -0.24) }, 14);
        s.torus(0.022, 0.006, '#aab4c3', { at: add(s2, 0.248, 0.05, -0.24) }, PI * 2, [5, 12]);
        s.as('cloth').box(0.34, 0.36, 0.16, 0.07, '#6b8f47', { at: add(s2, 0, 0.12, -0.23) });
        s.box(0.3, 0.14, 0.05, 0.04, '#4f6d3a', { at: add(s2, 0, 0.2, -0.32) });
        s.box(0.22, 0.12, 0.04, 0.03, '#4f6d3a', { at: add(s2, 0, 0.0, -0.32) });
      });
      kneeBands(c, 'denim', '#d6a63c', 0.055, 0.022, '#fff0c2');
      mittens(c, '#ffffff', { size: 0.09, cuff: '#ffffff' });
      boots(c, '#7a4b2a', { sole: '#3b2414', lace: '#ffd166', height: 0.18, cuff: '#ffffff' });
    },
  },

  waddles: {
    id: 'waddles',
    palette: {
      head: '#272c45',
      torso: '#272c45',
      belly: '#272c45',
      upperArm: '#272c45',
      forearm: '#272c45',
      hand: '#272c45',
      thigh: '#272c45',
      shin: '#272c45',
      foot: '#ff9f1c',
    },
    surfaces: { head: 'feather', torso: 'feather', belly: 'feather', upperArm: 'feather', forearm: 'feather', hand: 'feather', thigh: 'feather', shin: 'feather', foot: 'skin' },
    body: { ...CHUNKY, legs: 0.52, arms: 0.85, chest: 1.45, hips: 1.4, legThick: 1.3 },
    inflate: { torso: 0.08, belly: 0.12, thigh: 0.06, upperArm: 0.02, forearm: 0.03 },
    scales: { handL: [1.3, 1.6, 0.6], handR: [1.3, 1.6, 0.6], footL: 1.7, footR: 1.7, head: 0.5 },
    build(c) {
      const R = 0.32;
      const H = headCenter(c, R, 0.5);
      const n = c.bone('neck');
      c.head(H, R);
      c.part('head', (s) => {
        s.as('feather').sphere(R, '#272c45', { at: H }, [30, 22]);
        // Golden ear patches.
        for (const side of SIDES) s.sphere(0.075, '#ffb52e', { at: add(H, side * R * 0.83, -R * 0.12, R * 0.38), scale: [0.55, 1.35, 0.9] }, [14, 10]);
        // White face mask and an orange beak.
        s.as('fur', 0.008).sphere(R * 0.85, '#f7f9fc', { at: add(H, 0, -R * 0.08, R * 0.38), scale: [1.05, 0.95, 0.8] }, [26, 18]);
        s.as('plastic');
        for (const side of SIDES) s.sphere(0.009, '#8a4a00', { at: add(H, side * 0.028, -R * 0.135, R * 1.075) }, [6, 5]);
        s.cone(0.07, 0.15, '#ff9f1c', { at: add(H, 0, -R * 0.2, R * 1.02), rot: [PI / 2, 0, 0], scale: [1.4, 1, 0.75] });
        s.sphere(0.06, '#ff9f1c', { at: add(H, 0, -R * 0.2, R * 0.92), scale: [1.5, 0.75, 0.9] });
      });
      c.face('head', add(H, 0, -R * 0.08, R * 0.38), R * 0.85, { eyes: 'bead', iris: '#2b2d52', brow: '#272c45', moods: MOODS.waddles, mouthY: 0.74, browThick: 1.1, lid: '#f7f9fc', blush: '#ff8fab', size: 0.15, gap: 0.21, y: 0.4 }, { scale: [1.05, 0.95, 0.8] });
      // Striped red beanie with a springy pom-pom.
      c.part('head', (s) => {
        s.as('knit').shell(R * 1.06, '#e63946', [0, PI * 2], [0, 1.02], { at: add(H, 0, 0.03, -0.01) });
        s.torus(R * 0.98, 0.045, '#ffffff', { at: add(H, 0, R * 0.52, -0.01), rot: [PI / 2, 0, 0] }, PI * 2, [8, 30]);
        s.torus(R * 0.78, 0.035, '#ffffff', { at: add(H, 0, R * 0.8, -0.01), rot: [PI / 2, 0, 0] }, PI * 2, [8, 28]);
      });
      c.spring('head', add(H, 0, R * 1.08, -0.01), (s) => s.as('fur', 0.035).sphere(0.07, '#ffffff', { at: [0, 0.05, 0] }), { stiffness: 120, damping: 5, gain: 0.03, limit: 0.6 });
      // Teal and yellow striped scarf with a flapping end.
      c.part('spine3', (s) => {
        s.as('knit').torus(0.21, 0.07, '#14c9b0', { at: add(n, 0, -0.02, 0.0), rot: [PI / 2 - 0.1, 0, 0], scale: [1.15, 1, 1] }, PI * 2, [10, 26]);
        s.torus(0.215, 0.03, '#ffd166', { at: add(n, 0, -0.02, 0.0), rot: [PI / 2 - 0.1, 0, 0], scale: [1.17, 1, 1.02] }, PI * 2, [6, 26]);
      });
      c.spring('spine3', add(n, -0.12, -0.04, 0.2), (s) => {
        s.as('knit').box(0.1, 0.28, 0.035, 0.015, '#14c9b0', { at: [0, -0.12, 0] });
        // A fringe.
        for (let k = -3; k <= 3; k++) s.capsule(0.007, 0.045, k % 2 ? '#ffd166' : '#14c9b0', { at: [k * 0.0145, -0.285, 0], rot: [0, 0, k * 0.05] });
        s.box(0.105, 0.04, 0.04, 0.012, '#ffd166', { at: [0, -0.1, 0] });
        s.box(0.105, 0.04, 0.04, 0.012, '#ffd166', { at: [0, -0.2, 0] });
      }, { stiffness: 50, damping: 4, gain: 0.04, limit: 0.8, droop: 0.1 });
      // A big round white tummy.
      const sp1 = c.bone('spine1');
      c.part('spine1', (s) => s.as('fur', 0.012).sphere(0.27, '#f7f9fc', { at: add(sp1, 0, 0.0, 0.175), scale: [1.0, 1.3, 0.6] }, [28, 20]));
      // Little tail and webbed orange feet.
      const hp = c.bone('hips');
      c.part('hips', (s) => {
        s.as('feather');
        // Plumage inside the hips, so the white tummy never shows through where a leg swings away from the body.
        s.sphere(0.2, '#272c45', { at: add(hp, 0, 0.02, -0.02), scale: [1.25, 1.1, 0.8] });
        for (const k of [-1, 0, 1]) s.cone(0.07, 0.2 - Math.abs(k) * 0.03, '#272c45', { at: add(hp, k * 0.07, -0.04, -0.2), rot: [-2.2, 0, k * 0.35], scale: [1.2, 1, 0.45] }, 9);
      });
      for (const side of SIDES) {
        const bone = side > 0 ? 'footL' : 'footR';
        const f = c.bone(bone);
        c.part(bone, (s) => {
          s.as('skin').sphere(0.13, '#ff9f1c', { at: [f[0], 0.05, f[2] + 0.1], scale: [1.1, 0.42, 1.5] });
          for (const dx of [-0.07, 0, 0.07]) s.sphere(0.045, '#ff8c00', { at: [f[0] + dx, 0.035, f[2] + 0.28], scale: [1, 0.6, 1.2] });
          s.as('plastic');
          for (const dx of [-0.07, 0, 0.07]) s.cone(0.014, 0.05, '#5a3a16', { at: [f[0] + dx, 0.03, f[2] + 0.345], rot: [PI / 2 + 0.25, 0, 0] }, 6);
        });
      }
    },
  },
};

/**
 * Paint-bot looks: one chunky friendly robot toy in its team's colour, varied by the bot's seed (hats, antennas,
 * backpacks, goggles, visor colour). The big round head carries a large visor screen showing expressions, readable
 * from across the map.
 */
export const VISOR_TINTS = ['#59d0ff', '#9dff8a', '#ffd166', '#ff9ff3'];

export function botLookSpec(v: BotVariant, paint: string): LookSpec {
  const tc = paint;
  const shell = '#f6f3ee';
  const dark = '#2b2f4a';
  return {
    id: `bot:${paint}:${v.hat}:${v.antenna}:${v.backpack}:${v.goggles ? 1 : 0}`,
    palette: { head: shell, torso: tc, belly: tc, upperArm: shell, forearm: tc, hand: dark, thigh: shell, shin: tc, foot: dark },
    surfaces: { head: 'metal', torso: 'metal', belly: 'metal', upperArm: 'metal', forearm: 'metal', hand: 'rubber', thigh: 'metal', shin: 'metal' },
    hidden: ['hand', 'foot'],
    body: { ...CHUNKY, legs: 0.66, torso: 0.78, chest: 1.3, armThick: 1.45, legThick: 1.45 },
    inflate: { torso: 0.04, belly: 0.05, upperArm: 0.03, forearm: 0.04, shin: 0.035, thigh: 0.03 },
    scales: { handL: 1.25, handR: 1.25, footL: 1.5, footR: 1.5, head: 0.5 },
    build(c) {
      const R = 0.3;
      const H = headCenter(c, R, 0.55);
      const s3 = c.bone('spine3');
      const s2 = c.bone('spine2');
      c.head(H, R);
      c.part('head', (s) => {
        s.as('metal').sphere(R, shell, { at: H, scale: [1.08, 0.96, 1] }, [30, 22]);
        // Vents and an access hatch at the back.
        s.as('plastic');
        for (let k = 0; k < 3; k++) s.box(0.16, 0.014, 0.02, 0.005, dark, { at: add(H, 0, -0.1 - k * 0.032, -R * (0.95 - k * 0.045)), rot: [0.35 + k * 0.1, 0, 0] });
        s.as('bare');
        for (const side of SIDES) for (const k of [0.5, -0.5]) s.sphere(0.015, '#aab4c3', { at: add(H, side * R * 0.93, k * R * 0.85, R * 0.32) }, [8, 6]);
        s.as('metal');
        // The team band stops either side of the visor.
        s.torus(R * 1.02, 0.028, tc, { at: H, rot: [PI / 2, 0, PI / 2 + 0.95], scale: [1, 1, 1] }, PI * 2 - 1.9, [6, 28]);
        // The visor's dark frame and team-coloured ear discs.
        s.as('plastic').box(0.52, 0.33, 0.2, 0.09, dark, { at: add(H, 0, -0.01, R * 0.73) });
        for (const side of SIDES) {
          s.as('metal').cylinder(0.085, 0.085, 0.07, tc, { at: add(H, side * R * 1.06, 0, 0), rot: [0, 0, PI / 2] });
          s.as('bare').cylinder(0.045, 0.045, 0.03, '#ffd166', { at: add(H, side * R * 1.15, 0, 0), rot: [0, 0, PI / 2] });
        }
        if (v.goggles) {
          // The strap lies on the shell, rising from the back of the head to the lenses.
          const band: Spot[] = Array.from({ length: 30 }, (_, i) => {
            const t = (i / 30) * PI * 2;
            const up = 0.42 + 0.22 * Math.cos(t);
            const flat = Math.sqrt(1 - up * up);
            const d: V3 = [flat * Math.sin(t) * 1.08, up * 0.96, flat * Math.cos(t)];
            const l = Math.hypot(...d);
            return { p: add(H, d[0] * R, d[1] * R, d[2] * R), n: [d[0] / l, d[1] / l, d[2] / l] };
          });
          s.as('leather').strap(band, 0.045, 0.012, dark, true);
          for (const side of SIDES) s.cylinder(0.065, 0.065, 0.05, '#59d0ff', { at: add(H, side * 0.09, R * 0.6, R * 0.68), rot: [PI / 2 - 0.7, 0, 0] });
        }
        if (v.hat === 'bucket') {
          s.as('cloth');
          s.cylinder(0.22, 0.26, 0.15, '#7ea16b', { at: add(H, 0, R * 0.78, 0) });
          s.cylinder(0.38, 0.38, 0.025, '#6a8c58', { at: add(H, 0, R * 0.55, 0) });
        } else if (v.hat === 'beanie') {
          s.as('knit').shell(R * 1.1, tc, [0, PI * 2], [0, 1.15], { at: add(H, 0, 0.02, 0) });
          s.torus(R * 0.98, 0.045, '#ffffff', { at: add(H, 0, R * 0.42, 0), rot: [PI / 2, 0, 0] }, PI * 2, [6, 28]);
          s.sphere(0.065, '#ffffff', { at: add(H, 0, R * 1.13, 0) });
        } else if (v.hat === 'party') {
          s.as('plastic').cone(0.15, 0.34, tc, { at: add(H, 0.05, R + 0.13, 0), rot: [0, 0, -0.2] });
          s.torus(0.13, 0.022, '#ffd23f', { at: add(H, 0.03, R + 0.02, 0), rot: [PI / 2, 0, -0.2] }, PI * 2, [6, 20]);
          s.sphere(0.05, '#ffd23f', { at: add(H, 0.09, R + 0.3, 0) });
        }
      });
      c.screen('head', add(H, 0, -0.01, R * 0.73 + 0.102), 0.44, 0.26, 1.2);
      if (v.hat === 'propeller') {
        c.part('head', (s) => {
          s.shell(R * 1.08, tc, [0, PI * 2], [0, 0.95], { at: add(H, 0, 0.02, 0) });
          s.cylinder(0.014, 0.014, 0.07, '#8a94a6', { at: add(H, 0, R + 0.06, 0) });
        });
        c.spring('head', add(H, 0, R + 0.1, 0), (s) => {
          s.box(0.36, 0.014, 0.065, 0.007, '#ffd23f', { rot: [0.25, 0, 0] });
          s.box(0.065, 0.014, 0.36, 0.007, '#ffd23f', { rot: [0, 0, 0.25] });
        }, { spin: 5, stiffness: 200, damping: 8, gain: 0.01, limit: 0.3 });
      } else if (v.hat === 'crown') {
        c.spring('head', add(H, 0, R * 0.82, 0), (s) => {
          s.cylinder(0.14, 0.13, 0.09, '#ffc300', { at: [0, 0.04, 0] }, 18, true);
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * PI * 2;
            s.cone(0.035, 0.09, '#ffc300', { at: [Math.sin(a) * 0.135, 0.12, Math.cos(a) * 0.135] });
          }
        }, { stiffness: 90, damping: 4, gain: 0.025, limit: 0.4 }, 'shiny');
      }
      const antennas = v.antenna === 'double' ? [0.13, -0.13] : v.antenna === 'single' ? [0.14] : [];
      for (const x of antennas) {
        const base = add(H, x, R * 0.85, -0.03);
        const stalk = c.spring('head', base, (s) => s.cylinder(0.012, 0.016, 0.16, '#8a94a6', { at: [0, 0.08, 0], rot: [0, 0, -x * 1.5] }), { stiffness: 90, damping: 4, gain: 0.03, limit: 0.6 });
        c.spring('head', add(base, -x * 0.2, 0.16, 0), (s) => s.sphere(0.045, tc), { parent: stalk, stiffness: 60, damping: 3, gain: 0.03, limit: 0.6 }, 'glow');
      }
      if (v.backpack === 'tank')
        c.part('spine2', (s) => {
          s.as('metal').capsule(0.12, 0.22, tc, { at: add(s2, 0, 0.08, -0.25) });
          s.as('bare');
          for (const dy of [0.0, 0.16]) s.torus(0.122, 0.012, '#aab4c3', { at: add(s2, 0, dy, -0.25), rot: [PI / 2, 0, 0] }, PI * 2, [5, 22]);
          s.torus(0.04, 0.009, '#ffd166', { at: add(s2, 0, 0.37, -0.25), rot: [PI / 2, 0, 0] }, PI * 2, [5, 14]);
          s.as('rubber');
          s.cylinder(0.035, 0.035, 0.08, dark, { at: add(s2, 0, 0.32, -0.25) });
        });
      else if (v.backpack === 'jetpack')
        c.part('spine2', (s) => {
          s.as('metal').box(0.32, 0.34, 0.14, 0.05, '#8a94a6', { at: add(s2, 0, 0.08, -0.23) });
          for (const side of SIDES) s.cylinder(0.06, 0.045, 0.13, '#ff7a1a', { at: add(s2, side * 0.09, -0.14, -0.25) });
        });
      // Chunky shoulder bumpers and a chest badge in the team colour.
      c.part('spine3', (s) => {
        s.as('metal');
        for (const side of SIDES) s.sphere(0.12, shell, { at: add(s3, side * 0.27, 0.06, 0), scale: [1, 0.8, 1] });
        s.as('bare');
        for (const side of SIDES) s.cylinder(0.026, 0.026, 0.02, '#aab4c3', { at: add(s3, side * 0.3, 0.155, 0), rot: [0, 0, -side * 0.25] }, 6);
        // A chest plate with bolted corners, vents beside the badge.
        s.as('metal').box(0.36, 0.25, 0.08, 0.05, tc, { at: add(s3, 0, -0.1, 0.165) });
        s.as('bare');
        for (const ex of SIDES) for (const ey of SIDES) s.sphere(0.012, '#aab4c3', { at: add(s3, ex * 0.145, -0.1 + ey * 0.09, 0.205) }, [7, 5]);
        s.as('plastic');
        for (let k = 0; k < 3; k++) s.box(0.08, 0.013, 0.014, 0.004, dark, { at: add(s3, -0.085, -0.07 - k * 0.03, 0.206) });
        s.as('metal').cylinder(0.07, 0.07, 0.03, shell, { at: add(s3, 0.08, -0.1, 0.208), rot: [PI / 2, 0, 0] });
        s.star(0.045, tc, { at: add(s3, 0.08, -0.1, 0.228), scale: [1, 1, 0.4] });
      });
      // Rubber gaiters over the knee seams.
      kneeBands(c, 'rubber', dark, 0.085, 0.026);
      // A belt over the waist seam.
      const hp = c.bone('hips');
      const beltY = hp[1] + 0.085;
      c.worn((s) => s.as('rubber').strap(waist(c, beltY), 0.08, 0.026, dark, true));
      c.worn((s) => s.as('bare').box(0.1, 0.085, 0.04, 0.02, '#ffd166', { at: off(hip(c, 0, beltY), 0.022) }), { rigid: true });
      mittens(c, tc, { size: 0.09, cuff: shell, of: 'metal', cuffOf: 'metal', seam: dark });
      boots(c, dark, { sole: '#1a1d30', toe: tc, height: 0.16, width: 0.22, of: 'rubber', toeOf: 'metal', bolts: '#aab4c3' });
    },
  };
}
