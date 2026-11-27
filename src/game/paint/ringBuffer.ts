/**
 * Slot allocator for a fixed-size ring (pure): splats take the next slot, and once every slot is used the
 * oldest one is recycled. The renderer keeps one instance per slot, so placing a splat never allocates.
 */
export class RingSlots {
  readonly capacity: number;
  /** Splats placed since the start (or the last clear), including recycled ones. */
  total = 0;

  constructor(capacity: number) {
    if (!(Number.isInteger(capacity) && capacity > 0)) throw new Error('ring capacity must be a positive whole number');
    this.capacity = capacity;
  }

  /** Slots currently holding something. */
  get used(): number {
    return Math.min(this.total, this.capacity);
  }

  /** The slot for the next item (the oldest one once the ring is full). */
  next(): number {
    const slot = this.total % this.capacity;
    this.total++;
    return slot;
  }

  /** Slot of the item placed `age` items ago (0 = newest), or -1 if it has been recycled or never existed. */
  slotOf(age: number): number {
    if (age < 0 || age >= this.used) return -1;
    return (this.total - 1 - age) % this.capacity;
  }

  clear(): void {
    this.total = 0;
  }
}
