import type { CharacterDef, SkillId } from '../../game/characters/characters';
import type { BotFace } from '../../game/characters/botVariants';
import type { Special } from '../../game/characters/CharacterRig';

/**
 * What a character does on the character page's stage (pure: time in, one moment out): dropping in, standing in its
 * own way, shooting paint at the screen, its special move, and a little dance when picked. The stage is at the
 * origin; the viewer is down +z, and yaw π faces them.
 */
export type Act = 'enter' | 'pose' | 'shoot' | 'special' | 'picked';

export interface ActFrame {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouched: boolean;
  aiming: boolean;
  /** Standing in its signature stance. */
  stance: boolean;
  special: Special;
  shielded: boolean;
  face: BotFace;
  /** Paintballs fired since the act began. */
  shots: number;
  /** Paintballs thrown at it since the act began (for the bubble to bounce). */
  incoming: number;
  /** Seconds since a stomp landed (-1: none), how big the bounce pad is (0: none) and how squashed. */
  ring: number;
  pad: number;
  squash: number;
  /** Crackling with power (0 to 1). */
  aura: number;
}

const FACING = Math.PI;
/** Sliding on a tummy: the swimming clip floats, so the figure goes down to meet the floor. */
export const SLIDE_Y = -0.33;
export const restFrame = (): ActFrame => ({
  x: 0, y: 0, z: 0, yaw: FACING, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true, crouched: false, aiming: false, stance: false,
  special: 'none', shielded: false, face: 'happy', shots: 0, incoming: 0, ring: -1, pad: 0, squash: 0, aura: 0,
});

/** How long each act lasts (s). */
export const ACT_TIME: Record<Act, number> = { enter: 0.8, pose: 4.2, shoot: 2.6, special: 3, picked: 1 };
/** What plays when nobody touches anything. */
export const SHOW: readonly Act[] = ['pose', 'shoot', 'pose', 'special'];

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const within = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const inside = (t: number, a: number, b: number) => t >= a && t < b;

/** A jump from `a` to `b` (s), `h` high: writes height, speed and whether it is in the air. */
function jump(f: ActFrame, t: number, a: number, b: number, h: number): void {
  if (!inside(t, a, b)) return;
  const k = (t - a) / (b - a);
  f.y = Math.max(f.y, 4 * h * k * (1 - k));
  f.vy = (4 * h * (1 - 2 * k)) / (b - a);
  f.grounded = false;
}

