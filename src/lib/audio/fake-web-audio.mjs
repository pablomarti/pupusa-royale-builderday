// Test doubles for the browser audio controller: a recording fake AudioContext,
// manual timers, a visibility-capable document, storage and fetch. No dependencies.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MIDI_BYTES = new Uint8Array(
  readFileSync(fileURLToPath(new URL('../../../public/audio/pupusa-royale.mid', import.meta.url))),
);

class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }
  setValueAtTime(value, time) {
    this.events.push(['set', value, time]);
  }
  linearRampToValueAtTime(value, time) {
    this.events.push(['linear', value, time]);
  }
  exponentialRampToValueAtTime(value, time) {
    if (value <= 0) throw new RangeError('exponential ramp target must be positive');
    this.events.push(['exp', value, time]);
  }
  cancelScheduledValues(time) {
    this.events.push(['cancel', time]);
  }
  /** Value of the most recent set/ramp, i.e. where automation ends up. */
  target() {
    for (let i = this.events.length - 1; i >= 0; i -= 1) if (this.events[i][0] !== 'cancel') return this.events[i][1];
    return this.value;
  }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outputs = [];
    this.disconnected = false;
  }
  connect(destination) {
    if (this.ctx.state === 'closed') throw new Error('context closed');
    this.outputs.push(destination);
    return destination;
  }
  disconnect() {
    this.disconnected = true;
    this.outputs = [];
  }
}

class FakeSource extends FakeNode {
  constructor(ctx, kind) {
    super(ctx, kind);
    this.startTime = undefined;
    this.stopTimes = [];
    this.onended = null;
    this.route = null;
    ctx.sources.push(this);
  }
  start(when = 0) {
    if (this.startTime !== undefined) throw new Error('start called twice');
    this.startTime = when;
    this.route = this.ctx.busOf(this); // index.ts wires the graph before start()
  }
  stop(when = 0) {
    if (this.startTime === undefined) throw new Error('stop before start');
    this.stopTimes.push(when);
  }
  get stopTime() {
    return this.stopTimes.length ? this.stopTimes[this.stopTimes.length - 1] : Infinity;
  }
  /** True if this source would still produce sound after time t. */
  soundsAfter(t) {
    return this.startTime !== undefined && this.stopTime > this.startTime && this.stopTime > t;
  }
}

export class FakeAudioContext {
  constructor({ resumeMode = 'resolve', sampleRate = 8000 } = {}) {
    this.currentTime = 0;
    this.state = 'suspended';
    this.sampleRate = sampleRate;
    this.destination = new FakeNode(this, 'destination');
    this.onstatechange = null;
    this.resumeMode = resumeMode; // resolve | reject | hang | blocked (resolves but stays suspended)
    this.resumeCalls = 0;
    this.suspendCalls = 0;
    this.closeCalls = 0;
    this.sources = [];
    this.gains = [];
    this.pendingResume = null;
  }
  #changeState(state) {
    this.state = state;
    queueMicrotask(() => this.onstatechange?.());
  }
  resume() {
    this.resumeCalls += 1;
    if (this.state === 'closed') return Promise.reject(new Error('closed'));
    switch (this.resumeMode) {
      case 'reject':
        return Promise.reject(new Error('NotAllowedError'));
      case 'blocked':
        return Promise.resolve();
      case 'hang':
        return new Promise((resolve) => {
          this.pendingResume = () => {
            this.#changeState('running');
            resolve();
          };
        });
      default:
        this.#changeState('running');
        return Promise.resolve();
    }
  }
  suspend() {
    this.suspendCalls += 1;
    this.#changeState('suspended');
    return Promise.resolve();
  }
  close() {
    this.closeCalls += 1;
    this.#changeState('closed');
    return Promise.resolve();
  }
  /** Simulate an OS interruption such as a phone call. */
  interrupt() {
    this.#changeState('interrupted');
  }
  createGain() {
    const node = new FakeNode(this, 'gain');
    node.gain = new FakeParam(1);
    this.gains.push(node);
    return node;
  }
  createOscillator() {
    const node = new FakeSource(this, 'oscillator');
    node.type = 'sine';
    node.frequency = new FakeParam(440);
    return node;
  }
  createBufferSource() {
    const node = new FakeSource(this, 'buffer');
    node.buffer = null;
    return node;
  }
  createBuffer(channels, length) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, getChannelData: (c) => data[c] };
  }
  createBiquadFilter() {
    const node = new FakeNode(this, 'filter');
    node.type = 'lowpass';
    node.frequency = new FakeParam(350);
    node.Q = new FakeParam(1);
    return node;
  }
  createDynamicsCompressor() {
    const node = new FakeNode(this, 'compressor');
    for (const key of ['threshold', 'knee', 'ratio', 'attack', 'release']) node[key] = new FakeParam(0);
    return node;
  }
  // Graph creation order in index.ts: master, music bus, sfx bus.
  get master() {
    return this.gains[0];
  }
  get musicBus() {
    return this.gains[1];
  }
  get sfxBus() {
    return this.gains[2];
  }
  /** Which bus ('music' | 'sfx' | null) a source feeds, following its connections. */
  busOf(source) {
    let frontier = [source];
    for (let depth = 0; depth < 6 && frontier.length; depth += 1) {
      const next = [];
      for (const node of frontier) {
        if (node === this.musicBus) return 'music';
        if (node === this.sfxBus) return 'sfx';
        next.push(...node.outputs);
      }
      frontier = next;
    }
    return null;
  }
  routeOf(source) {
    return source.route;
  }
  cueSources() {
    return this.sources.filter((s) => this.routeOf(s) === 'sfx');
  }
  musicSources() {
    return this.sources.filter((s) => this.routeOf(s) === 'music');
  }
}

