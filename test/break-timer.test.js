const test = require('node:test');
const assert = require('node:assert/strict');
const { BreakTimer } = require('../src/break-timer');

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A clock the tests move by hand. `late` delays every callback, like a busy computer. */
function fakeClock({ late = () => 0 } = {}) {
  let time = 5000;
  let nextId = 1;
  const pending = new Map();
  return {
    now: () => time,
    setTimeout(fn, delay) {
      pending.set(nextId, { fn, at: time + delay + late() });
      return nextId++;
    },
    clearTimeout: (id) => pending.delete(id),
    pendingCount: () => pending.size,
    /** Time passes with nothing running, as when the computer sleeps. */
    sleep(ms) {
      time += ms;
    },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const due = [...pending].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        time = Math.max(time, due[1].at);
        due[1].fn();
      }
      time = Math.max(time, end);
    },
  };
}

function setup({ minutes = 20, clock = fakeClock(), ...options } = {}) {
  const timer = new BreakTimer({ intervalMs: minutes * MINUTE, breakMs: 20 * SECOND, ...clock, ...options });
  const changes = [];
  timer.on('change', () => changes.push({ state: timer.state, at: clock.now() - 5000 }));
  timer.resume();
  return { timer, clock, changes };
}

test('a break starts after exactly 20 minutes and lasts exactly 20 seconds', () => {
  const { timer, clock } = setup();
  clock.advance(20 * MINUTE - 1);
  assert.equal(timer.state, 'working');
  clock.advance(1);
  assert.equal(timer.state, 'break');
  assert.equal(timer.remainingMs, 20 * SECOND);
  clock.advance(20 * SECOND - 1);
  assert.equal(timer.state, 'break');
  clock.advance(1);
  assert.equal(timer.state, 'working');
  assert.equal(timer.remainingMs, 20 * MINUTE);
});

test('the countdown shows every second from 20 to 1, once each', () => {
  const { timer, clock } = setup();
  clock.advance(20 * MINUTE);
  const shown = [Math.ceil(timer.remainingMs / SECOND)];
  timer.on('tick', () => timer.state === 'break' && shown.push(Math.ceil(timer.remainingMs / SECOND)));
  clock.advance(20 * SECOND);
  assert.deepEqual(shown, Array.from({ length: 20 }, (_, i) => 20 - i));
});

test('2,000 cycles in a row never miss a break or drift', () => {
  const { clock, changes } = setup();
  const cycle = 20 * MINUTE + 20 * SECOND;
  const cycles = 2000;
  clock.advance(cycles * cycle);
  const breaks = changes.filter((c) => c.state === 'break');
  assert.equal(breaks.length, cycles);
  breaks.forEach((b, i) => assert.equal(b.at, i * cycle + 20 * MINUTE));
});

test('late ticks on a busy computer do not add up', () => {
  let seed = 7;
  const late = () => (seed = (seed * 16807) % 2147483647) % 900;
  const { clock, changes } = setup({ clock: fakeClock({ late }) });
  clock.advance(100 * (20 * MINUTE + 22 * SECOND));
  let started = 0;
  for (const change of changes) {
    if (change.state === 'break') {
      const length = change.at - started;
      assert.ok(length >= 20 * MINUTE && length < 20 * MINUTE + SECOND, `interval was ${length}`);
    }
    started = change.at;
  }
  assert.ok(changes.filter((c) => c.state === 'break').length >= 99);
});

test('pausing keeps the time left, for however long it lasts', () => {
  const { timer, clock } = setup();
  clock.advance(5 * MINUTE);
  timer.pause();
  assert.equal(clock.pendingCount(), 0);
  clock.advance(300 * MINUTE);
  assert.equal(timer.state, 'paused');
  assert.equal(timer.remainingMs, 15 * MINUTE);
  timer.resume();
  clock.advance(15 * MINUTE);
  assert.equal(timer.state, 'break');
});

test('pausing during a break ends it', () => {
  const { timer, clock } = setup();
  clock.advance(20 * MINUTE + 5 * SECOND);
  timer.pause();
  assert.equal(timer.state, 'paused');
  timer.resume();
  assert.equal(timer.remainingMs, 20 * MINUTE);
});

test('skipping a break starts a full interval', () => {
  const { timer, clock } = setup();
  clock.advance(20 * MINUTE + 3 * SECOND);
  timer.skipBreak();
  assert.equal(timer.state, 'working');
  assert.equal(timer.remainingMs, 20 * MINUTE);
  clock.advance(20 * MINUTE);
  assert.equal(timer.state, 'break');
});

