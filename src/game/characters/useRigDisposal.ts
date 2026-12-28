import { useEffect } from 'react';

/**
 * Disposes `thing` when the component really unmounts (or `thing` changes). React's StrictMode runs effects twice in
 * development (mount, cleanup, mount); disposing on that first cleanup would stop a rig that is still on screen, so
 * the disposal waits a tick and is skipped if the effect mounted again.
 */
export function useDeferredDispose(thing: { dispose(): void } | null): void {
  useEffect(() => {
    if (!thing) return;
    const live = alive.get(thing) ?? 0;
    alive.set(thing, live + 1);
    return () => {
      alive.set(thing, (alive.get(thing) ?? 1) - 1);
      setTimeout(() => {
        if ((alive.get(thing) ?? 0) <= 0) {
          alive.delete(thing);
          thing.dispose();
        }
      }, 0);
    };
  }, [thing]);
}

const alive = new WeakMap<object, number>();
