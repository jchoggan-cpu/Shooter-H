import type { Vec3Like } from '../paint/ballistics';

/**
 * A hook for looks that react to paint flying past or into them (playground things, balls in a pit). The paint system
 * tells every listener each stretch a paintball flew (`length` m along the unit `dir`, already cut at whatever stopped
 * it). It never changes what the paint does, so host and guests always agree on hits.
 */
export type SweepListener = (from: Vec3Like, dir: Vec3Like, length: number, color: string) => void;
export const paintSweep = {
  listeners: new Set<SweepListener>(),
  add(fn: SweepListener): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  },
};
