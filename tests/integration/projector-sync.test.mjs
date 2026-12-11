import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
// Node's type stripper requires explicit extensions; the app's bundler does not.
const resolver = registerHooks({ resolve(specifier, context, next) {
  return next(specifier === './model' && context.parentURL?.endsWith('/projector/watcher.ts') ? './model.ts' : specifier, context);
} });
const { watchProjector } = await import('../../src/features/projector/watcher.ts');
resolver.deregister();

const drain = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const envelope = version => ({ ok: true, snapshot: {
  room_id: 'room', version, server_time: '2026-01-01T00:00:00Z',
  run: null, round: null, roster: [], me: { choice: { option_id: 'secret' } }, reveal: null, final: null,
} });
function setup(getSnapshot) {
  let change;
  let channel;
  let unsubscribed = 0;
  let visible = true;
  const timers = new Map();
  const states = [];
  const order = [];
  const client = {
    ensureSession: async () => { order.push('session'); },
    subscribe: (room, callback, onStatus) => { order.push('subscribe'); change = callback; channel = onStatus; return () => { unsubscribed++; }; },
    getSnapshot: async () => { order.push('snapshot'); return getSnapshot(); },
  };
  const watcher = watchProjector(() => client, 'room', state => states.push(state), {
    now: () => Date.parse('2026-01-01T00:00:00Z'),
    visible: () => visible,
    schedule: (callback, delay) => { const id = {}; timers.set(id, { callback, delay }); return id; },
    cancel: id => timers.delete(id),
  });
  return { watcher, states, timers, order, signal: () => change(), channel: status => channel(status), hide: () => { visible = false; }, show: () => { visible = true; }, unsubscribed: () => unsubscribed };
}

test('subscribe-before-fetch and signals during a request queue exactly one immediate refresh', async () => {
  let resolve;
  let requests = 0;
  const context = setup(() => { requests++; return new Promise(done => { resolve = done; }); });
  await drain();
  assert.deepEqual(context.order, ['session', 'subscribe', 'snapshot']);
  context.signal(); context.signal();
  assert.equal(requests, 1);
  resolve(envelope(1));
  await drain();
  assert.equal(context.states.length, 1);
  assert.equal('me' in context.states[0].snapshot, false);
  assert.equal(context.timers.size, 1);
  const next = [...context.timers.values()][0];
  assert.equal(next.delay, 0);
  next.callback();
  await drain();
  assert.equal(requests, 2);
  context.watcher.dispose();
  resolve(envelope(2));
  await drain();
  assert.equal(context.states.length, 1, 'A disposed request must not publish.');
  assert.equal(context.timers.size, 0);
  assert.equal(context.unsubscribed(), 1);
});

test('stale responses cannot replace current room state and reconnect retains the last reveal', async () => {
  let next = envelope(3);
  const context = setup(() => { if (next instanceof Error) throw next; return next; });
  await drain();
  next = envelope(2);
  await context.watcher.refresh();
  assert.equal(context.states.length, 1);
  next = new Error('network');
  await context.watcher.refresh();
  assert.equal(context.states.at(-1).status, 'reconnecting');
  assert.equal(context.states.at(-1).snapshot.version, 3);
  assert.equal([...context.timers.values()][0].delay, 6000);
  next = envelope(4);
  await context.watcher.refresh();
  assert.equal(context.states.at(-1).status, 'ready');
  assert.equal(context.states.at(-1).snapshot.version, 4);
  assert.equal([...context.timers.values()][0].delay, 3000);
  context.watcher.dispose();
});

test('a stale but valid response after a failure clears the reconnecting state', async () => {
  let next = envelope(5);
  const context = setup(() => { if (next instanceof Error) throw next; return next; });
  await drain();
  next = new Error('network');
  await context.watcher.refresh();
  assert.equal(context.states.at(-1).status, 'reconnecting');
  next = envelope(4);
  await context.watcher.refresh();
  assert.equal(context.states.at(-1).status, 'ready');
  assert.equal(context.states.at(-1).snapshot.version, 5);
  assert.equal([...context.timers.values()][0].delay, 3000, 'Backoff resets once the backend answers.');
  context.watcher.dispose();
});

test('channel recovery refetches once; the initial subscription does not', async () => {
  const context = setup(() => envelope(1));
  await drain();
  const fetches = () => context.order.filter(value => value === 'snapshot').length;
  context.channel('SUBSCRIBED');
  await drain();
  assert.equal(fetches(), 1);
  context.channel('CHANNEL_ERROR');
  assert.equal(context.states.at(-1).status, 'reconnecting');
  context.channel('SUBSCRIBED');
  await drain();
  assert.equal(fetches(), 2);
  assert.equal(context.states.at(-1).status, 'ready');
  context.channel('SUBSCRIBED');
  await drain();
  assert.equal(fetches(), 2);
  context.watcher.dispose();
});

test('hidden state avoids requests until explicit visible refresh', async () => {
  const context = setup(() => envelope(1));
  await drain();
  context.hide();
  await context.watcher.refresh();
  assert.equal(context.order.filter(value => value === 'snapshot').length, 1);
  context.show();
  await context.watcher.refresh();
  assert.equal(context.order.filter(value => value === 'snapshot').length, 2);
  context.watcher.dispose();
});

test('missing client configuration is a recoverable unavailable state', async () => {
  const states = [];
  const timers = [];
  const watcher = watchProjector(() => { throw new Error('config'); }, 'room', state => states.push(state), {
    now: Date.now, visible: () => true, schedule: (callback, delay) => { timers.push(delay); return 1; }, cancel() {},
  });
  await drain();
  assert.equal(states[0].status, 'unavailable');
  assert.equal(states[0].snapshot, null);
  assert.equal(timers[0], 6000);
  watcher.dispose();
});
