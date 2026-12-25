import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';

// Run the same TypeScript modules as the browser without requiring a WebGL context.
const bundle = buildSync({
  stdin: {
    contents: ['engine/physics', 'engine/launch', 'engine/items', 'engine/trackModel', 'data/teams', 'data/tracks', 'data/drivers']
      .map(path => `export * from './src/game/${path}';`).join('\n'),
    resolveDir: process.cwd(),
  },
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const {
  gridSlot, GRID_SIZE, launchTiming, TrackModel, Racer, TEAMS, TRACKS, DRIVERS,
  idleInput, stepRacer, DRIFT_OT_MAX, CAN_LIMIT, ItemSystem, TOSS_RELEASE,
} = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

const track = new TrackModel(TRACKS[0]);
const dt = 1 / 120;

// Część układów jeździ w drugą stronę (zgodnie z realnymi obwodami), więc
// pozycje na trasie podajemy w "nowych" współrzędnych, a zakręty zmieniają znak.
const REVERSED = new Set(['italy', 'japan', 'britain', 'belgium', 'monaco', 'brazil', 'austria', 'netherlands', 'emirates']);
const arc = (m, s) => (REVERSED.has(m.def.id) ? (m.length - s) % m.length : s);

function racer(model, s, velocity = 0, slot = 0) {
  const car = new Racer(slot, TEAMS[slot], DRIVERS[slot * 2], !slot, 1);
  car.lapCount = 0;
  car.place_at(model, s, 0);
  car.vx = velocity * Math.sin(car.heading);
  car.vz = velocity * Math.cos(car.heading);
  car.vf = velocity;
  return car;
}

test('each driver fits their own staggered grid box on every layout', () => {
  for (const t of TRACKS) {
    const m = new TrackModel(t);
    let left = 0;
    for (let k = 0; k < GRID_SIZE; k++) {
      const grid = gridSlot(k, m.halfWidth);
      const r = racer(m, grid.s);
      r.place_at(m, grid.s, grid.lateral);
      const start = [r.x, r.y, r.z];
      for (let j = 0; j < 900; j++) stepRacer(r, { ...idleInput(), throttle: 1 }, m, dt, () => {}, false);
      assert.deepEqual([r.x, r.y, r.z], start);
      const loc = m.locate(r.x, r.z, r.idx);
      assert.ok(Math.abs(loc.lateral - grid.lateral) < 0.05);
      if (loc.lateral < 0) left++;
    }
    assert.equal(left, GRID_SIZE / 2, t.name);
  }
});

test('later throttle gives a stronger launch, holding gas all countdown causes wheelspin', () => {
  const timings = [4.5, 2.4, null, 1.35, 0.7, 0.12];
  const results = timings.map(lead => {
    const r = racer(track, 12);
    const { power, duration, wheelspin } = launchTiming(lead);
    r.stall = wheelspin;
    if (power) r.applyBoost(duration, power);
    for (let j = 0; j < 120; j++) stepRacer(r, { ...idleInput(), throttle: 1 }, track, dt, () => {}, true);
    return r.s;
  });
  for (let i = 1; i < results.length; i++) assert.ok(results[i] > results[i - 1], results.join(','));
  assert.equal(launchTiming(null).duration, 0);
  assert.ok(launchTiming(0.35, true).duration > launchTiming(0.35).duration);
});

test('wheelspin still slows an early starter after a push from the following row', () => {
  const early = racer(track, 12);
  const normal = racer(track, 12);
  early.stall = launchTiming(4).wheelspin;
  for (let i = 0; i < 90; i++) {
    if (i === 50) early.applyBoost(0, 5);
    for (const r of [early, normal]) stepRacer(r, { ...idleInput(), throttle: 1 }, track, dt, () => {}, true);
  }
  assert.ok(early.s < normal.s && early.speed < normal.speed);
});

test('a short countersteer corrects the line, a held input swaps sides without spending OT', () => {
  const r = racer(track, 20, 45);
  const events = [];
  function drive(frames, steer, drift = true) {
    for (let i = 0; i < frames; i++) {
      stepRacer(r, { ...idleInput(), throttle: 1, steer, drift, driftPressed: !events.length }, track, dt, e => events.push(e), true);
    }
  }
  drive(32, -1);
  const energy = r.drift.ot;
  drive(8, 1);
  assert.equal(r.drift.dir, -1);
  drive(25, 1);
  assert.equal(r.drift.dir, 1);
  assert.ok(r.visualYaw < 0 && r.drift.ot > energy);
  assert.equal(r.ot.active, 0);
  const stored = r.drift.ot;
  const before = r.speed;
  drive(1, 0, false);
  assert.ok(r.speed > before && r.ot.active >= stored);
  assert.equal(events.filter(e => e.type === 'hop').length, 1);
  assert.equal(events.filter(e => e.type === 'ot').length, 1);
  assert.equal(events.filter(e => e.type === 'transfer').length, 1);
});

test('single held drift negotiates real left/right bends with digital inputs', () => {
  for (const [id, start, end, inputs] of [
    ['italy', 755, 816, [[780, -1], [802, 1]]],
    ['italy', 1528, 1650, [[1560, -1], [1614, 1], [1640, -1]]],
    ['japan', 390, 490, [[430, -1], [480, 1]]],
    ['britain', 1468, 1755, [[1499, -1], [1550, 1], [1620, -1], [1694, 1], [1746, -1]]],
  ]) {
    const m = new TrackModel(TRACKS.find(t => t.id === id));
    const rev = REVERSED.has(id);
    const from = rev ? arc(m, end) : start;
    const to = rev ? arc(m, start) : end;
    const r = racer(m, from, 48);
    const events = [];
    for (let i = 0; i < 1200 && r.s < to; i++) {
      const hit = inputs.find(([until]) => (rev ? r.s >= arc(m, until) : r.s <= until));
      const steer = hit ? (rev ? -hit[1] : hit[1]) : 0;
      stepRacer(r, { ...idleInput(), throttle: 1, steer, drift: true, driftPressed: i === 0 }, m, dt, e => events.push(e), true);
      assert.ok(r.drift.active && Math.abs(r.lateral) < m.halfWidth, `${id} at ${r.s}`);
      assert.equal(r.ot.active, 0);
    }
    assert.ok(r.s >= to);
    assert.equal(events.filter(e => e.type === 'transfer').length, inputs.length - 1);
    assert.ok(r.drift.ot > 1 && r.drift.ot <= DRIFT_OT_MAX);
  }
});

// Only the pickup sign and the boost pad need a canvas in ItemSystem.
function itemSystem() {
  const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) }, {
    get: (o, key) => o[key] ?? (() => {}),
  });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try { return new ItemSystem(track, true); }
  finally { delete globalThis.document; }
}