const SPECIALS: Record<SkillId, (f: ActFrame, t: number) => void> = {
  // Crouch, narrow the eyes, and a somersault towards you.
  pounce(f, t) {
    f.crouched = t < 0.55;
    f.face = t < 0.55 ? 'determined' : 'cheer';
    jump(f, t, 0.6, 1.35, 1.05);
    f.special = inside(t, 0.6, 1.25) ? 'pounce' : 'none';
    f.z = 0.5 * within(t, 0.6, 1.35) * (1 - within(t, 1.9, 2.6));
    f.vz = inside(t, 1.9, 2.6) ? -0.7 : 0;
    f.crouched ||= inside(t, 1.35, 1.6);
    f.stance = t > 2.6;
  },
  stomp(f, t) {
    f.face = t < 0.35 ? 'determined' : 'cheer';
    f.crouched = t < 0.35;
    jump(f, t, 0.4, 1.0, 0.85);
    f.special = inside(t, 0.95, 1.5) ? 'stomp' : 'none';
    f.ring = t >= 1 ? t - 1 : -1;
    f.crouched ||= inside(t, 1, 1.45);
    f.stance = t > 2.4;
  },
  superJump(f, t) {
    f.face = 'cheer';
    f.crouched = t < 0.25;
    if (inside(t, 0.3, 2.5)) {
      const up = within(t, 0.3, 0.75);
      const down = within(t, 1.9, 2.5);
      f.y = 1.0 * (1 - (1 - up) ** 2) * (1 - down * down) + Math.sin(t * 7) * 0.05 * up * (1 - down);
      f.vy = t < 0.75 ? 3 : t > 1.9 ? -1.8 : 0;
      f.grounded = false;
      f.special = 'hover';
      f.yaw = FACING + Math.sin((t - 0.3) * 3.2) * 0.9;
    }
    f.stance = t > 2.6;
  },
  bubbleShield(f, t) {
    f.special = t < 0.5 ? 'cast' : 'none';
    f.shielded = inside(t, 0.25, 2.75);
    f.incoming = Math.floor(within(t, 0.5, 2.3) * 9);
    f.face = f.shielded ? 'cheer' : 'determined';
    f.stance = t > 0.6;
  },
  overclock(f, t) {
    f.special = t < 0.45 ? 'cast' : 'none';
    f.aura = within(t, 0.1, 0.4) * (1 - within(t, 2.4, 2.8));
    f.face = 'cheer';
    f.aiming = true;
    f.shots = Math.floor(within(t, 0.55, 2.45) * 24);
    f.yaw = FACING + Math.sin(t * 5) * 0.55;
    f.stance = t > 2.6;
  },
  bouncePad(f, t) {
    f.special = t < 0.4 ? 'cast' : 'none';
    f.face = t < 0.4 ? 'determined' : 'cheer';
    f.pad = within(t, 0.15, 0.4) * (1 - within(t, 2.75, 3));
    const top = 0.27 * f.pad;
    for (const [a, b, h] of [[0.45, 0.95, 0.35], [0.95, 1.7, 0.85], [1.7, 2.55, 1.1]] as const) {
      jump(f, t, a, b, h);
      if (inside(t, b, b + 0.22)) f.squash = 1 - (t - b) / 0.22;
    }
    f.y += top;
    // A whole turn in the air on the biggest one.
    f.yaw = FACING + within(t, 1.75, 2.45) * Math.PI * 2;
    f.stance = t > 2.65;
  },
  // A lap round the podium on his tummy.
  bellySlide(f, t) {
    const k = within(t, 0.35, 2.15);
    f.face = t < 0.35 ? 'determined' : 'cheer';
    f.crouched = t < 0.35;
    if (k > 0 && k < 1) {
      const a = k * Math.PI * 2;
      const r = 0.62 * Math.sin(Math.PI * clamp01(k * 1.02)) ** 0.5;
      f.x = Math.sin(a) * r;
      f.z = Math.cos(a) * r - r * 0.25;
      f.special = 'slide';
      f.y = SLIDE_Y * Math.min(1, k * 8, (1 - k) * 8);
      f.yaw = -Math.PI / 2 + a;
      f.vx = Math.cos(a) * 3;
      f.vz = -Math.sin(a) * 3;
    } else if (k >= 1) jump(f, t, 2.15, 2.5, 0.25);
    f.stance = t > 2.5;
  },
};

/** How each skill's owner shoots: what the body does meanwhile. */
function shoot(f: ActFrame, t: number, c: CharacterDef): void {
  const end = ACT_TIME.shoot - 0.45;
  f.aiming = true;
  f.face = t < end ? 'determined' : 'happy';
  const k = within(t, 0.35, end);
  f.shots = Math.floor(k * (end - 0.35) * c.fireRate);
  const swing = t < end ? Math.sin((t - 0.35) * (1.6 + c.fireRate * 0.3)) * within(t, 0, 0.35) : 0;
  f.yaw = FACING + swing * 0.6;
  f.pitch = 0.05 + Math.sin(t * 2.3) * 0.08;
  if (c.skill === 'pounce') f.crouched = inside(t, 0.2, end);
  if (c.skill === 'superJump') {
    const hop = (t - 0.35) % 0.5;
    if (inside(t, 0.35, end - 0.2)) jump(f, hop, 0, 0.42, 0.2);
  }
  f.stance = t > end + 0.1;
}

/** The moment `t` seconds into an act. */
export function actFrame(c: CharacterDef, act: Act, t: number): ActFrame {
  const f = restFrame();
  switch (act) {
    case 'enter': {
      const fall = clamp01(t / 0.38);
      f.y = 1.7 * (1 - fall * fall);
      f.grounded = fall >= 1;
      f.vy = f.grounded ? 0 : -6;
      f.crouched = inside(t, 0.38, 0.6);
      f.face = 'cheer';
      f.ring = t >= 0.38 ? t - 0.38 : -1;
      break;
    }
    case 'pose':
      f.stance = true;
      break;
    case 'shoot':
      shoot(f, t, c);
      break;
    case 'special':
      SPECIALS[c.skill](f, t);
      break;
    case 'picked':
      f.face = 'cheer';
      f.special = 'dance';
      break;
  }
  return f;
}
