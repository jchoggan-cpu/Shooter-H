import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOUND } from '../../config/constants';
import { RENDER_ORDER, renderTake, soundDef, type SoundId } from './catalog';
import { ceilingCurve, SoundEngine } from './engine';

/** Just enough of Web Audio to run the engine: every node is the same dummy, buffers hold samples. */
const stopped: number[] = [];
const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} });
const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(), playbackRate: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {}, disconnect() {}, start() {}, stop: (t: number) => stopped.push(t) });
/** What the fakes pretend: does the audio clock move, what comes out, what a new context's state is. */
const world = { moves: true, out: 0.5, state: 'running', resumes: true };
let contexts: FakeContext[] = [];
class FakeContext {
  state = world.state;
  private readonly born = performance.now();
  get currentTime() {
    return 1 + (world.moves ? (performance.now() - this.born) / 1000 : 0);
  }
  constructor(readonly options?: AudioContextOptions) {
    contexts.push(this);
  }
  resume() {
    if (world.resumes) this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  createAnalyser = () => ({ ...node(), fftSize: 0, getFloatTimeDomainData: (a: Float32Array) => a.fill(world.out) });
  createOscillator = node;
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
  contexts = [];
  Object.assign(world, { moves: true, out: 0.5, state: 'running', resumes: true });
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

describe('a phone that loses its sound', () => {
  const secs = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);
  const shoot = (e: SoundEngine) => {
    e.log.length = 0;
    e.play('shot.starter');
    return e.log[0]?.state;
  };

  it('has the first sounds soon even if the worker never answers', async () => {
    mode = 'silent';
    const e = await start(); // (3 s)
    expect(e.inspect().by).toBe('worker');
    for (const id of ['shot.starter', 'splat.soft', 'splat.person', 'switch.splatShot'] as const) {
      e.log.length = 0;
      e.play(id);
      expect(e.log[0].state).toBe('played');
    }
    await secs(SOUND.workerPatience + 20);
    expect(e.ready).toBe(true);
  });
  it('takes the worker\'s late copies of them without losing count', async () => {
    mode = 'silent';
    const e = await start();
    mode = 'works';
    const w = workers[0];
    w.asked.length = 0;
    const post = w.postMessage.bind(w);
    // The two it was sitting on come at last; from then on it works.
    post({ id: RENDER_ORDER[0], take: 0 });
    post({ id: RENDER_ORDER[0], take: 1 });
    await secs(40);
    expect(e.inspect()).toMatchObject({ ready: true, waiting: 0, errors: 0 });
  });

  it('does not cut sound that works after an alarm that is over', async () => {
    const e = await start();
    world.out = 0;
    for (let k = 0; k < 20; k++) {
      shoot(e);
      await secs(0.25);
    }
    expect(e.inspect().wrong).toBe('silent');
    world.out = 0.4; // heard again, just as the tap comes
    e.unlock();
    expect(contexts).toHaveLength(1);
    expect(e.inspect().dead).toBe(false);
  });
  it('tests again before calling a busy page stuck', async () => {
    const e = await start();
    world.out = 0;
    const r = e.test();
    await secs(SOUND.testGiveUp / 2 + 0.5); // nothing caught the first time
    world.out = 0.3;
    await secs(1);
    expect(await r).toMatchObject({ ok: true, dead: false });
    expect(e.log.filter((l) => l.id === 'shot.starter')).toHaveLength(6);
  });

  it('opens a new output at the next tap when the clock stands still, and keeps its sounds', async () => {
    const e = await start();
    await secs(5);
    expect(e.inspect()).toMatchObject({ dead: false, rebuilds: 0 });
    e.unlock();
    expect(contexts).toHaveLength(1);
    world.moves = false;
    await secs(SOUND.stallTime + 0.6);
    expect(e.inspect().dead).toBe(true);
    expect(contexts).toHaveLength(1); // not before a tap
    e.unlock();
    world.moves = true;
    expect(contexts).toHaveLength(2);
    expect(contexts[0].state).toBe('closed');
    expect(e.inspect()).toMatchObject({ dead: false, rebuilds: 1, ready: true });
    expect(shoot(e)).toBe('played');
  });
  it('does the same when sounds play but nothing, or no number, comes out', async () => {
    for (const out of [0, NaN]) {
      contexts = [];
      world.out = 0.5;
      const e = await start();
      world.out = out;
      await secs(6);
      if (!out && !Number.isNaN(out)) {
        expect(e.inspect().dead).toBe(false); // silence with nothing playing is fine
        for (let k = 0; k < 20; k++) {
          shoot(e);
          await secs(0.25);
        }
      }
      expect(e.inspect().dead, `${out}`).toBe(true);
      e.unlock();
      expect(contexts).toHaveLength(2);
    }
  });
  it('gives up after a few, trying roomier buffers from the second on', async () => {
    world.moves = false;
    const e = await start();
    for (let k = 0; k < 20; k++) {
      await secs(2);
      e.unlock();
    }
    expect(contexts).toHaveLength(1 + SOUND.rebuilds);
    expect(contexts[1].options).toBeUndefined();
    expect(contexts[2].options).toEqual({ latencyHint: 'playback' });
  });
  it('looks away while the page is hidden, and wakes a paused output by itself when it is back', async () => {
    const e = await start();
    doc.hidden = true;
    world.moves = false;
    events.visibilitychange();
    await secs(30);
    expect(e.inspect().dead).toBe(false);
    contexts[0].state = 'interrupted';
    doc.hidden = false;
    world.moves = true;
    events.visibilitychange();
    expect(contexts[0].state).toBe('running');
    for (const back of ['pageshow', 'focus']) {
      contexts[0].state = 'suspended';
      events[back]();
      expect(contexts[0].state).toBe('running');
    }
    contexts[0].state = 'suspended'; // and without any event
    await secs(0.5);
    expect(contexts[0].state).toBe('running');
    expect(contexts).toHaveLength(1);
  });
  it('replaces an output that never starts, but only after several taps', async () => {
    world.state = 'suspended';
    world.resumes = false;
    const e = new SoundEngine();
    for (let k = 0; k < 4; k++) {
      e.unlock();
      await secs(0.05);
    }
    expect(contexts).toHaveLength(1); // one tap is several events
    await secs(4);
    world.state = 'running';
    e.unlock();
    expect(contexts).toHaveLength(2);
  });
  it('waits for a real gesture: a finger only going down makes no audio', () => {
    const nav = { userActivation: { hasBeenActive: false } };
    vi.stubGlobal('navigator', nav);
    const e = new SoundEngine();
    e.unlock();
    expect(contexts).toHaveLength(0);
    nav.userActivation.hasBeenActive = true;
    e.unlock();
    expect(contexts).toHaveLength(1);
  });

  it('plays on with places, loudness or speeds that are no numbers, and never throws into the game', async () => {
    const e = await start();
    for (const o of [{ x: NaN, y: 0, z: 0 }, { x: Infinity, y: 0, z: 1 }, { gain: NaN }, { rate: NaN }, { rate: Infinity, delay: NaN }]) {
      e.log.length = 0;
      e.play('shot.starter', o);
      expect(e.log[0], JSON.stringify(o)).toMatchObject({ state: 'played', pan: 0 });
      expect(e.log[0].gain).toBeGreaterThan(0);
    }
    e.listener.yaw = NaN;
    e.play('shot.starter', { x: 3, y: 0, z: 0 });
    expect(e.log.at(-1)).toMatchObject({ state: 'played', pan: 0 });
    (contexts[0] as unknown as { createGain: () => never }).createGain = () => {
      throw new Error('no more nodes');
    };
    expect(() => e.play('shot.starter')).not.toThrow();
    expect(e.inspect()).toMatchObject({ errors: 1, lastError: 'Error: no more nodes' });
  });

  it('says in one line what the Test sound button found', async () => {
    const e = await start();
    const tested = async () => {
      const r = e.test();
      await secs(SOUND.testGiveUp + 1);
      return r;
    };
    expect(await tested()).toMatchObject({ ok: true, text: expect.stringMatching(/media volume/), code: expect.stringMatching(/^running · 48000 Hz · \d+\/\d+ worker · clock ok · peak 0\.50$/) });
    world.out = 0;
    expect(await tested()).toMatchObject({ ok: false, dead: true, text: expect.stringMatching(/tap Test sound again/) });
    const mended = tested(); // the tap comes while it is still silent
    world.out = 0.5;
    expect((await mended).code).toMatch(/restarts 1/); // the next tap mended it
    world.moves = false;
    expect(await tested()).toMatchObject({ dead: true, code: expect.stringMatching(/clock stopped/) });
    world.moves = true;
    e.setLevel('off');
    expect((await tested()).text).toBe('Sound is Off. Pick Low or Full.');
  });
  it('says so when it has not started, or there is no speaker at all', async () => {
    world.state = 'suspended';
    world.resumes = false;
    const a = new SoundEngine().test();
    await secs(3);
    expect((await a).text).toMatch(/hasn't started yet/);
    vi.stubGlobal('window', { addEventListener() {} });
    const b = new SoundEngine().test();
    await secs(3);
    expect((await b).text).toMatch(/couldn't open the speaker/);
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
