/* Saves one simulated photo set so the Python tests can check they agree with the web engine. */
const fs = require('fs'), path = require('path'), C = require('../src/core.js');
const S = new C.Sim({ seed: 5, mission: 'survey' }), d = S.pitch.defects.find(q => q.kind === 'footmark'), r4 = a => Array.from(a, v => +v.toFixed(4));
const f = C.capture(S.pitch, Math.round(d.x * 100) - 20, Math.round(d.y * 100) - 30, 40, 60, S.o, C.rng(1));
S.run(0.1); const flagged = []; S.score.forEach((v, k) => { if (v >= S.o.threshold) flagged.push(k); });
fs.writeFileSync(path.join(__dirname, '../ros2_ws/src/pitch_curator/test/fixture.json'), JSON.stringify({ w: f.w, l: f.l, images: f.imgs.map(r4), score: r4(f.score), lanes: C.lanes(0.6, 0.12), flagged, marks: S.marks.map(m => [m.kind, m.cells.length, m.x0, m.x1, m.y0, m.y1]) }));
