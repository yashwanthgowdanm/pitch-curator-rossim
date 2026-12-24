/* Runs whole missions on many random pitches and saves the averages the web page shows.
 * Usage: node tools/bench.js [pitches]   (default 24) */
const fs = require('fs'), path = require('path'), C = require('../src/core.js');
const n = +process.argv[2] || 24;
function avg(o) {
  const r = { found: 0, defects: 0, falseAlarms: 0, areaBefore: 0, areaAfter: 0, bounceBefore: 0, bounceAfter: 0, minutes: 0, loam: 0, wh: 0 };
  for (let s = 1; s <= n; s++) {
    const q = new C.Sim(Object.assign({ seed: 100 + s }, o)).run(0.1);
    r.found += q.found; r.defects += q.defects; r.falseAlarms += q.falseAlarms / n; r.areaBefore += q.before.area / n; r.areaAfter += q.after.area / n;
    r.bounceBefore += q.before.bounce / n; r.bounceAfter += q.after.bounce / n; r.minutes += q.times.total / 60 / n; r.loam += q.used.loam / n; r.wh += q.used.wh / n;
  }
  r.recall = 100 * r.found / r.defects;
  for (const k in r) r[k] = +r[k].toFixed(2);
  return r;
}
const survey = o => avg(Object.assign({ mission: 'survey' }, o)), best = C.BEST_THRESHOLD;
const out = { pitches: n, layout: {}, daylight: {}, angle: {}, full: {} };
// Every layout runs at its own best sensitivity, so no layout is held back by another's setting.
for (const l of [0, 1, 2, 4]) { out.layout[l] = survey({ lights: l, threshold: best[l] }); out.daylight[l] = survey({ lights: l, threshold: best[l], daylight: 0.4 }); console.log('lights', l, out.layout[l].recall, out.layout[l].falseAlarms, '| 40% daylight', out.daylight[l].recall, out.daylight[l].falseAlarms); }
for (const a of [6, 10, 14, 20, 28, 40]) { out.angle[a] = survey({ lightAngle: a }); console.log('angle', a, out.angle[a].recall, out.angle[a].falseAlarms); }
for (const [k, o] of Object.entries({ standard: {}, noLaser: { laser: false }, noRoll: { rollPasses: 0 }, dry: { moisture: 13 }, daily: { mission: 'daily' } })) console.log(k, out.full[k] = avg(o));
fs.writeFileSync(path.join(__dirname, '../src/results.js'), '/* Written by tools/bench.js. Do not edit by hand. */\nvar PITCH_RESULTS = ' + JSON.stringify(out, null, 1) + ';\nif (typeof module === "object") module.exports = PITCH_RESULTS;\n');
