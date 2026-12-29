import { renderTake, type SoundId } from './catalog';

/** Renders sounds off the main thread, one take per message, so the game never misses a frame for it (engine.ts). */
export interface RenderJob {
  id: SoundId;
  take: number;
}
export interface RenderedTake extends RenderJob {
  data: Float32Array;
  ms: number;
}
const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<RenderJob>) => void) | null; postMessage(m: RenderedTake, transfer: Transferable[]): void };
scope.onmessage = (e) => {
  const { id, take } = e.data;
  const t0 = performance.now();
  const data = renderTake(id, take);
  scope.postMessage({ id, take, data, ms: performance.now() - t0 }, [data.buffer as ArrayBuffer]);
};
