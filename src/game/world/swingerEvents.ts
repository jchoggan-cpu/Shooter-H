import type { SwingerDef } from './mapTypes';

/** Moments worth a sound (a bell rung, a creaking swing): `index` is which thing, in map order. Soundscape.tsx listens. */
export const swingerEvents: { listener: ((index: number, kind: SwingerDef['kind'], x: number, y: number, z: number, strength: number) => void) | null } = { listener: null };
