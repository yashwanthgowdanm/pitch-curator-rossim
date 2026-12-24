/* For each light layout, tries every sensitivity on the same pitches.
 * Prints "found % / false alarms per pitch". Usage: node tools/tune.js [pitches] [stubble] [daylight] */
const C = require('../src/core.js'), n = +process.argv[2] || 10, stubble = +(process.argv[3] || 0.25), daylight = +(process.argv[4] || 0.08);
const T = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7];
for (const lights of [0, 1, 2, 4]) {
  const f = T.map(() => 0), a = T.map(() => 0); let d = 0;
  for (let s = 1; s <= n; s++) {
    const S = new C.Sim({ seed: 200 + s, mission: 'survey', lights, stubble, daylight }), plan = S._plan, finish = S._finish;
    S._plan = function () { this._finish = () => {}; T.forEach((t, i) => { this.o.threshold = t; plan.call(this); f[i] += this.found; a[i] += this.falseAlarms / n; }); finish.call(this); };
    S.run(0.1); d += S.pitch.defects.length;
  }
  console.log(`${lights} lights  ` + T.map((t, i) => `${t}: ${(100 * f[i] / d).toFixed(0)}%/${a[i].toFixed(1)}`).join('  '));
}
