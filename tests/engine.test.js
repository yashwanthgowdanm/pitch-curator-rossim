/* node --test tests/engine.test.js */
const test = require('node:test'), assert = require('node:assert'), C = require('../src/core.js');
const run = o => { const s = new C.Sim(Object.assign({ seed: 11 }, o)); s.run(0.1); return s; };

test('the same seed always gives the same mission', () => {
  assert.deepStrictEqual(run({}).result(), run({}).result());
});
test('a full mission finds the damage and repairs at least 95% of it', () => {
  const r = run({}).result();
  assert.ok(r.found / r.defects >= 0.95, `${r.found} of ${r.defects}`);
  assert.ok(r.after.area < 0.05 * r.before.area, `${r.after.area} cm2 left`);
});
test('every cell of the pitch is photographed', () => {
  assert.strictEqual(run({ mission: 'survey' }).scanned.indexOf(0), -1);
});
test('a survey does not change the surface', () => {
  const s = new C.Sim({ seed: 3, mission: 'survey' }), before = s.pitch.h.slice(); s.run(0.1);
  assert.deepStrictEqual(s.pitch.h, before);
});
test('stains do not trigger repairs on an undamaged pitch', () => {
  const s = new C.Sim({ seed: 4, damage: 0 });
  for (let i = 0; i < 12; i++) s.pitch.addStain(2 + i * 1.4, 1.5);
  s.run(0.1); assert.strictEqual(s.marks.length, 0);
});
test("end of a day's play repairs only near the creases and never rolls", () => {
  const s = run({ mission: 'daily' });
  assert.ok(s.stops.length && s.stops.every(q => q.mark.nearCrease));
  assert.strictEqual(s.rolled.indexOf(1), -1);
});
test('soil that is too dry or too wet is refused', () => {
  for (const moisture of [9, 32]) { const s = run({ moisture }); assert.ok(s.refused); assert.strictEqual(s.used.loam, 0); }
});
test('skipping the depth check leaves far more damage', () => {
  assert.ok(run({ laser: false }).after.area > 10 * run({}).after.area);
});