test('skipping with no break on screen does nothing', () => {
  const { timer, clock } = setup();
  clock.advance(MINUTE);
  timer.skipBreak();
  assert.equal(timer.remainingMs, 19 * MINUTE);
});

test('a break can be started early, also while paused', () => {
  const { timer, clock } = setup();
  timer.pause();
  timer.startBreak();
  assert.equal(timer.state, 'break');
  clock.advance(5 * SECOND);
  timer.startBreak();
  assert.equal(timer.remainingMs, 15 * SECOND, 'a second request must not extend the break');
});

test('changing the interval restarts the countdown', () => {
  const { timer, clock } = setup();
  clock.advance(10 * MINUTE);
  timer.setInterval(45 * MINUTE);
  assert.equal(timer.remainingMs, 45 * MINUTE);
  clock.advance(10 * MINUTE);
  timer.setInterval(45 * MINUTE);
  assert.equal(timer.remainingMs, 35 * MINUTE, 'setting the same value must not restart it');
});

test('changing the interval during a break leaves the break alone', () => {
  const { timer, clock } = setup();
  clock.advance(20 * MINUTE + 5 * SECOND);
  timer.setInterval(30 * MINUTE);
  assert.equal(timer.state, 'break');
  assert.equal(timer.remainingMs, 15 * SECOND);
  clock.advance(15 * SECOND);
  assert.equal(timer.remainingMs, 30 * MINUTE);
});

test('changing the interval while paused stays paused', () => {
  const { timer } = setup();
  timer.pause();
  timer.setInterval(30 * MINUTE);
  assert.equal(timer.state, 'paused');
  assert.equal(timer.remainingMs, 30 * MINUTE);
});

test('waking from sleep starts a fresh interval, not an instant break', () => {
  const { timer, clock } = setup();
  clock.advance(10 * MINUTE);
  clock.sleep(8 * 60 * MINUTE);
  clock.advance(SECOND);
  assert.equal(timer.state, 'working');
  assert.ok(timer.remainingMs > 19 * MINUTE);
});

test('no break is shown on a locked screen, and the timer carries on', () => {
  let locked = true;
  const { timer, clock, changes } = setup({ canBreak: () => !locked });
  clock.advance(20 * MINUTE);
  assert.equal(timer.state, 'working');
  assert.equal(changes.some((c) => c.state === 'break'), false);
  locked = false;
  clock.advance(20 * MINUTE);
  assert.equal(timer.state, 'break');
});

test('a failing lock check still allows the break', () => {
  const { timer, clock } = setup({ canBreak: () => { throw new Error('no session bus'); } });
  clock.advance(20 * MINUTE);
  assert.equal(timer.state, 'break');
});

test('an error in a listener does not stop the clock', () => {
  const { timer, clock } = setup();
  const boom = () => { throw new Error('boom'); };
  timer.on('tick', boom);
  timer.on('change', boom);
  for (let i = 0; i < 25 * 60; i++) {
    try { clock.advance(SECOND); } catch (error) { assert.equal(error.message, 'boom'); }
    assert.equal(clock.pendingCount(), 1);
  }
  timer.off('tick', boom);
  timer.off('change', boom);
  assert.equal(timer.state, 'working');
  clock.advance(15 * MINUTE + 30 * SECOND);
  assert.equal(timer.state, 'break');
});

test('there is only ever one pending timer, whatever is pressed', () => {
  const { timer, clock } = setup({ minutes: 1 });
  const actions = ['pause', 'resume', 'startBreak', 'skipBreak', 'restart'];
  let seed = 42;
  for (let i = 0; i < 20000; i++) {
    seed = (seed * 16807) % 2147483647;
    timer[actions[seed % actions.length]]();
    clock.advance(seed % 7000);
    assert.equal(clock.pendingCount(), timer.state === 'paused' ? 0 : 1);
    assert.ok(timer.remainingMs >= 0 && timer.remainingMs <= MINUTE);
  }
});

test('real clock: a short cycle runs on time', async () => {
  const timer = new BreakTimer({ intervalMs: 1500, breakMs: 1200 });
  const at = [];
  const start = performance.now();
  const done = new Promise((resolve) => timer.on('change', () => {
    at.push(performance.now() - start);
    if (at.length === 5) { timer.pause(); resolve(); }
  }));
  timer.resume();
  await done;
  [0, 1500, 2700, 4200, 5400].forEach((expected, i) =>
    assert.ok(Math.abs(at[i] - expected) < 150, `change ${i} at ${at[i]}, expected ${expected}`));
});
