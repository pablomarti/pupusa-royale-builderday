// Pupusa Royale browser audio: plays the canonical MIDI file through Web Audio and
// synthesizes the six presentation cues. Dependency-free, client-only, SSR-safe:
// nothing here touches window, document, storage or AudioContext at import time.
// Uses only erasable TypeScript so export-browser.mjs can strip it into
// public/audio/player.js. Do not add imports.

export type AudioEvent =
  | { type: 'round-open'; runId: string; roundId: string }
  | { type: 'choice-accepted'; runId: string; roundId: string }
  | { type: 'countdown-tick'; runId: string; roundId: string; remaining: 3 | 2 | 1 }
  | { type: 'reveal'; runId: string; roundId: string }
  | { type: 'money-awarded'; runId: string; roundId: string; amountCents: number }
  | { type: 'run-finished'; runId: string };

export type AudioStatus = 'locked' | 'ready' | 'muted' | 'unavailable';
export type MusicState = 'idle' | 'loading' | 'ready' | 'failed';

export interface AudioDiagnostics {
  status: AudioStatus;
  music: MusicState;
  musicRequested: boolean;
  musicPlaying: boolean;
  contextState: string;
  activeVoices: number;
  loopCount: number;
  restarts: number;
  lastError: string | null;
}

export interface GameAudio {
  activate(): Promise<void>;
  setMuted(muted: boolean): void;
  setMusicPlaying(playing: boolean): void;
  handle(event: AudioEvent): void;
  getStatus(): AudioStatus;
  subscribe(listener: (status: AudioStatus) => void): () => void;
  getDiagnostics(): AudioDiagnostics;
  dispose(): void;
}

// --- Minimal structural Web Audio types (real AudioContext satisfies them) -------------

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
}
export interface AudioNodeLike {
  connect(destination: any): unknown;
  disconnect(): void;
}
export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}
export interface SourceNodeLike extends AudioNodeLike {
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
  onended: any;
}
export interface OscillatorNodeLike extends SourceNodeLike {
  type: string;
  frequency: AudioParamLike;
}
export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}
export interface BufferSourceNodeLike extends SourceNodeLike {
  buffer: any;
}
export interface FilterNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}
export interface CompressorNodeLike extends AudioNodeLike {
  threshold: AudioParamLike;
  knee: AudioParamLike;
  ratio: AudioParamLike;
  attack: AudioParamLike;
  release: AudioParamLike;
}
export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: string;
  readonly sampleRate: number;
  readonly destination: any;
  onstatechange: any;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBufferSource(): BufferSourceNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBiquadFilter(): FilterNodeLike;
  createDynamicsCompressor(): CompressorNodeLike;
  resume(): Promise<unknown>;
  suspend(): Promise<unknown>;
  close(): Promise<unknown>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface ListenerTarget {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}
export interface VisibilityTarget extends ListenerTarget {
  readonly visibilityState: string;
}
export interface ResponseLike {
  ok: boolean;
  arrayBuffer(): Promise<ArrayBuffer>;
}
export interface Timers {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}
export interface AbortLike {
  signal: unknown;
  abort(): void;
}

export interface GameAudioOptions {
  midiUrl?: string;
  createContext?: () => AudioContextLike;
  fetch?: (url: string, init: { signal?: any }) => Promise<ResponseLike>;
  storage?: StorageLike | null;
  document?: VisibilityTarget | null;
  window?: ListenerTarget | null;
  timers?: Timers;
  createAbortController?: () => AbortLike | null;
}

// --- Constants --------------------------------------------------------------------------

export const DEFAULT_MIDI_URL = '/audio/pupusa-royale.mid';
export const STORAGE_KEY = 'pupusa-royale.audio';
const STORAGE_VERSION = 1;

const POLL_MS = 25;
const LOOKAHEAD_S = 0.1;
const LOOP_BEATS = 32;
const START_LEAD_S = 0.06;
const MAX_VOICES = 24;
const MAX_NOTES_PER_POLL = 48;
const RESUME_TIMEOUT_MS = 1500;
const MAX_MIDI_BYTES = 256 * 1024;
const MAX_NOTES = 8192;
const PAYOUT_MAX_DELAY_S = 0.6;
const DEDUP_CAP = 64;
const CLOSED_ROUNDS_CAP = 64;
const CLOSED_RUNS_CAP = 16;

const MASTER_LEVEL = 0.8;
const MUSIC_LEVEL = 0.55;
const SFX_LEVEL = 0.7;
const DUCK_RATIO = 0.5; // about -6 dB

const PRIORITY: Record<string, number> = {
  'run-finished': 5,
  reveal: 4,
  'money-awarded': 3,
  'choice-accepted': 2,
  'round-open': 2,
  'countdown-tick': 1,
};

// --- MIDI parsing --------------------------------------------------------------------------

export class MidiParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MidiParseError';
  }
}

export interface MidiNote {
  tick: number;
  endTick: number;
  channel: number;
  pitch: number;
  velocity: number;
}

export interface MidiSong {
  format: number;
  ppq: number;
  tempo: number; // microseconds per quarter note
  meter: { numerator: number; denominator: number } | null;
  endTick: number; // latest End of Track tick across tracks
  trackCount: number;
  programs: Record<number, number>;
  volumes: Record<number, number>;
  notes: MidiNote[];
}

const DATA_LENGTH: Record<number, number> = { 0x80: 2, 0x90: 2, 0xa0: 2, 0xb0: 2, 0xc0: 1, 0xd0: 1, 0xe0: 2 };

/**
 * Parse the documented SMF subset: format 0/1, PPQ timing, one fixed tempo at tick 0,
 * running status, program/controller changes and note on/off (velocity 0 = off).
 * Throws MidiParseError for malformed, truncated or unsupported data.
 */
