import type { MatchRuntime } from '../match/matchRuntime';
import type { PlayerEye } from '../player/Player';
import { isOut } from '../match/splatState';

export interface WorldPerson {
  index: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  height: number;
  crouched: boolean;
}

/** Everyone in play as this device sees them (the match's people, or the lone player in Practice), refilled each frame. */
export class WorldPeople {
  readonly list: WorldPerson[] = [];
  count = 0;
  private readonly seen: Float64Array = new Float64Array(64).fill(NaN);

  update(match: MatchRuntime | null, eye: PlayerEye, dt: number): void {
    this.count = 0;
    if (match) {
      for (const p of match.participants) if (!isOut(p.state)) this.add(p.entry.index, p.feet, p.height, p.look.crouched || p.look.special === 'slide', dt);
    } else if (eye.ready) this.add(0, eye.feet, eye.position.y - eye.feet.y + 0.12, eye.position.y - eye.feet.y < 1.3, dt);
  }

  private add(index: number, feet: { x: number; y: number; z: number }, height: number, crouched: boolean, dt: number) {
    let q = this.list[this.count];
    if (!q) this.list.push((q = { index: 0, x: 0, y: 0, z: 0, vx: 0, vz: 0, height: 0, crouched: false }));
    this.count++;
    const o = (index % 32) * 2;
    const dx = feet.x - this.seen[o];
    const dz = feet.z - this.seen[o + 1];
    // A jump (a respawn, the first look) is no speed.
    const ok = dt > 1e-4 && Math.hypot(dx, dz) < 3;
    q.index = index;
    q.vx = ok ? Math.max(-12, Math.min(12, dx / dt)) : 0;
    q.vz = ok ? Math.max(-12, Math.min(12, dz / dt)) : 0;
    q.x = this.seen[o] = feet.x;
    q.y = feet.y;
    q.z = this.seen[o + 1] = feet.z;
    q.height = height;
    q.crouched = crouched;
  }
}
