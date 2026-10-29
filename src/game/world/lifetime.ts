/**
 * Reference-counted GPU resources (glTF files, texture images) shared between maps.
 *
 * On a map switch the new map renders, and picks shared resources out of the cache, before the old
 * map's cleanup runs. Freeing on the old map's unmount would leave the new map drawing disposed,
 * untracked resources (three.js re-uploads them and they are never freed again). So each mounted user
 * holds a reference, and a resource is freed only once nobody holds it and nobody has rendered with it
 * for `delay` ms. That also covers StrictMode's dev double-mount and a new map still suspended on
 * other downloads (rendered, not yet mounted).
 */
export interface Lifetime<T> {
  /** Called while rendering: returns the cached value for `key`, creating it with `make` if needed. */
  use(key: string, make: () => T): T;
  /** Called on mount: one more holder. Re-registers `value` if it was freed meanwhile. */
  hold(key: string, value: T): void;
  /** Called on unmount: one fewer holder; frees after the delay if still unheld and unused. */
  release(key: string): void;
  /** Keys currently cached. */
  keys(): string[];
}

export function createLifetime<T>(free: (value: T, key: string) => void, delay = 2000, now = () => performance.now()): Lifetime<T> {
  const entries = new Map<string, { value: T; users: number; touched: number }>();
  return {
    use(key, make) {
      let e = entries.get(key);
      if (!e) entries.set(key, (e = { value: make(), users: 0, touched: 0 }));
      e.touched = now();
      return e.value;
    },
    hold(key, value) {
      let e = entries.get(key);
      if (!e || e.value !== value) entries.set(key, (e = { value, users: 0, touched: now() }));
      e.users++;
    },
    release(key) {
      const e = entries.get(key);
      if (!e || --e.users > 0) return;
      setTimeout(() => {
        if (e.users > 0 || entries.get(key) !== e || now() - e.touched < delay - 1) return;
        entries.delete(key);
        free(e.value, key);
      }, delay);
    },
    keys: () => [...entries.keys()],
  };
}