export function parseMidi(input: ArrayBuffer | Uint8Array): MidiSong {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const fail = (message: string): never => {
    throw new MidiParseError(message);
  };
  const u32 = (at: number) => ((bytes[at] << 24) >>> 0) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3];
  const u16 = (at: number) => (bytes[at] << 8) + bytes[at + 1];
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);

  if (bytes.length < 14 || tag(0) !== 'MThd') fail('missing MThd header');
  const headerLength = u32(4);
  if (headerLength < 6) fail('header too short');
  if (8 + headerLength > bytes.length) fail('header truncated');
  const format = u16(8);
  const declaredTracks = u16(10);
  const division = u16(12);
  if (format !== 0 && format !== 1) fail(`unsupported format ${format}`);
  if (division & 0x8000 || division === 0) fail('unsupported timing division');
  if (format === 0 && declaredTracks !== 1) fail('format 0 needs exactly one track');

  let tempo: number | null = null;
  let meter: MidiSong['meter'] = null;
  const programs: Record<number, number> = {};
  const volumes: Record<number, number> = {};
  const notes: MidiNote[] = [];
  let endTick = 0;
  let trackCount = 0;
  let pos = 8 + headerLength;

  while (pos < bytes.length) {
    if (pos + 8 > bytes.length) fail('chunk header truncated');
    const kind = tag(pos);
    const length = u32(pos + 4);
    const start = pos + 8;
    const end = start + length;
    if (end > bytes.length) fail('chunk overruns file');
    pos = end;
    if (kind !== 'MTrk') continue; // unknown chunks are skipped per the SMF spec
    trackCount += 1;

    let p = start;
    let tick = 0;
    let running = -1;
    let ended = false;
    const sounding = new Map<number, { tick: number; velocity: number }>();
    const byte = (): number => {
      if (p >= end) fail('track data truncated');
      return bytes[p++];
    };
    const vlq = (): number => {
      let value = 0;
      for (let i = 0; i < 4; i += 1) {
        const b = byte();
        value = value * 128 + (b & 0x7f);
        if (!(b & 0x80)) return value;
      }
      return fail('variable-length quantity too long');
    };
    const data = (): number => {
      const b = byte();
      if (b & 0x80) fail('status byte where data byte expected');
      return b;
    };

    while (p < end) {
      if (ended) fail('data after End of Track');
      tick += vlq();
      const first = byte();
      if (first === 0xff) {
        const type = byte();
        if (type & 0x80) fail('invalid meta type');
        const size = vlq();
        if (p + size > end) fail('meta event truncated');
        const payload = bytes.subarray(p, p + size);
        p += size;
        running = -1;
        if (type === 0x2f) {
          if (size !== 0) fail('End of Track has payload');
          ended = true;
          endTick = Math.max(endTick, tick);
        } else if (type === 0x51) {
          if (size !== 3) fail('tempo must be 3 bytes');
          const value = (payload[0] << 16) + (payload[1] << 8) + payload[2];
          if (tick !== 0 || tempo !== null || value === 0) fail('only one fixed tempo at tick 0 is supported');
          tempo = value;
        } else if (type === 0x58) {
          if (size !== 4) fail('time signature must be 4 bytes');
          const next = { numerator: payload[0], denominator: 2 ** payload[1] };
          if (meter && (meter.numerator !== next.numerator || meter.denominator !== next.denominator)) {
            fail('meter changes are not supported');
          }
          meter = next;
        }
      } else if (first === 0xf0 || first === 0xf7) {
        const size = vlq();
        if (p + size > end) fail('sysex truncated');
        p += size;
        running = -1;
      } else if (first >= 0xf0) {
        fail('system message not allowed in a MIDI file');
      } else {
        let status: number;
        const values: number[] = [];
        if (first & 0x80) {
          status = first;
        } else {
          if (running < 0) fail('running status without a previous status');
          status = running;
          values.push(first);
        }
        while (values.length < DATA_LENGTH[status & 0xf0]) values.push(data());
        running = status;
        const command = status & 0xf0;
        const channel = status & 0x0f;
        if (command === 0xc0) {
          if (!(channel in programs)) programs[channel] = values[0];
        } else if (command === 0xb0 && values[0] === 7) {
          if (!(channel in volumes)) volumes[channel] = values[1];
        } else if (command === 0x90 || command === 0x80) {
          const key = channel * 128 + values[0];
          if (command === 0x90 && values[1] > 0) {
            if (sounding.has(key)) fail(`overlapping note ${values[0]} on channel ${channel}`);
            sounding.set(key, { tick, velocity: values[1] });
          } else {
            const on = sounding.get(key);
            if (!on) fail(`note-off without note-on at tick ${tick}`);
            sounding.delete(key);
            if (notes.length >= MAX_NOTES) fail('too many notes');
            notes.push({ tick: on!.tick, endTick: tick, channel, pitch: values[0], velocity: on!.velocity });
          }
        }
      }
    }
    if (!ended) fail('missing End of Track');
    if (sounding.size) fail('note never released');
  }
  if (trackCount !== declaredTracks) fail(`header declares ${declaredTracks} tracks, found ${trackCount}`);
  notes.sort((a, b) => a.tick - b.tick || a.channel - b.channel || a.pitch - b.pitch);
  return {
    format,
    ppq: division,
    tempo: tempo ?? 500000,
    meter,
    endTick,
    trackCount,
    programs,
    volumes,
    notes,
  };
}

// --- Prepared song for scheduling ----------------------------------------------------------

