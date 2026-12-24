/* Wires the engine, the 3D scene and the controls together. */
(function () {
  'use strict';
  const C = PitchCore, THREE = window.THREE, $ = id => document.getElementById(id), D = C.DEFAULTS;
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  // ---------------------------------------------------------------- options
  const OPTS = [
    { k: 'mission', n: 'Job', list: [['full', 'Between matches: repair and roll'], ['daily', "End of a day's play: footholes only"], ['survey', 'Survey only: touch nothing']] },
    { k: 'lights', n: 'Lights', num: 1, list: [[2, 'Two low strips, front and back'], [4, 'Four low strips'], [1, 'One low strip'], [0, 'Overhead lamp']] },
    { k: 'lightAngle', n: 'Lamp angle', r: [5, 40, 1], u: '°', h: 'Lower shows shallower marks, but grass starts to cast shadows too.' },
    { k: 'threshold', n: 'Darkness needed to flag', h: 'Changing the lights sets this to the best value for that layout.', r: [0.1, 0.8, 0.05], f: v => Math.round(v * 100) + '%' },
    { k: 'daylight', n: 'Daylight leaking in', r: [0, 0.8, 0.02], f: v => Math.round(v * 100) + '%' },
    { k: 'laser', n: 'Check depth with laser before filling', bool: 1 },
    { k: 'surveySpeed', n: 'Survey speed', r: [0.1, 0.8, 0.05], f: v => v.toFixed(2) + ' m/s' },
    { k: 'overlap', n: 'Lane overlap', r: [0, 0.5, 0.02], f: v => Math.round(v * 100) + '%' },
    { k: 'moisture', n: 'Soil moisture', r: [8, 34, 1], u: '%', h: 'Clay packs best near 22%. The robot refuses below 12% or above 30%.' },
    { k: 'blows', n: 'Tamper blows', r: [1, 14, 1] },
    { k: 'rollerMass', n: 'Weight on roller', r: [0, 90, 5], u: ' kg' },
    { k: 'rollPasses', n: 'Roller passes', r: [0, 6, 1] },
    { k: 'damage', n: 'Amount of damage', r: [0, 2, 0.25], f: v => Math.round(v * 100) + '%', fresh: 1 },
    { k: 'stubble', n: 'Grass stubble', r: [0, 1, 0.05], f: v => Math.round(v * 100) + '%', fresh: 1, h: 'Damage and stubble changes make a new pitch.' }
  ];
  const PRESETS = [
    ['Upgraded robot', {}], ['Original idea: one strip', { lights: 1, threshold: 0.15 }], ['Overhead lamp', { lights: 0, threshold: 0.15 }], ['No depth check', { laser: false }],
    ["End of a day's play", { mission: 'daily' }], ['Dry pitch', { moisture: 13 }]
  ];
  let opts = Object.assign({}, D);
  try { const s = JSON.parse(localStorage.getItem('pitch-curator') || '{}'); for (const k in D) if (typeof s[k] === typeof D[k]) opts[k] = s[k]; } catch (e) { /* storage is optional */ }
  const save = () => { try { localStorage.setItem('pitch-curator', JSON.stringify(opts)); } catch (e) { /* storage is optional */ } };

  const show = (o, v) => o.f ? o.f(v) : v + (o.u || '');
  $('opts').innerHTML = OPTS.map(o => o.list
    ? `<div class="opt"><label for="o-${o.k}">${o.n}</label><select id="o-${o.k}">${o.list.map(l => `<option value="${l[0]}">${l[1]}</option>`).join('')}</select></div>`
    : o.bool ? `<label class="check"><input type="checkbox" id="o-${o.k}"> ${o.n}</label>`
      : `<div class="opt"><label for="o-${o.k}">${o.n}<output id="v-${o.k}"></output></label><input type="range" id="o-${o.k}" min="${o.r[0]}" max="${o.r[1]}" step="${o.r[2]}">${o.h ? `<p>${o.h}</p>` : ''}</div>`).join('');
  const syncOpts = () => { for (const o of OPTS) { const e = $('o-' + o.k); if (o.bool) e.checked = opts[o.k]; else e.value = opts[o.k]; if (o.r) $('v-' + o.k).textContent = show(o, opts[o.k]); }
    document.querySelectorAll('#presets button').forEach((b, i) => { const p = Object.assign({}, D, PRESETS[i][1]); b.setAttribute('aria-pressed', OPTS.every(o => p[o.k] === opts[o.k])); }); };
  $('presets').innerHTML = PRESETS.map((p, i) => `<button data-p="${i}">${p[0]}</button>`).join('');

  // ------------------------------------------------------------------ state
  const sim = new C.Sim(opts);
  let S = null, robot = null, playing = false, speed = 15, camMode = 'follow', brush = null, clock = 0, balls = [], liveAt = 0, live = sim.before, needPaint = true;
  try { S = buildScene(THREE, C, $('view')); robot = buildRobot(THREE, C.ROBOT); S.scene.add(robot.group); }
  catch (e) { $('now').textContent = 'This browser cannot show 3D. Skip to result still works.'; }

  function reset(kind) {          // 'pitch': new surface.  'run': same surface, new mission
    if (kind === 'pitch') sim.reset(opts); else { sim.configure(opts); sim.refused = false; sim.restart(); }
    playing = false; live = sim.before; needPaint = true; clearBalls(); logN = -1; lastFrame = null; drawShots(null); hud();
  }
  function begin() { if (sim.done) reset('run'); if (sim.phase === 'ready') { sim.configure(opts); sim.start(); } playing = true; hud(); }

  // --------------------------------------------------------------- controls
  function setOpt(o, v) {
    opts[o.k] = v; if (o.k === 'lights') opts.threshold = C.BEST_THRESHOLD[v]; save(); syncOpts();
    if (o.fresh) return reset('pitch');
    sim.configure(opts); if (o.k === 'threshold') needPaint = true;
    // Anything that changes the plan starts the mission over on the same pitch.
    if (sim.phase !== 'ready' && ['mission', 'lights', 'overlap'].includes(o.k)) reset('run');
  }
  for (const o of OPTS) $('o-' + o.k).addEventListener(o.fresh ? 'change' : 'input', e => setOpt(o, o.bool ? e.target.checked : o.r || o.num ? +e.target.value : e.target.value));
  for (const o of OPTS) if (o.fresh) $('o-' + o.k).addEventListener('input', e => { $('v-' + o.k).textContent = show(o, +e.target.value); });
  $('presets').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; opts = Object.assign({}, D, { seed: opts.seed }, PRESETS[b.dataset.p][1]); save(); syncOpts(); reset('pitch'); begin(); });
  $('go').onclick = () => { if (playing) { playing = false; hud(); } else begin(); };
  $('speed').onchange = e => { speed = +e.target.value; };
  $('skip').onclick = () => { begin(); $('now').textContent = 'Working it out'; setTimeout(() => { for (let n = 0; !sim.done && n < 1e6; n++) sim.step(0.1); needPaint = true; live = sim.after; hud(); }, 30); };
  $('again').onclick = () => { reset('run'); begin(); };
  $('fresh').onclick = () => { opts.seed = 1 + Math.floor(Math.random() * 9999); save(); reset('pitch'); };
  const press = (box, b) => box.querySelectorAll('button[data-cam],button[data-mode],button[data-b]').forEach(x => x.setAttribute('aria-pressed', x === b));
  const HINT = { eye: 'Fresh loam shows darker, and damp loam darker still.', camera: 'What the robot knows. Red cells are dark enough to flag. Grey is not scanned yet.', height: 'The true surface, which the robot never sees whole. Blue is low, orange is high.' };
  $('modehint').textContent = HINT.eye;
  $('modes').onclick = e => { const b = e.target.closest('button'); if (!b) return; press($('modes'), b); $('modehint').textContent = HINT[b.dataset.mode]; if (S) S.setMode(b.dataset.mode); needPaint = true; };
  $('ghost').onchange = e => robot && robot.setGhost(e.target.checked);
  $('brush').onclick = e => { const b = e.target.closest('button'); if (!b) return; brush = brush === b.dataset.b ? null : b.dataset.b; press($('brush'), brush ? b : null); $('view').classList.toggle('brush', !!brush); };

  // ----------------------------------------------------------------- camera
  const CAMS = { follow: { az: 0.75, el: 0.40, dist: 3.4 }, tools: { az: 1.32, el: 0.30, dist: 1.9 }, pitch: { az: 1.571, el: 0.5, dist: 22 }, top: { az: 1.571, el: 1.5, dist: 4.6 } };
  function setCam(m) { camMode = m; if (S) Object.assign(S.view, CAMS[m]); if (S && m === 'pitch') S.view.dist = 17 * Math.max(1, 1.75 / S.cam.aspect); document.querySelectorAll('.cams [data-cam]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cam === m)); }
  document.querySelector('.cams').onclick = e => { const b = e.target.closest('[data-cam]'); if (b) setCam(b.dataset.cam); };
  const zoom = f => { S.view.dist = Math.max(0.8, Math.min(60, S.view.dist * f)); };
  $('zin').onclick = () => zoom(0.75); $('zout').onclick = () => zoom(1.33);
  if (S) {
    const cv = $('view'), pts = new Map(); let moved = 0, pinch = 0;
    cv.onpointerdown = e => { pts.set(e.pointerId, e); moved = 0; pinch = 0; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => {
      const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.clientX, dy = e.clientY - p.clientY; pts.set(e.pointerId, e); moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(pinch / d); pinch = d; return; }
      S.view.az += dx * 0.006; S.view.el = Math.max(0.04, Math.min(1.55, S.view.el + dy * 0.005));
    };
    cv.onpointerup = e => { pts.delete(e.pointerId); if (moved < 6 && brush) { const p = S.pick(e); if (p) hurt(brush, p.x, p.y); } };
    cv.onpointercancel = e => pts.delete(e.pointerId);
    cv.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey || document.activeElement === cv || matchMedia('(min-width:1001px)').matches) { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); } }, { passive: false });
  }
  function hurt(kind, x, y) {
    const b = kind === 'crack' ? sim.pitch.addCrack(x, y, Math.random() * 3.14) : kind === 'footmark' ? sim.pitch.addFootmark(x, y) : sim.pitch.addBallMark(x, y);
    if (b) sim.touch(b.x0 - 2, b.x1 + 2, b.y0 - 2, b.y1 + 2);
    live = sim.pitch.metrics(); if (sim.phase === 'ready') sim.before = live;
    if (sim.phase !== 'ready' && sim.phase !== 'survey') $('bowlhint').textContent = 'The survey is over, so the robot has not seen this mark. Press Run again.';
    hud();
  }

  // ------------------------------------------------------------- bowl an over
  function clearBalls() { for (const b of balls) if (b.o) { S.scene.remove(b.o, b.l); } balls = []; }
  $('bowl').onclick = () => {
    if (!S) return; clearBalls(); setCam('pitch'); $('bowlhint').textContent = 'Bowling';
    const h = sim.pitch.h;
    for (let n = 0; n < 6; n++) {
      const x = C.LEN - 5.2 - Math.random() * 3, y = C.WID / 2 + (Math.random() - 0.5) * 1.2, i = Math.round(x * 100), j = Math.round(y * 100); let sy = 0;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) sy += b * h[(j + b) * C.NX + i + a];
      const turn = 2 * Math.atan(sy / 196 / 10), o = new THREE.Mesh(new THREE.SphereGeometry(0.036, 20, 14), new THREE.MeshStandardMaterial({ color: 0xa3161f, roughness: 0.4 })); o.castShadow = true; o.visible = false;
      const off = Math.abs(turn) * 57.3 > 2, l = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: off ? 0xd4121f : 0xffffff })); S.scene.add(o, l);
      balls.push({ o, l, x: x - 10.06, z: y - 1.525, turn, off, t: -n * 0.75, hit: false, px: x, py: y });
    }
  };
  function moveBalls(dt) {
    if (!balls.length) return; let run = false;
    for (const b of balls) {
      if (b.end) continue; run = true; b.t += dt; if (b.t < 0) continue;
      const v = 20, t1 = (b.x + 9.4) / v, x0 = -9.4, z0 = -0.55; b.o.visible = true;
      const at = t => { if (t < t1) { const f = t / t1; return [x0 + (b.x - x0) * f, 2.1 * (1 - f * f) * (1 + 0.1 * f) + 0.036, z0 + (b.z - z0) * f]; } const u = t - t1, d = Math.atan2(b.z - z0, b.x - x0) + b.turn; return [b.x + Math.cos(d) * v * 0.8 * u, 0.036 + 2.9 * u - 4.9 * u * u, b.z + Math.sin(d) * v * 0.8 * u]; };
      const p = at(Math.min(b.t, t1 + 0.42)); b.o.position.set(...p);
      if (b.t >= t1 && !b.hit) { b.hit = true; hurt('ball', b.px, b.py); }
      if (b.t >= t1 + 0.42) { b.end = true; b.o.visible = false; }
      const pts = []; for (let i = 0; i <= 26; i++) pts.push(new THREE.Vector3(...at(Math.min(b.t, t1 + 0.42) * i / 26)));
      b.l.geometry.dispose(); b.l.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.012, 5);
    }
    if (!run && !balls.told) { balls.told = true; const n = balls.filter(b => b.off).length; $('bowlhint').textContent = n ? `${n} of 6 left their line by more than 2° (red). Every ball also left a new mark.` : 'All six came off straight, within 2°. Every ball also left a new mark.'; }
  }

  // ------------------------------------------------------------------ readouts
  const NAMES = { 0: ['Overhead'], 1: ['From front'], 2: ['From front', 'From back'], 4: ['From front', 'From back', 'From right', 'From left'] };
  let lastFrame = null, logN = -1;
  function drawShots(f) {
    const names = NAMES[sim.o.lights].concat('Dark ÷ bright'), box = $('shots'); if (sim.o.lights < 2) names[1] = 'Dark spots';
    if (box.children.length !== names.length || box.dataset.n !== names.join()) { box.dataset.n = names.join(); box.innerHTML = names.map(n => `<figure><canvas width="60" height="40"></canvas><figcaption>${n}</figcaption></figure>`).join(''); }
    if (!f) return;
    [...f.imgs, null].forEach((im, q) => {
      const c = box.children[q] && box.children[q].firstChild; if (!c) return; const x = c.getContext('2d'), d = x.createImageData(60, 40), thr = sim.o.threshold;
      for (let r = 0; r < 40; r++) for (let s = 0; s < 60; s++) { const k = s * f.w + (f.w - 1 - r), o = (r * 60 + s) * 4; if (im) { const v = Math.min(255, im[k] * 400); d.data.set([v, v * 0.94, v * 0.82, 255], o); } else { const z = f.score[k], on = z >= thr, v = 236 - z * 190; d.data.set(on ? [226, 38, 48, 255] : [v, v, v, 255], o); } }
      x.putImageData(d, 0, 0);
    });
  }
  const mmss = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const TOOL = { laser: 'measuring depth', brush: 'sweeping out loose soil', mist: 'dampening the hole', nozzle: 'filling with loam', tamper: 'tamping the fill' };
  function sentence() {
    if (sim.phase === 'ready') return 'Ready. Press Start to survey and repair this pitch.';
    if (sim.done) return sim.refused ? `Repair refused: the soil is too ${opts.moisture < 12 ? 'dry' : 'wet'}.` : sim.o.mission === 'survey' ? `Survey finished. ${sim.marks.length} marks found.` : `Finished in ${Math.round(sim.t / 60)} minutes.`;
    if (sim.phase === 'survey') return 'Surveying the pitch';
    if (sim.phase === 'roll') return 'Finishing roll';
    return `Stop ${sim.stopIndex + 1} of ${sim.stops.length}: ` + (sim.act ? (TOOL[sim.tool.name] || 'working') : 'driving there');
  }
  function progress() {
    if (sim.done) return 1; if (sim.phase === 'ready') return 0; const T = C.LEN * 2.6;
    if (sim.phase === 'survey') return 0.15 * Math.min(1, sim.t / (6 * C.LEN * 1.12 / sim.o.surveySpeed + 1));
    if (sim.phase === 'repair') return 0.15 + 0.45 * sim.stopIndex / Math.max(1, sim.stops.length);
    return 0.6 + 0.4 * Math.min(1, (sim.t - sim.times.repair) / Math.max(1, sim.o.rollPasses * 6 * T / 2.3 / 0.19));
  }
  function hud() {
    $('now').textContent = sentence(); $('go').textContent = playing ? 'Pause' : sim.phase === 'ready' || sim.done ? 'Start' : 'Resume';
    $('clock').textContent = mmss(sim.t); $('prog').value = progress();
    const b = sim.before, a = live, planned = sim.found !== undefined && sim.phase !== 'ready' && sim.phase !== 'survey', u = sim.used;
    const rows = [['Damaged area', `${Math.round(b.area)} → ${Math.round(a.area)} cm²`], ['Deepest hole', `${b.deepest.toFixed(0)} → ${a.deepest.toFixed(0)} mm`], ['Test balls off line by 2° or more', `${b.bounce.toFixed(1)} → ${a.bounce.toFixed(1)}%`],
      ['Damage found', planned ? `${sim.found} of ${sim.pitch.defects.length}` : '–'], ['False alarms', planned ? sim.falseAlarms : '–'], ['Loam used', u.loam.toFixed(1) + ' kg'], ['Fill packed', sim.packed && u.loam ? Math.round(sim.packed) + '%' : '–'], ['Battery used', u.wh.toFixed(0) + ' Wh']];
    $('stats').innerHTML = rows.map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('');
    if (sim.log.length !== logN) { logN = sim.log.length; $('log').innerHTML = sim.log.length ? sim.log.slice(-60).reverse().map(l => `<li><span>${mmss(l.t)}</span>${esc(l.msg)}</li>`).join('') : '<li><span></span>Nothing yet</li>'; }
  }

  // --------------------------------------------------------------------- loop
  function advance(dt) {
    clock += dt; let ran = 0;
    if (playing && !sim.done) { ran = dt * speed; for (let left = ran; left > 1e-6 && !sim.done; left -= 0.05) sim.step(Math.min(0.05, left)); if (sim.done) { playing = false; live = sim.after; } }
    if (sim.frame !== lastFrame) { lastFrame = sim.frame; if (sim.frame) drawShots(sim.frame); }
    if (!S) return; moveBalls(dt);
    robot.update(sim, dt, ran, clock);
    if (needPaint) { S.paint(sim, true); needPaint = false; } else S.paint(sim);
    S.drawMarks(sim);
    const v = S.view, wide = camMode === 'pitch'; v.tx = wide ? 0 : robot.group.position.x + (camMode === 'tools' ? -0.02 : 0); v.tz = wide ? 0 : robot.group.position.z; v.ty = camMode === 'follow' ? 0.18 : camMode === 'tools' ? 0.12 : 0;
  }
  function draw(dt, snap) { if (!S) return; S.place(dt, snap); S.render(robot.group.position); }
  let last = 0, hudAt = 0;
  function loop(t) { const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t; advance(dt); draw(dt);
    if (playing && t - liveAt > 900 && sim.phase !== 'survey') { liveAt = t; live = sim.pitch.metrics(); }
    if (t - hudAt > 160 && playing) { hudAt = t; hud(); } requestAnimationFrame(loop); }
  function fit() { if (!S) return; const r = $('stage').getBoundingClientRect(); if (r.width && r.height) S.resize(r.width, r.height, Math.min(window.devicePixelRatio || 1, 2)); }
  const ro = new ResizeObserver(fit); ro.observe($('stage'));

  // ------------------------------------------------------------- lower sections
  $('steps').innerHTML = [['Survey', 'Drives lanes at 0.4 m/s and photographs every patch under each strip in turn.'], ['Measure', 'Parks over a mark and runs a laser line across it. No depth means no repair.'], ['Fill', 'Sweeps, dampens, then doses matching loam to the measured volume.'], ['Tamp', 'A motor-driven plate packs the fill. A second laser pass checks it and tops up if it is low.'], ['Roll', 'A light finishing roll at 0.7 km/h, unless match rules say no.']].map(s => `<li><b>${s[0]}</b>${s[1]}</li>`).join('');
  $('bom').innerHTML = [
    ['Drive', 'Four hub motors, four steering servos', 'Slides sideways between lanes. A robot that pivots would scuff the clay.', '900'], ['Frame and covers', 'Aluminium extrusion, folded sheet', 'Stiff enough to carry the roller load', '450'],
    ['Light hood', 'Global-shutter camera, two LED strips, rubber skirt', 'The shadow trick needs a dark box', '340'], ['Depth check', 'Laser line module read by the same camera', 'Gives the volume to fill', '60'],
    ['Tool carriage', 'Two belt axes, 30 × 50 cm reach', 'Reaches a whole footmark from one parking spot', '350'], ['Tamper', 'Motor and cam, 8 cm plate', 'A solenoid is too weak and runs hot', '140'],
    ['Loam doser', 'Auger, 8 kg hopper, mist nozzle, brush', 'Damp loam blocks a simple nozzle', '260'], ['Roller', '20 cm steel drum on lifting arms', 'Finishing only', '220'],
    ['Position', 'Four corner tags with a wide camera, plus an IMU', 'Centimetre accuracy on a 20 m strip without satellites', '250'], ['Computer and controller', 'Jetson Orin Nano class board, ESP32', 'ROS 2 above, hard limits and stop button below', '400'],
    ['Power', '24 V 20 Ah battery, fused, contactor', 'About 480 Wh. A full mission uses about 80 Wh in the simulator.', '320']
  ].map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') + '<tr><td>Total</td><td></td><td></td><td>about 3,690</td></tr>';
  { const R = window.PITCH_RESULTS, L = R.layout, bars = (rows, best, max, f) => rows.map((r, i) => `<div${i === best ? ' class="best"' : ''}><span>${r[0]}</span><i style="width:${Math.max(0.5, 100 * r[1] / max)}%"></i><b>${f(r[1])}</b></div>`).join('');
    $('testnote').textContent = `Averages over the same ${R.pitches} random pitches for every row. A false alarm costs a few seconds: the laser finds no hole and the robot drives on.`;
    const pc = v => Math.round(v) + '%', fa = v => v ? v.toFixed(1) : '0';
    $('b1').innerHTML = '<tr><th></th><th>Found</th><th>False alarms per pitch</th><th>Found with 40% daylight</th></tr>' + [[0, 'Overhead lamp'], [1, 'One strip'], [2, 'Two strips'], [4, 'Four strips']].map(([k, n]) => `<tr${k === 2 ? ' class="best"' : ''}><td>${n}</td><td>${pc(L[k].recall)}</td><td>${fa(L[k].falseAlarms)}</td><td>${pc(R.daylight[k].recall)}</td></tr>`).join('');
    $('b2').innerHTML = bars(['6', '10', '14', '20', '28', '40'].map(a => [a + '°' + (R.angle[a].falseAlarms ? `, ${fa(R.angle[a].falseAlarms)} false` : ''), R.angle[a].recall]), 2, 100, pc);
    const n = v => Math.round(v).toLocaleString('en-US'), F = R.full;
    $('facts').innerHTML = [[`${n(F.standard.areaBefore)} → ${n(F.standard.areaAfter)} cm²`, 'damaged area per pitch, full mission'], [`${n(F.noLaser.areaBefore)} → ${n(F.noLaser.areaAfter)} cm²`, 'the same robot filling without a depth check'], [`${Math.round(F.standard.minutes)} min`, 'for a full mission with two roller passes'], [`${Math.round(F.noRoll.minutes)} min`, 'without rolling, with the same damaged area left']].map(f => `<div><b>${f[0]}</b><span>${f[1]}</span></div>`).join(''); }
  function ray() {
    const a = +$('rayA').value, t = Math.tan(a * Math.PI / 180), y = 130, x0 = 210, dep = 22, x1 = 420, reach = Math.min(x1 - x0, dep / t), lx = x0 - 190 * Math.cos(a / 57.3), ly = y - 190 * Math.sin(a / 57.3), full = dep / t >= x1 - x0;
    $('rayO').textContent = `${a}°, shadow ${(1 / t).toFixed(1)} × the depth`;
    const ex = full ? x1 : x0 + reach, ey = full ? y + (x1 - x0) * t : y + dep;
    $('ray').innerHTML = `<path d="M0 ${y}H${x0}V${y + dep}H${x1}V${y}H520V210H0z" fill="#c9a56c"/><path d="M${x0} ${y}V${y + dep}H${full ? x1 : ex}${full ? 'V' + Math.min(ey, y + dep) : ''}z" fill="#3a2914"/><path d="M${lx} ${ly}L${ex} ${ey}" stroke="#e0a100" stroke-width="3"/><rect x="${lx - 13}" y="${ly - 9}" width="22" height="18" rx="4" fill="#b3202b"/><g fill="currentColor" font-size="15" font-family="inherit"><text x="${Math.max(8, lx - 14)}" y="${ly - 18}">Lamp</text><text x="${x0}" y="${y + dep + 24}" fill="#2c1e0c">Shadow in the hole</text></g>`;
  }
  $('rayA').oninput = ray; ray();
  { const m = location.hostname.match(/^([\w-]+)\.github\.io$/), p = location.pathname.split('/')[1]; if (m && p) { $('repo').href = `https://github.com/${m[1]}/${p}`; $('repo').hidden = false; } }

  // --------------------------------------------------------------------- start
  function boot(d) {
    if (d && d.opts) { opts = Object.assign({}, D, d.opts); sim.reset(opts); live = sim.before; }
    syncOpts(); drawShots(null); hud(); setCam('follow'); fit(); robot && robot.update(sim, 0, 0, 0); advance(0); draw(0, true);
    if (!window.__FILM) requestAnimationFrame(loop);
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ opts }));
  if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
  window.PitchApp = { sim, S, robot, opts, advance, draw, setCam, reset, begin, hud, set speed(v) { speed = v; }, set needPaint(v) { needPaint = v; }, set camMode(v) { camMode = v; } };
})();