function useItem(type, halo = false) {
  const items = itemSystem();
  const attacker = racer(track, 75, 0, 1);
  const victim = racer(track, 95);
  victim.canisters = 9;
  if (halo) victim.halo = 1;
  attacker.item = type;
  attacker.itemCount = 1;
  const events = [];
  const drive = frame => items.update(dt, frame * dt, [attacker, victim], frame ? [] : [{ r: attacker, backward: false }], () => {}, e => events.push(e));
  for (let frame = 0; frame < 120; frame++) {
    drive(frame);
    if (frame === 10) {
      assert.ok(attacker.toss.elapsed < TOSS_RELEASE);
      assert.equal(items.tyres.length + items.bottles.length, 0);
    }
    if (frame === 36) assert.equal(items.tyres.length + items.bottles.length, 1);
  }
  assert.equal(attacker.toss, null);
  assert.equal(attacker.item, null);
  return { victim, items, events };
}

test('both tyre types eject collectible fuel on impact, never through a shield', () => {
  for (const type of ['tyre', 'homing']) {
    const { items, victim, events } = useItem(type);
    assert.equal(victim.canisters, 6);
    assert.equal(victim.fuelBonus, 0.03);
    assert.equal(events.find(e => e.type === 'hit').lost, 3);
    const drops = items.fuel.pickups.filter(p => p.drop);
    assert.equal(drops.length, 3);
    items.update(1.5, 2.5, [], [], () => {}, () => {});
    const pickup = drops[0].drop;
    const third = racer(track, pickup.s, 0, 2);
    third.place_at(track, pickup.s, pickup.lat);
    items.update(dt, 2.6, [third], [], () => {}, () => {});
    assert.equal(third.canisters, 1);
    third.canisters = CAN_LIMIT;
    items.update(dt, 2.7, [third], [], () => {}, () => {});
    assert.equal(third.canisters, CAN_LIMIT);
    items.dispose();
    const safe = useItem(type, true);
    assert.equal(safe.victim.canisters, 9);
    assert.equal(safe.victim.spin.time, 0);
    safe.items.dispose();
  }
});

test('a second hit while spinning does not spill more fuel; dropped cans expire', () => {
  const { items, victim } = useItem('tyre');
  const attacker = racer(track, 75, 0, 1);
  attacker.item = 'tyre';
  attacker.itemCount = 1;
  const events = [];
  for (let frame = 0; frame < 120; frame++) {
    items.update(dt, frame * dt, [victim, attacker], frame ? [] : [{ r: attacker, backward: false }], () => {}, e => events.push(e));
  }
  assert.equal(events.filter(e => e.type === 'hit').length, 0);
  assert.equal(victim.canisters, 6);
  items.update(12, 16, [], [], () => {}, () => {});
  assert.ok(items.fuel.pickups.every(p => !p.drop));
  items.dispose();
});

test('all eleven cars retain drift and OT through a chicane at each speed class', () => {
  for (const team of TEAMS) for (const cls of [0, 1, 2]) {
    const driver = DRIVERS.find(d => d.teamId === team.id);
    const r = new Racer(0, team, driver, true, cls);
    r.place_at(track, arc(track, 820), 0);
    r.vx = Math.sin(r.heading) * r.stats.top;
    r.vz = Math.cos(r.heading) * r.stats.top;
    let transfers = 0;
    for (let i = 0; r.s < arc(track, 747) && i < 600; i++) {
      stepRacer(r, { ...idleInput(), throttle: 1, steer: r.s >= arc(track, 781) ? 1 : -1, drift: true, driftPressed: i === 0 }, track, dt,
        e => { if (e.type === 'transfer') transfers++; }, true);
      assert.ok(Math.abs(r.lateral) < track.halfWidth);
    }
    assert.equal(transfers, 1);
    assert.ok(r.s >= arc(track, 747) && r.drift.ot > 1 && r.ot.active === 0);
  }
});

test('champagne splashes drivers ahead after the throw, oil lands behind', () => {
  const spray = useItem('champagne');
  assert.ok(spray.victim.champagne > 0);
  assert.ok(spray.events.some(e => e.type === 'splash' && e.hitPlayer));
  assert.equal(spray.victim.canisters, 9);
  spray.items.dispose();
  const oil = useItem('oil');
  assert.ok(oil.items.oils[0].s < 75);
  oil.items.dispose();
});