interface ScheduledNote {
  time: number;
  duration: number;
  channel: number;
  pitch: number;
  velocity: number;
}
interface PreparedSong {
  loopSeconds: number;
  notes: ScheduledNote[];
  programs: Record<number, number>;
  volumes: Record<number, number>;
}

function prepareSong(song: MidiSong): PreparedSong {
  const loopTicks = LOOP_BEATS * song.ppq;
  if (song.endTick !== loopTicks) throw new MidiParseError('song length does not match the 32-beat loop');
  if (!song.notes.length) throw new MidiParseError('song has no notes');
  const secondsPerTick = song.tempo / 1e6 / song.ppq;
  const notes: ScheduledNote[] = [];
  for (const n of song.notes) {
    if (n.endTick > loopTicks) throw new MidiParseError('note rings past the loop boundary');
    notes.push({
      time: n.tick * secondsPerTick,
      duration: Math.max(0.01, (n.endTick - n.tick) * secondsPerTick),
      channel: n.channel,
      pitch: n.pitch,
      velocity: n.velocity,
    });
  }
  return { loopSeconds: loopTicks * secondsPerTick, notes, programs: song.programs, volumes: song.volumes };
}

// --- Environment ---------------------------------------------------------------------------

interface Environment {
  midiUrl: string;
  createContext: () => AudioContextLike;
  fetch: ((url: string, init: { signal?: any }) => Promise<ResponseLike>) | null;
  storage: StorageLike | null;
  document: VisibilityTarget | null;
  window: ListenerTarget | null;
  timers: Timers;
  createAbortController: () => AbortLike | null;
}

function resolveEnvironment(options: GameAudioOptions): Environment {
  const g = globalThis as any;
  const has = (key: string) => Object.prototype.hasOwnProperty.call(options, key);
  let storage: StorageLike | null = null;
  if (has('storage')) storage = options.storage ?? null;
  else {
    try {
      storage = g.localStorage ?? null;
    } catch {
      storage = null; // access can throw (privacy modes, sandboxed frames)
    }
  }
  return {
    midiUrl: options.midiUrl ?? DEFAULT_MIDI_URL,
    createContext:
      options.createContext ??
      (() => {
        const Ctor = g.AudioContext ?? g.webkitAudioContext;
        if (typeof Ctor !== 'function') throw new Error('Web Audio unavailable');
        return new Ctor() as AudioContextLike;
      }),
    fetch: options.fetch ?? (typeof g.fetch === 'function' ? (url, init) => g.fetch(url, init) : null),
    storage,
    document: has('document') ? options.document ?? null : g.document ?? null,
    window: has('window') ? options.window ?? null : g.window ?? null,
    timers: options.timers ?? {
      setInterval: (cb, ms) => g.setInterval(cb, ms),
      clearInterval: (h) => g.clearInterval(h),
      setTimeout: (cb, ms) => g.setTimeout(cb, ms),
      clearTimeout: (h) => g.clearTimeout(h),
    },
    createAbortController:
      options.createAbortController ?? (() => (typeof g.AbortController === 'function' ? new g.AbortController() : null)),
  };
}

function readMuted(storage: StorageLike | null): boolean | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === STORAGE_VERSION && typeof parsed.muted === 'boolean') return parsed.muted;
  } catch {
    // unreadable or corrupt preference: fall back to the silent default
  }
  return null;
}

function frequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

function remember(set: Set<string>, key: string, cap: number): void {
  set.delete(key);
  set.add(key);
  while (set.size > cap) set.delete(set.values().next().value as string);
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}

// --- Controller ------------------------------------------------------------------------------

interface Voice {
  source: SourceNodeLike;
  nodes: AudioNodeLike[];
  envelope: GainNodeLike;
  start: number;
  end: number;
  kind: 'music' | 'cue';
  priority: number;
  released: boolean;
}

interface Graph {
  compressor: CompressorNodeLike;
  master: GainNodeLike;
  music: GainNodeLike;
  sfx: GainNodeLike;
  noise: AudioBufferLike;
}

interface ToneSpec {
  wave: string;
  freq: number;
  start: number;
  duration: number;
  level: number;
  attack?: number;
  release?: number;
  glideTo?: number;
  filter?: { type: string; frequency: number; Q?: number };
}

const noop = () => {};

