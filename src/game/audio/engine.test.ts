import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOUND } from '../../config/constants';
import { RENDER_ORDER, renderTake, soundDef, type SoundId } from './catalog';
import { ceilingCurve, SoundEngine } from './engine';

/** Just enough of Web Audio to run the engine: every node is the same dummy, buffers hold samples. */
const stopped: number[] = [];
const param = () => ({ value: 0, setTargetAtTime() {} });
const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(), playbackRate: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {}, disconnect() {}, start() {}, stop: (t: number) => stopped.push(t) });
class FakeContext {
  state = 'running';
  currentTime = 1;
  sampleRate = 48000;
  destination = node();
  createGain = node;
  createDynamicsCompressor = node;
  createBiquadFilter = node;
  createWaveShaper = node;
  createStereoPanner = node;
  createBufferSource = node;
  createBuffer(_c: number, n: number) {
    const d = new Float32Array(n);
    return { duration: n / 32000, getChannelData: () => d };
  }
}
const events: Record<string, () => void> = {};
let workers: FakeWorker[] = [];
let mode: 'works' | 'breaks' | 'silent' = 'works';
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  onmessageerror = null;
  gone = false;
  asked: string[] = [];
  constructor() {
    workers.push(this);
  }
  postMessage(job: { id: SoundId; take: number }) {
    this.asked.push(`${job.id}#${job.take}`);
    // (The third job kills the breaking one.)
    if (mode === 'silent') return;
    const broken = mode === 'breaks' && this.asked.length === 3;
    setTimeout(() => (this.gone ? undefined : broken ? this.onerror?.({ preventDefault() {} }) : this.onmessage?.({ data: { ...job, data: new Float32Array(8), ms: 1 } })), 1);
  }
  terminate() {
    this.gone = true;
  }
}
const doc = { hidden: false, addEventListener: (n: string, f: () => void) => void (events[n] = f) };

beforeEach(() => {
  workers = [];
  mode = 'works';
  doc.hidden = false;
  stopped.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('window', { AudioContext: FakeContext, addEventListener: (n: string, f: () => void) => void (events[n] = f) });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const start = async () => {
  const e = new SoundEngine();
  e.unlock();
  await vi.advanceTimersByTimeAsync(3000);
  return e;
};

describe('rendering', () => {
  it('has every take made once in the worker, the common sounds first, and lets the worker go', async () => {
    const e = await start();
    expect(e.inspect()).toMatchObject({ ready: true, by: 'worker', waiting: 0 });
    const all = RENDER_ORDER.flatMap((id) => Array.from({ length: soundDef(id).takes }, (_, k) => `${id}#${k}`));
    expect(workers).toHaveLength(1);
    expect(workers[0].asked).toEqual(all);
    expect(workers[0].gone).toBe(true);
    const place = (id: SoundId) => RENDER_ORDER.indexOf(id);
    for (const early of ['shot.starter', 'step.grass.hard', 'voice.bot.hit'] as const) for (const late of ['flag.capture', 'step.water.soft', 'mine.fizzle'] as const) expect(place(early)).toBeLessThan(place(late));
  });
  it('carries on between frames when the worker breaks half way, missing nothing', async () => {
    mode = 'breaks';
    const e = await start();
    await vi.advanceTimersByTimeAsync(20000);
    expect(e.inspect()).toMatchObject({ ready: true, by: 'slices' });
    for (const id of ['shot.starter', 'flag.drop'] as const) e.play(id);
    expect(e.log.map((l) => l.state)).toEqual(['played', 'played']);
  });
  it('gives up on a worker that never answers', async () => {
    mode = 'silent';
    const e = await start();
    expect(e.ready).toBe(false);
    await vi.advanceTimersByTimeAsync(SOUND.workerPatience * 1000 + 20000);
    expect(e.inspect()).toMatchObject({ ready: true, by: 'slices' });
  });
  it('works where there are no workers at all', async () => {
    vi.stubGlobal('Worker', undefined);
    const e = await start();
    await vi.advanceTimersByTimeAsync(20000);
    expect(e.inspect()).toMatchObject({ ready: true, by: 'slices' });
  });
  it('renders nothing with the sound Off until it is turned on', async () => {
    const e = new SoundEngine();
    e.setLevel('off');
    e.unlock();
    await vi.advanceTimersByTimeAsync(3000);
    expect(workers).toHaveLength(0);
    e.setLevel('low');
    await vi.advanceTimersByTimeAsync(3000);
    expect(e.ready).toBe(true);
  });
});

describe('kept-going sounds', () => {
  it('stop when the page is hidden or left, when the sound goes Off, and when the scene lets go', async () => {
    const e = await start();
    const hold = () => {
      e.sustain('hose0', 'loop.hose');
      e.sustain('spin', 'loop.spin');
      expect(e.inspect().sustained).toHaveLength(2);
      stopped.length = 0;
    };
    const gone = () => {
      expect(e.inspect().sustained).toEqual([]);
      expect(stopped).toHaveLength(2);
    };
    hold();
    events.visibilitychange(); // still showing: nothing happens
    expect(e.inspect().sustained).toHaveLength(2);
    doc.hidden = true;
    events.visibilitychange();
    gone();
    // A straggling frame can't start it again; back on screen it can.
    e.sustain('hose0', 'loop.hose');
    expect(e.inspect().sustained).toEqual([]);
    doc.hidden = false;
    hold();
    events.pagehide();
    gone();
    hold();
    e.setLevel('off');
    gone();
    e.setLevel('full');
    hold();
    e.releaseAll();
    gone();
  });
});

it('the worker gives the same samples as the page would', async () => {
  const sent: { data: Float32Array }[] = [];
  vi.stubGlobal('postMessage', (m: { data: Float32Array }) => sent.push(m));
  await import('./renderWorker');
  const w = globalThis as unknown as { onmessage: (e: { data: { id: SoundId; take: number } }) => void };
  w.onmessage({ data: { id: 'shot.starter', take: 1 } });
  expect(sent[0].data).toEqual(renderTake('shot.starter', 1));
});

it('nothing gets past the ceiling, and ordinary levels go through untouched', () => {
  const c = ceilingCurve();
  expect(Math.max(...c)).toBeLessThanOrEqual(0.981);
  expect(Math.min(...c)).toBeGreaterThanOrEqual(-0.981);
  const through = (v: number) => c[Math.round(((v / 2 + 1) / 2) * (c.length - 1))];
  for (const v of [-0.75, -0.3, 0, 0.5, 0.79]) expect(through(v)).toBeCloseTo(v, 2);
});