export function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();
  return {
    setInterval(callback, ms) {
      const id = nextId++;
      tasks.set(id, { callback, at: now + ms, every: ms });
      return id;
    },
    clearInterval(id) {
      tasks.delete(id);
    },
    setTimeout(callback, ms) {
      const id = nextId++;
      tasks.set(id, { callback, at: now + ms, every: 0 });
      return id;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
    /** Run every task due within the next `ms` milliseconds, in time order. */
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let dueId = null;
        let due = null;
        for (const [id, task] of tasks) if (task.at <= end && (!due || task.at < due.at)) [dueId, due] = [id, task];
        if (!due) break;
        now = due.at;
        if (due.every) due.at += due.every;
        else tasks.delete(dueId);
        due.callback();
      }
      now = end;
    },
    get intervals() {
      return [...tasks.values()].filter((t) => t.every).length;
    },
    get pending() {
      return tasks.size;
    },
  };
}

export function fakeDocument() {
  const listeners = new Map();
  return {
    visibilityState: 'visible',
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
    setVisibility(state) {
      this.visibilityState = state;
      for (const fn of [...(listeners.get('visibilitychange') ?? [])]) fn();
    },
    dispatch(type) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    },
  };
}

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => void map.set(key, String(value)),
  };
}

export function throwingStorage() {
  return {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
}

/** fetch double. mode: ok | reject | http-error | invalid | deferred. */
export function fakeFetch(...modes) {
  const calls = [];
  const deferred = [];
  const fn = (url, init = {}) => {
    const mode = modes.length > 1 ? modes.shift() : modes[0] ?? 'ok';
    calls.push({ url, signal: init.signal });
    const body = (bytes) => ({ ok: true, arrayBuffer: async () => bytes.slice().buffer });
    switch (mode) {
      case 'reject':
        return Promise.reject(new TypeError('network down'));
      case 'http-error':
        return Promise.resolve({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
      case 'invalid':
        return Promise.resolve(body(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])));
      case 'deferred':
        return new Promise((resolve, reject) => deferred.push({ resolve: () => resolve(body(MIDI_BYTES)), reject }));
      default:
        return Promise.resolve(body(MIDI_BYTES));
    }
  };
  fn.calls = calls;
  fn.deferred = deferred;
  return fn;
}

export function fakeAbortController() {
  const signal = { aborted: false };
  return { signal, abort: () => void (signal.aborted = true) };
}

/** Let queued promise callbacks and microtasks run. */
export async function flush(rounds = 5) {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setImmediate(resolve));
}