/** Create the page's single audio controller. Safe to call during SSR; does nothing until activate(). */
export function createGameAudio(options: GameAudioOptions = {}): GameAudio {
  const env = resolveEnvironment(options);
  const savedMuted = readMuted(env.storage);

  let disposed = false;
  let ctx: AudioContextLike | null = null;
  let graph: Graph | null = null;
  let unavailable = false;
  let muted = savedMuted === true;
  let activated = false; // an explicit gesture has run activate() on the current context
  let unlocked = false; // context confirmed running after activation, not interrupted
  let paused = false; // hidden/interrupted: silent until the caller refreshes via setMusicPlaying
  let lifecycle = 0; // bumped on hide/interrupt/dispose to invalidate async continuations
  let lastError: string | null = null;

  let musicRequested = false;
  let musicState: MusicState = 'idle';
  let song: PreparedSong | null = null;
  let loadAttempts = 0;
  let loadToken = 0;
  let abortLoad: (() => void) | null = null;

  let playing = false;
  let loopStart = 0;
  let cursor = 0;
  let loopCount = 0;
  let restarts = 0;
  let pollHandle: unknown = null;
  let voices: Voice[] = [];

  let currentRun: string | null = null;
  let currentRound: string | null = null;
  let lastTick = 4;
  let revealed = false;
  const seen = new Set<string>();
  const closedRounds = new Set<string>();
  const closedRuns = new Set<string>();

  const listeners = new Set<(status: AudioStatus) => void>();
  let lastNotified = '';
  let lifecycleAttached = false;

  const computeStatus = (): AudioStatus => {
    if (unavailable) return 'unavailable';
    if (muted) return 'muted';
    if (!unlocked) return 'locked';
    return 'ready';
  };

  function emit(): void {
    if (disposed) return;
    const status = computeStatus();
    const signature = `${status}|${musicState}`;
    if (signature === lastNotified) return;
    lastNotified = signature;
    for (const listener of [...listeners]) {
      try {
        listener(status);
      } catch {
        // a faulty UI listener must not break audio or the game
      }
    }
  }
  lastNotified = `${computeStatus()}|${musicState}`;

  function persist(): void {
    if (!env.storage) return;
    try {
      env.storage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, muted }));
    } catch {
      // quota/privacy failure: keep the in-memory preference
    }
  }

  function audible(): boolean {
    return !disposed && !!ctx && !!graph && ctx.state === 'running' && unlocked && !muted && !paused && !unavailable;
  }

  function visible(): boolean {
    try {
      return !env.document || env.document.visibilityState !== 'hidden';
    } catch {
      return true;
    }
  }

  // --- Context and graph ---

  function setParam(param: AudioParamLike, value: number, at: number, ramp: number): void {
    param.cancelScheduledValues(at);
    param.setValueAtTime(param.value, at);
    param.linearRampToValueAtTime(value, at + ramp);
  }

  function ensureContext(): AudioContextLike | null {
    if (ctx) return ctx;
    let created: AudioContextLike | null = null;
    try {
      created = env.createContext();
      const compressor = created.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.2;
      compressor.connect(created.destination);
      const master = created.createGain();
      master.gain.value = 0;
      master.connect(compressor);
      const music = created.createGain();
      music.gain.value = 0;
      music.connect(master);
      const sfx = created.createGain();
      sfx.gain.value = SFX_LEVEL;
      sfx.connect(master);
      const rate = created.sampleRate || 44100;
      const noise = created.createBuffer(1, rate, rate);
      const channel = noise.getChannelData(0);
      let seed = 0x1234567;
      for (let i = 0; i < channel.length; i += 1) {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        channel[i] = (seed / 0xffffffff) * 2 - 1;
      }
      const c = created;
      c.onstatechange = () => onStateChange(c);
      ctx = c;
      graph = { compressor, master, music, sfx, noise };
      unavailable = false;
      attachLifecycle();
      return ctx;
    } catch {
      if (created) {
        try {
          created.close().catch(noop);
        } catch {
          // ignore
        }
      }
      ctx = null;
      graph = null;
      unavailable = true;
      lastError = 'context-unavailable';
      return null;
    }
  }

  function dropContext(close: boolean): void {
    const c = ctx;
    hardStopAll();
    stopPoll();
    playing = false;
    if (graph) {
      for (const node of [graph.sfx, graph.music, graph.master, graph.compressor]) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      }
    }
    ctx = null;
    graph = null;
    unlocked = false;
    activated = false;
    if (c) {
      c.onstatechange = null;
      if (close) {
        try {
          c.close().catch(noop);
        } catch {
          // ignore
        }
      }
    }
  }

  function onStateChange(c: AudioContextLike): void {
    if (disposed || ctx !== c) return;
    const state = c.state;
    if (state === 'running') {
      if (activated && !paused) {
        unlocked = true;
        applyMasterLevel();
        syncMusic();
      }
    } else if (state === 'closed') {
      dropContext(false);
    } else if (!paused) {
      enterPaused(false); // interruption (phone call, OS audio focus): same as hidden
    }
    emit();
  }

  function applyMasterLevel(): void {
    if (!ctx || !graph) return;
    try {
      setParam(graph.master.gain, audible() ? MASTER_LEVEL : 0, ctx.currentTime, 0.04);
    } catch {
      // ignore
    }
  }

  function resumeContext(c: AudioContextLike): Promise<void> {
    const token = lifecycle;
    let pending: Promise<unknown>;
    try {
      pending = c.state === 'running' ? Promise.resolve() : Promise.resolve(c.resume());
    } catch (error) {
      pending = Promise.reject(error);
    }
    let timer: unknown = null;
    const timeout = new Promise<void>((resolve) => {
      timer = env.timers.setTimeout(resolve, RESUME_TIMEOUT_MS);
    });
    const settle = () => {
      env.timers.clearTimeout(timer);
      if (disposed || token !== lifecycle || ctx !== c) return;
      unlocked = c.state === 'running';
      if (!unlocked) lastError = 'resume-blocked';
      applyMasterLevel();
      syncMusic();
      emit();
    };
    return Promise.race([pending, timeout]).then(settle, () => {
      env.timers.clearTimeout(timer);
      if (disposed || token !== lifecycle || ctx !== c) return;
      unlocked = false;
      lastError = 'resume-blocked';
      emit();
    });
  }

  // --- Lifecycle listeners ---

  const onVisibility = () => {
    if (!visible()) enterPaused(true);
  };
  const onPageHide = () => {
    enterPaused(true);
    if (abortLoad) {
      abortLoad(); // page exit: abandon the fetch without spending the retry
      abortLoad = null;
      loadToken += 1;
      loadAttempts = Math.max(0, loadAttempts - 1);
      musicState = song ? 'ready' : 'idle';
      emit();
    }
  };

  function attachLifecycle(): void {
    if (lifecycleAttached) return;
    lifecycleAttached = true;
    try {
      env.document?.addEventListener('visibilitychange', onVisibility);
      env.window?.addEventListener('pagehide', onPageHide);
    } catch {
      // ignore
    }
  }

  function detachLifecycle(): void {
    if (!lifecycleAttached) return;
    lifecycleAttached = false;
    try {
      env.document?.removeEventListener('visibilitychange', onVisibility);
      env.window?.removeEventListener('pagehide', onPageHide);
    } catch {
      // ignore
    }
  }

  function enterPaused(suspend: boolean): void {
    if (disposed) return;
    lifecycle += 1;
    paused = true;
    musicRequested = false; // caller must refresh state and ask again
    playing = false;
    hardStopAll();
    stopPoll();
    if (ctx && graph) {
      try {
        graph.master.gain.cancelScheduledValues(ctx.currentTime);
        graph.master.gain.value = 0;
        graph.music.gain.cancelScheduledValues(ctx.currentTime);
        graph.music.gain.value = 0;
      } catch {
        // ignore
      }
      if (suspend && ctx.state === 'running') {
        try {
          ctx.suspend().catch(noop);
        } catch {
          // ignore
        }
      }
    }
    emit();
  }

  // --- MIDI loading ---

  function loadMidi(explicit: boolean): void {
    if (disposed || song || abortLoad) return;
    if (loadAttempts >= 2 || (loadAttempts === 1 && !explicit)) return;
    if (!env.fetch) {
      musicState = 'failed';
      lastError = 'midi-unavailable';
      loadAttempts = 2;
      emit();
      return;
    }
    loadAttempts += 1;
    const token = ++loadToken;
    let controller: AbortLike | null = null;
    try {
      controller = env.createAbortController();
    } catch {
      controller = null;
    }
    abortLoad = () => {
      try {
        controller?.abort();
      } catch {
        // ignore
      }
    };
    musicState = 'loading';
    emit();
    const doFetch = env.fetch;
    Promise.resolve()
      .then(() => doFetch(env.midiUrl, controller ? { signal: controller.signal } : {}))
      .then((response) => {
        if (!response || !response.ok) throw new Error('fetch failed');
        return response.arrayBuffer();
      })
      .then((buffer) => {
        if (disposed || token !== loadToken) return;
        if (!buffer || buffer.byteLength > MAX_MIDI_BYTES) throw new MidiParseError('unexpected MIDI size');
        song = prepareSong(parseMidi(buffer));
        abortLoad = null;
        musicState = 'ready';
        lastError = null;
        syncMusic();
        emit();
      })
      .catch((error) => {
        if (disposed || token !== loadToken) return;
        abortLoad = null;
        musicState = 'failed';
        lastError = error instanceof MidiParseError ? 'midi-invalid' : 'midi-unavailable';
        emit();
      });
  }

  // --- Voices ---

  function prune(now: number): void {
    if (!voices.length) return;
    const alive: Voice[] = [];
    for (const v of voices) {
      if (v.end > now) alive.push(v);
      else disconnectVoice(v);
    }
    voices = alive;
  }

  function disconnectVoice(v: Voice): void {
    for (const node of v.nodes) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
  }

  function releaseVoice(v: Voice, now: number, hard: boolean): void {
    if (v.released) return;
    v.released = true;
    try {
      if (hard || v.start >= now) {
        v.source.stop(now);
        if (hard) disconnectVoice(v);
      } else {
        const g = v.envelope.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(0, now + 0.015);
        v.source.stop(now + 0.02);
      }
    } catch {
      disconnectVoice(v);
    }
  }

  function releaseWhere(predicate: (v: Voice) => boolean, hard: boolean): void {
    const now = ctx ? ctx.currentTime : 0;
    const keep: Voice[] = [];
    for (const v of voices) {
      if (predicate(v)) releaseVoice(v, now, hard);
      else keep.push(v);
    }
    voices = keep;
  }

  function hardStopAll(): void {
    releaseWhere(() => true, true);
  }

  function makeRoom(kind: 'music' | 'cue', priority: number, now: number): boolean {
    prune(now);
    if (voices.length < MAX_VOICES) return true;
    if (kind === 'music') return false; // music yields; never steals
    let victim = -1;
    for (let i = 0; i < voices.length; i += 1) {
      const v = voices[i];
      const rank = v.kind === 'music' ? -1 : v.priority;
      if (rank >= priority) continue;
      if (victim < 0 || rank < (voices[victim].kind === 'music' ? -1 : voices[victim].priority)) victim = i;
    }
    if (victim < 0) return false;
    releaseVoice(voices[victim], now, false);
    voices.splice(victim, 1);
    return true;
  }

  function addVoice(
    source: SourceNodeLike,
    nodes: AudioNodeLike[],
    envelope: GainNodeLike,
    start: number,
    end: number,
    kind: 'music' | 'cue',
    priority: number,
  ): void {
    const voice: Voice = { source, nodes, envelope, start, end, kind, priority, released: false };
    source.onended = () => disconnectVoice(voice);
    source.start(start);
    source.stop(end);
    voices.push(voice);
  }

  function tone(spec: ToneSpec, kind: 'music' | 'cue', priority: number): boolean {
    if (!ctx || !graph) return false;
    const now = ctx.currentTime;
    if (!makeRoom(kind, priority, now)) return false;
    const attack = spec.attack ?? 0.004;
    const release = spec.release ?? 0.04;
    const osc = ctx.createOscillator();
    osc.type = spec.wave;
    osc.frequency.setValueAtTime(spec.freq, spec.start);
    if (spec.glideTo) osc.frequency.exponentialRampToValueAtTime(spec.glideTo, spec.start + spec.duration);
    const amp = ctx.createGain();
    const g = amp.gain;
    g.value = 0;
    g.setValueAtTime(0, spec.start);
    g.linearRampToValueAtTime(spec.level, spec.start + attack);
    g.linearRampToValueAtTime(spec.level * 0.7, spec.start + Math.max(attack, spec.duration));
    g.linearRampToValueAtTime(0, spec.start + spec.duration + release);
    const nodes: AudioNodeLike[] = [osc, amp];
    let tail: AudioNodeLike = osc;
    if (spec.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = spec.filter.type;
      filter.frequency.value = spec.filter.frequency;
      filter.Q.value = spec.filter.Q ?? 0.7;
      osc.connect(filter);
      nodes.push(filter);
      tail = filter;
    }
    tail.connect(amp);
    amp.connect(kind === 'music' ? graph.music : graph.sfx);
    addVoice(osc, nodes, amp, spec.start, spec.start + spec.duration + release + 0.01, kind, priority);
    return true;
  }

  /** Filtered noise with a toothed (ratchet/roll) gain envelope. */
  function noise(
    start: number,
    duration: number,
    level: number,
    teeth: number,
    filter: { type: string; frequency: number; Q: number },
    kind: 'music' | 'cue',
    priority: number,
    crescendo: boolean,
  ): boolean {
    if (!ctx || !graph) return false;
    if (!makeRoom(kind, priority, ctx.currentTime)) return false;
    const source = ctx.createBufferSource();
    source.buffer = graph.noise;
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = filter.type;
    bandpass.frequency.value = filter.frequency;
    bandpass.Q.value = filter.Q;
    const amp = ctx.createGain();
    const g = amp.gain;
    g.value = 0;
    g.setValueAtTime(0, start);
    const period = duration / teeth;
    for (let k = 0; k < teeth; k += 1) {
      const peak = crescendo ? level * (0.35 + (0.65 * (k + 1)) / teeth) : level * (1 - (0.4 * k) / teeth);
      g.setValueAtTime(peak, start + k * period);
      g.linearRampToValueAtTime(peak * 0.12, start + (k + 1) * period - 0.001);
    }
    g.linearRampToValueAtTime(0, start + duration + 0.005);
    source.connect(bandpass);
    bandpass.connect(amp);
    amp.connect(kind === 'music' ? graph.music : graph.sfx);
    const voice: Voice = {
      source,
      nodes: [source, bandpass, amp],
      envelope: amp,
      start,
      end: start + duration + 0.02,
      kind,
      priority,
      released: false,
    };
    source.onended = () => disconnectVoice(voice);
    // Vary the read offset so repeated hits do not sound identical.
    source.start(start, ((start * 7.31) % 0.7) + 0.05);
    source.stop(voice.end);
    voices.push(voice);
    return true;
  }

  // --- Music ---

  function playMusicNote(n: ScheduledNote, at: number): void {
    if (!song) return;
    const volume = (song.volumes[n.channel] ?? 100) / 127;
    const velocity = n.velocity / 127;
    if (n.channel === 9) {
      playDrum(n.pitch, at, velocity * volume);
      return;
    }
    const program = song.programs[n.channel];
    const scale = velocity * volume;
    const freq = frequency(n.pitch);
    if (program === 38) {
      tone({ wave: 'triangle', freq, start: at, duration: n.duration, level: 0.3 * scale, release: 0.03 }, 'music', 0);
    } else if (program === 81) {
      tone(
        {
          wave: 'sawtooth',
          freq,
          start: at,
          duration: n.duration,
          level: 0.05 * scale,
          attack: 0.006,
          release: 0.05,
          filter: { type: 'lowpass', frequency: 1800, Q: 0.8 },
        },
        'music',
        0,
      );
    } else {
      // 80 (square lead) and any unexpected program: soft square
      const level = (program === 80 ? 0.1 : 0.06) * scale;
      tone({ wave: 'square', freq, start: at, duration: n.duration, level, release: 0.045 }, 'music', 0);
    }
  }

  function playDrum(pitch: number, at: number, scale: number): void {
    if (pitch === 36) {
      tone(
        { wave: 'triangle', freq: 170, glideTo: 48, start: at, duration: 0.12, level: 0.4 * scale, attack: 0.002, release: 0.08 },
        'music',
        0,
      );
    } else if (pitch === 37) {
      tone(
        {
          wave: 'square',
          freq: 1750,
          start: at,
          duration: 0.012,
          level: 0.07 * scale,
          attack: 0.001,
          release: 0.025,
          filter: { type: 'bandpass', frequency: 1900, Q: 3 },
        },
        'music',
        0,
      );
    } else if (pitch === 73 || pitch === 74) {
      const long = pitch === 74;
      noise(at, long ? 0.2 : 0.075, 0.12 * scale, long ? 6 : 3, { type: 'bandpass', frequency: 3400, Q: 1.2 }, 'music', 0, false);
    } else if (pitch === 65 || pitch === 66) {
      tone(
        {
          wave: 'square',
          freq: pitch === 65 ? 415 : 290,
          glideTo: pitch === 65 ? 395 : 275,
          start: at,
          duration: 0.05,
          level: 0.07 * scale,
          attack: 0.002,
          release: 0.11,
          filter: { type: 'lowpass', frequency: 2500, Q: 0.7 },
        },
        'music',
        0,
      );
    } else {
      noise(at, 0.03, 0.05 * scale, 1, { type: 'highpass', frequency: 6000, Q: 0.7 }, 'music', 0, false);
    }
  }

  function startMusic(): void {
    if (!ctx || !graph || !song) return;
    const now = ctx.currentTime;
    playing = true;
    cursor = 0;
    loopStart = now + START_LEAD_S;
    fadeMusicIn(now);
    startPoll();
    poll();
  }

  function fadeMusicIn(now: number): void {
    if (!graph) return;
    const g = graph.music.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0, now);
    g.linearRampToValueAtTime(MUSIC_LEVEL, now + START_LEAD_S + 0.12);
  }

  function stopMusic(fadeSeconds: number): void {
    playing = false;
    stopPoll();
    if (!ctx || !graph) return;
    const now = ctx.currentTime;
    try {
      setParam(graph.music.gain, 0, now, fadeSeconds);
    } catch {
      // ignore
    }
    const after = now + fadeSeconds;
    const keep: Voice[] = [];
    for (const v of voices) {
      if (v.kind !== 'music') {
        keep.push(v);
        continue;
      }
      try {
        if (v.start >= now) v.source.stop(now);
        else v.source.stop(Math.min(v.end, after + 0.01));
        v.released = true;
      } catch {
        disconnectVoice(v);
      }
    }
    voices = keep;
  }

  function syncMusic(): void {
    const shouldPlay = musicRequested && audible() && song !== null;
    if (shouldPlay && !playing) startMusic();
    else if (!shouldPlay && playing) stopMusic(0.04);
  }

  function startPoll(): void {
    if (pollHandle !== null) return;
    pollHandle = env.timers.setInterval(poll, POLL_MS);
  }

  function stopPoll(): void {
    if (pollHandle === null) return;
    env.timers.clearInterval(pollHandle);
    pollHandle = null;
  }

  function poll(): void {
    try {
      if (!playing || !ctx || !song || !audible()) {
        if (playing) stopMusic(0.04);
        return;
      }
      const now = ctx.currentTime;
      prune(now);
      const horizon = now + LOOKAHEAD_S;
      for (let budget = MAX_NOTES_PER_POLL; budget > 0; budget -= 1) {
        if (cursor >= song.notes.length) {
          cursor = 0;
          loopStart += song.loopSeconds; // boundary from the explicit 32-beat length, not timer drift
          loopCount += 1;
        }
        const note = song.notes[cursor];
        const at = loopStart + note.time;
        if (at >= horizon) break;
        if (at < now) {
          // Foreground stall longer than the lookahead: drop the missed notes and
          // restart at bar 1 on a fresh boundary instead of bursting catch-up notes.
          restarts += 1;
          releaseWhere((v) => v.kind === 'music' && v.start > now, true);
          cursor = 0;
          loopStart = now + START_LEAD_S;
          fadeMusicIn(now);
          continue;
        }
        playMusicNote(note, at);
        cursor += 1;
      }
    } catch {
      lastError = 'scheduler-failed';
      stopMusic(0.04);
    }
  }

  // --- Cues ---

  function duck(now: number, until: number): void {
    if (!graph || !playing) return;
    const g = graph.music.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(MUSIC_LEVEL * DUCK_RATIO, now + 0.03);
    g.setValueAtTime(MUSIC_LEVEL * DUCK_RATIO, until);
    g.linearRampToValueAtTime(MUSIC_LEVEL, until + 0.25);
  }

  function cueEnd(priority: number, now: number): number {
    let end = 0;
    for (const v of voices) if (v.kind === 'cue' && v.priority === priority && v.end > now) end = Math.max(end, v.end);
    return end;
  }

  function playCue(event: AudioEvent): void {
    if (!audible() || !ctx) return;
    const now = ctx.currentTime;
    prune(now);
    const priority = PRIORITY[event.type];
    let t = now + 0.01;
    if (event.type === 'money-awarded') {
      if (cueEnd(5, now)) return;
      const revealEnd = cueEnd(4, now);
      if (revealEnd) {
        if (revealEnd - now > PAYOUT_MAX_DELAY_S) return; // stale pending payout: drop
        t = revealEnd;
      }
    } else {
      for (const v of voices) if (v.kind === 'cue' && v.priority > priority && v.end > now) return;
    }
    releaseWhere((v) => v.kind === 'cue' && v.priority < priority, false);

    const c = (spec: ToneSpec) => tone(spec, 'cue', priority);
    switch (event.type) {
      case 'round-open':
        c({ wave: 'square', freq: frequency(79), start: t, duration: 0.06, level: 0.06, release: 0.02 });
        c({ wave: 'square', freq: frequency(86), start: t + 0.09, duration: 0.07, level: 0.06, release: 0.02 });
        break;
      case 'choice-accepted':
        c({ wave: 'triangle', freq: frequency(84), glideTo: frequency(91), start: t, duration: 0.1, level: 0.16, release: 0.02 });
        break;
      case 'countdown-tick':
        c({
          wave: 'triangle',
          freq: event.remaining === 1 ? 2640 : 2200,
          start: t,
          duration: 0.012,
          level: 0.1,
          attack: 0.001,
          release: 0.025,
        });
        break;
      case 'reveal':
        noise(t, 0.24, 0.11, 8, { type: 'bandpass', frequency: 2600, Q: 0.9 }, 'cue', priority, true);
        for (const pitch of [67, 71, 74]) {
          c({ wave: 'square', freq: frequency(pitch), start: t + 0.24, duration: 0.13, level: 0.035, release: 0.08 });
        }
        duck(now, t + 0.45);
        break;
      case 'money-awarded':
        if (event.amountCents > 0) {
          [79, 83, 86, 91].forEach((pitch, i) => {
            c({ wave: 'square', freq: frequency(pitch), start: t + i * 0.06, duration: i === 3 ? 0.12 : 0.05, level: 0.05, release: 0.03 });
          });
        } else {
          c({ wave: 'triangle', freq: frequency(55), start: t, duration: 0.08, level: 0.22, attack: 0.002, release: 0.12 });
        }
        break;
      case 'run-finished': {
        const lead: Array<[number, number, number]> = [
          [74, 0, 0.12],
          [78, 0.14, 0.12],
          [81, 0.28, 0.12],
          [84, 0.42, 0.1],
          [83, 0.56, 0.45],
        ];
        for (const [pitch, offset, duration] of lead) {
          c({ wave: 'square', freq: frequency(pitch), start: t + offset, duration, level: 0.06, release: 0.06 });
        }
        c({ wave: 'triangle', freq: frequency(50), start: t, duration: 0.45, level: 0.2, release: 0.05 });
        c({ wave: 'triangle', freq: frequency(43), start: t + 0.56, duration: 0.45, level: 0.2, release: 0.08 });
        break;
      }
    }
  }

  // --- Event acceptance (dedup, stale filtering, bounded memory) ---

  function accept(event: AudioEvent): boolean {
    if (!event || typeof event !== 'object' || !Object.prototype.hasOwnProperty.call(PRIORITY, event.type)) return false;
    if (event.type === 'run-finished') {
      if (!validId(event.runId) || closedRuns.has(event.runId)) return false;
      if (currentRun !== null && event.runId !== currentRun) return false;
      if (currentRound !== null) remember(closedRounds, currentRound, CLOSED_ROUNDS_CAP);
      remember(closedRuns, event.runId, CLOSED_RUNS_CAP);
      currentRun = event.runId;
      currentRound = null;
      seen.clear();
      return true;
    }
    const { runId, roundId } = event;
    if (!validId(runId) || !validId(roundId) || closedRuns.has(runId)) return false;
    const roundKey = JSON.stringify([runId, roundId]);
    if (closedRounds.has(roundKey)) return false;
    if (roundKey !== currentRound) {
      // Only round-open moves forward; with no current round (activated mid-round) adopt it.
      if (event.type !== 'round-open' && currentRound !== null) return false;
      if (currentRound !== null) remember(closedRounds, currentRound, CLOSED_ROUNDS_CAP);
      if (currentRun !== null && currentRun !== runId) remember(closedRuns, currentRun, CLOSED_RUNS_CAP);
      currentRun = runId;
      currentRound = roundKey;
      seen.clear();
      lastTick = 4;
      revealed = false;
    }
    let key: string = event.type;
    if (event.type === 'countdown-tick') {
      const remaining = event.remaining;
      if (remaining !== 3 && remaining !== 2 && remaining !== 1) return false;
      if (revealed || remaining >= lastTick) return false; // late or out-of-order tick
      lastTick = remaining;
      key += remaining;
    } else if (event.type === 'choice-accepted') {
      if (revealed) return false;
    } else if (event.type === 'money-awarded') {
      if (typeof event.amountCents !== 'number' || !Number.isFinite(event.amountCents)) return false;
    }
    if (seen.has(key)) return false;
    remember(seen, key, DEDUP_CAP);
    if (event.type === 'reveal') revealed = true;
    return true;
  }

  // --- Public API ---

  function activate(): Promise<void> {
    if (disposed) return Promise.resolve();
    try {
      // Everything up to resume() runs synchronously inside the caller's gesture.
      muted = false;
      persist();
      const c = ensureContext();
      if (!c) {
        emit();
        return Promise.resolve();
      }
      activated = true;
      paused = false;
      lifecycle += 1;
      const resumed = resumeContext(c);
      loadMidi(true);
      emit();
      return resumed.catch(noop);
    } catch {
      lastError = 'activation-failed';
      emit();
      return Promise.resolve();
    }
  }

  function setMuted(value: boolean): void {
    if (disposed) return;
    if (!value) {
      void activate(); // unmuting is an explicit gesture: activate within it
      return;
    }
    if (muted) return;
    try {
      muted = true;
      persist();
      stopMusic(0.04);
      releaseWhere(() => true, false);
      applyMasterLevel();
    } catch {
      // ignore
    }
    emit();
  }

  function setMusicPlaying(value: boolean): void {
    if (disposed) return;
    try {
      musicRequested = value;
      if (paused && visible()) {
        // Caller has refreshed authoritative state after hide/interruption.
        paused = false;
        if (ctx && activated && !muted) {
          void resumeContext(ctx);
          return;
        }
      }
      syncMusic();
      if (value && !song && activated) loadMidi(false);
    } catch {
      lastError = 'music-failed';
    }
  }

  function handle(event: AudioEvent): void {
    if (disposed) return;
    try {
      if (!accept(event)) return;
      playCue(event);
      if (event.type === 'run-finished') {
        musicRequested = false; // the run is over: fade the loop out
        if (playing) stopMusic(0.3);
      }
    } catch {
      lastError = 'cue-failed';
    }
  }

  function getDiagnostics(): AudioDiagnostics {
    if (ctx && !disposed) prune(ctx.currentTime);
    let contextState = 'none';
    try {
      contextState = ctx ? ctx.state : disposed ? 'closed' : 'none';
    } catch {
      contextState = 'unknown';
    }
    return {
      status: computeStatus(),
      music: musicState,
      musicRequested,
      musicPlaying: playing,
      contextState,
      activeVoices: voices.length,
      loopCount,
      restarts,
      lastError,
    };
  }

  function dispose(): void {
    if (disposed) return;
    lifecycle += 1;
    loadToken += 1;
    if (abortLoad) abortLoad();
    abortLoad = null;
    try {
      detachLifecycle();
      dropContext(true);
    } catch {
      // ignore
    }
    disposed = true;
    musicRequested = false;
    listeners.clear();
  }

  return {
    activate,
    setMuted,
    setMusicPlaying,
    handle,
    getStatus: computeStatus,
    subscribe(listener) {
      if (disposed || typeof listener !== 'function') return noop;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getDiagnostics,
    dispose,
  };
}
