/* Pitch Curator simulation engine.
 * No drawing and no dependencies: the same file runs in the browser and in Node.
 *
 * Units: metres for positions, millimetres for surface height, seconds for time.
 * x runs along the pitch (0 to 20.12), y runs across it (0 to 3.05).
 * The surface is a height map with 1 cm cells. 0 mm is the level the groundstaff want.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PitchCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CELL = 0.01, LEN = 20.12, WID = 3.05;
  const NX = Math.round(LEN / CELL), NY = Math.round(WID / CELL), N = NX * NY;
  const DAMAGE_MM = 1.5;            // deeper than this counts as damage

  // Where each tool sits on the robot, measured from its centre (m).
  const ROBOT = {
    length: 1.16, width: 0.80, mass: 95,
    hoodX: 0.36, hoodL: 0.40, hoodW: 0.60,
    toolX: -0.04, reachX: 0.15, reachY: 0.28,
    rollerX: -0.42, rollerW: 0.60, rollerD: 0.20
  };

  const DEFAULTS = {
    seed: 7,
    damage: 1,            // multiplier on the number of marks
    stubble: 0.25,        // grass stubble and crumbs, 0 (bare) to 1 (rough)
    mission: 'full',      // full | daily | survey
    lights: 2,            // 0 = overhead lamp, 1, 2 or 4 raking strips
    lightAngle: 14,       // degrees above the surface
    daylight: 0.08,       // stray light under the hood, 0 to 1
    threshold: 0.30,      // darkness needed to flag a cell
    overlap: 0.12,        // lane overlap
    surveySpeed: 0.40,    // m/s
    laser: true,          // measure depth before filling
    moisture: 22,         // % gravimetric
    blows: 6,             // tamper blows per plate position
    rollerMass: 60,       // kg carried by the roller
    rollPasses: 2
  };

  // Best sensitivity for each light layout, from tools/tune.js.
  const BEST_THRESHOLD = { 0: 0.15, 1: 0.15, 2: 0.30, 4: 0.50 };

  function rng(seed) {
    let a = (seed * 2654435761) >>> 0;
    const f = () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.n = () => Math.sqrt(-2 * Math.log(1 - f())) * Math.cos(6.283185 * f());
    f.r = (lo, hi) => lo + (hi - lo) * f();
    return f;
  }
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

  /* Smooth value noise, one octave, added into `out`. */
  function addNoise(out, R, spacing, amp) {
    const gx = Math.ceil(NX / spacing) + 2, gy = Math.ceil(NY / spacing) + 2;
    const g = new Float32Array(gx * gy);
    for (let i = 0; i < g.length; i++) g[i] = (R() * 2 - 1) * amp;
    const s = t => t * t * (3 - 2 * t);
    for (let j = 0; j < NY; j++) {
      const v = j / spacing, j0 = v | 0, fy = s(v - j0);
      for (let i = 0; i < NX; i++) {
        const u = i / spacing, i0 = u | 0, fx = s(u - i0), k = j0 * gx + i0;
        out[j * NX + i] += (g[k] * (1 - fx) + g[k + 1] * fx) * (1 - fy)
          + (g[k + gx] * (1 - fx) + g[k + gx + 1] * fx) * fy;
      }
    }
  }

  // ------------------------------------------------------------------ pitch
  class Pitch {
    constructor(seed, damage, stubble) {
      this.R = rng(seed);
      this.h = new Float32Array(N);       // height, mm
      this.loose = new Float32Array(N);   // uncompacted fill inside h, mm
      this.albedo = new Float32Array(N);  // how light or dark the soil is
      this.damp = new Float32Array(N);    // 0 to 1, drawing only
      this.fill = new Uint8Array(N);      // 1 where new loam was placed
      this.defects = [];
      const R = this.R;
      addNoise(this.h, R, 120, 0.7);
      addNoise(this.h, R, 34, 0.25);
      for (let i = 0; i < N; i++) { this.h[i] += R.n() * 0.07; this.albedo[i] = 1 + R.n() * 0.035; }
      addNoise(this.albedo, R, 60, 0.10);
      addNoise(this.albedo, R, 9, 0.07);
      // Short grass and crumbs stand up to about 3 mm proud. They throw small shadows of
      // their own when the light is very low.
      for (let i = 0; i < N; i++) { const a = R(), b = R(); if (a < 0.024 * stubble) this.h[i] += 0.8 + 2.4 * b * b; }
      const count = (n) => Math.max(0, Math.round(n * damage));
      for (let i = 0; i < count(7); i++) this.addStain(R.r(1, LEN - 1), R.r(0.3, WID - 0.3));
      for (let i = 0; i < count(6); i++) {
        const near = i % 2 === 0;
        const x = near ? R.r(1.15, 1.9) : LEN - R.r(1.15, 1.9);
        const y = WID / 2 + (R() < 0.5 ? -1 : 1) * R.r(0.45, 1.0);
        this.addFootmark(x, y);
      }
      for (let i = 0; i < count(6); i++) this.addCrack(R.r(3, LEN - 3), R.r(0.5, WID - 0.5));
      for (let i = 0; i < count(9); i++) {
        const x = R() < 0.5 ? R.r(5, 8.5) : LEN - R.r(5, 8.5);
        this.addBallMark(x, WID / 2 + R.r(-0.7, 0.7));
      }
    }
    _begin(kind, x, y) { this._was = new Map(); this._d = { id: this.defects.length, kind, x, y, cells: [] }; }
    _set(i, j, dz) {
      if (i < 0 || j < 0 || i >= NX || j >= NY) return;
      const k = j * NX + i;
      if (!this._was.has(k)) this._was.set(k, this.h[k]);
      this.h[k] += dz;
    }
    _end() {
      for (const [k, was] of this._was) if (was - this.h[k] > DAMAGE_MM) this._d.cells.push(k);
      if (this._d.cells.length) this.defects.push(this._d);
      const ks = [...this._was.keys()], xs = ks.map(k => k % NX), ys = ks.map(k => (k / NX) | 0);
      return ks.length ? { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } : null;
    }
    /* Boot scrape: a long oval hollow with a pushed-up rim. */
    addFootmark(x, y) {
      const R = this.R; this._begin('footmark', x, y);
      const parts = 1 + (R() * 3 | 0);
      for (let p = 0; p < parts; p++) {
        const cx = x + R.n() * 0.07, cy = y + R.n() * 0.06, a = R.r(0.09, 0.16), b = R.r(0.045, 0.075);
        const th = R.r(-0.5, 0.5), depth = R.r(5, 11), c = Math.cos(th), s = Math.sin(th);
        const m = Math.ceil(a * 1.7 / CELL), ci = Math.round(cx / CELL), cj = Math.round(cy / CELL);
        for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
          const u = (i * c + j * s) * CELL / a, v = (-i * s + j * c) * CELL / b, r = Math.hypot(u, v);
          if (r > 1.7) continue;
          const dz = r < 1 ? -depth * Math.pow(1 - r * r, 0.6) * R.r(0.85, 1.1) : 2.2 * Math.exp(-(((r - 1.18) / 0.2) ** 2));
          this._set(ci + i, cj + j, dz);
        }
      }
      return this._end();
    }
    addBallMark(x, y) {
      const R = this.R; this._begin('ball mark', x, y);
      const rad = R.r(0.028, 0.04), depth = R.r(3, 5.5), m = Math.ceil(rad * 1.6 / CELL);
      const ci = Math.round(x / CELL), cj = Math.round(y / CELL);
      for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
        const r = Math.hypot(i, j) * CELL / rad;
        if (r < 1) this._set(ci + i, cj + j, -depth * (1 - r * r * 0.8));
      }
      return this._end();
    }
    /* Shrinkage crack: a wandering line, 1 to 2 cm wide. */
    addCrack(x, y, angle) {
      const R = this.R; this._begin('crack', x, y);
      let th = angle !== undefined ? angle : (R() < 0.5 ? 0 : Math.PI / 2) + R.n() * 0.18;
      const L = R.r(0.45, 1.3), depth = R.r(8, 16), wide = R() < 0.5;
      let px = x - Math.cos(th) * L / 2, py = y - Math.sin(th) * L / 2;
      const base = th, seen = new Set();
      for (let s = 0; s < L; s += CELL / 2) {
        th += R.n() * 0.10 + (base - th) * 0.06;
        px += Math.cos(th) * CELL / 2; py += Math.sin(th) * CELL / 2;
        const i = Math.round(px / CELL), j = Math.round(py / CELL), taper = Math.min(1, 6 * Math.min(s, L - s) / L + 0.3);
        const along = Math.abs(Math.cos(th)) > 0.7;
        for (let w = 0; w <= (wide ? 1 : 0); w++) {
          const ii = i + (along ? 0 : w), jj = j + (along ? w : 0), k = jj * 1e5 + ii;
          if (seen.has(k)) continue; seen.add(k);
          this._set(ii, jj, -depth * taper * R.r(0.8, 1.1));
        }
      }
      return this._end();
    }
    /* Flat dark patch. Not damage: it is here to try to fool the camera. */
    addStain(x, y) {
      const R = this.R, a = R.r(0.05, 0.13), b = R.r(0.04, 0.1), dark = R.r(0.35, 0.6);
      const m = Math.ceil(0.2 / CELL), ci = Math.round(x / CELL), cj = Math.round(y / CELL);
      for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
        const r = Math.hypot(i * CELL / a, j * CELL / b), ii = ci + i, jj = cj + j;
        if (r < 1 && ii >= 0 && jj >= 0 && ii < NX && jj < NY) this.albedo[jj * NX + ii] *= 1 - dark * Math.min(1, (1 - r) * 4);
      }
    }
    /* What a groundsman cares about, read from the true surface. */
    metrics() {
      let area = 0, deepest = 0;
      const h = this.h;
      for (let k = 0; k < N; k++) if (h[k] < -DAMAGE_MM) { area++; if (h[k] < deepest) deepest = h[k]; }
      // Geometry only: a ball meeting a local slope s leaves about 2s off its true line.
      let bad = 0, balls = 0;
      // Test balls land on a good length: 4.5 to 9 m from either end.
      for (let i = 450; i < NX - 450; i += 6) for (let j = 77; j < NY - 77; j += 5) {
        if (i > 900 && i < NX - 900) continue;
        let sx = 0, sy = 0;
        for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const z = h[(j + b) * NX + i + a]; sx += a * z; sy += b * z; }
        const slope = Math.hypot(sx, sy) / 196 / (CELL * 1000);
        balls++; if (2 * Math.atan(slope) * 57.2958 > 2) bad++;
      }
      return { area: area * CELL * CELL * 1e4, deepest: -deepest, bounce: 100 * bad / balls };
    }
  }

  // ----------------------------------------------------------------- vision
  const DIRS = { 0: [null], 1: [[1, 0]], 2: [[1, 0], [-1, 0]], 4: [[1, 0], [-1, 0], [0, 1], [0, -1]] };

  /* Photograph a w by l patch once per light. Low light means long shadows. */
  function capture(p, i0, j0, w, l, o, R) {
    const { h, albedo } = p, e = o.lightAngle * Math.PI / 180, tan = Math.tan(e) * CELL * 1000;
    const H = (i, j) => h[clamp(j, 0, NY - 1) * NX + clamp(i, 0, NX - 1)];
    const imgs = DIRS[o.lights].map(d => {
      const im = new Float32Array(w * l);
      for (let b = 0; b < l; b++) for (let a = 0; a < w; a++) {
        const i = i0 + a, j = j0 + b, z = H(i, j);
        const gx = (H(i + 1, j) - H(i - 1, j)) / 20, gy = (H(i, j + 1) - H(i, j - 1)) / 20;
        const inv = 1 / Math.sqrt(1 + gx * gx + gy * gy);
        let lit;
        if (!d) lit = inv;
        else {
          lit = Math.max(0, (Math.sin(e) - (gx * d[0] + gy * d[1]) * Math.cos(e)) * inv / Math.sin(e));
          for (let s = 1; s <= 14; s++) if (H(i + d[0] * s, j + d[1] * s) - z > s * tan) { lit = 0; break; }
        }
        const al = albedo[clamp(j, 0, NY - 1) * NX + clamp(i, 0, NX - 1)];
        im[b * w + a] = Math.max(0, al * (o.daylight + (1 - o.daylight) * lit) * 0.5 + R.n() * 0.008);
      }
      return im;
    });
    return { imgs, w, l, score: shadowScore(imgs, w, l) };
  }

  /* Two or more lights: darkest / brightest per pixel. Soil colour cancels out,
   * so a stain scores near 0 and a hole scores near 1.
   * One light: compare with the neighbourhood, which stains can fool. */
  function shadowScore(imgs, w, l) {
    const s = new Float32Array(w * l);
    if (imgs.length > 1) {
      for (let k = 0; k < s.length; k++) {
        let lo = 9, hi = 0;
        for (const im of imgs) { const v = im[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
        s[k] = 1 - lo / (hi + 0.02);
      }
      return s;
    }
    const im = imgs[0], sat = new Float64Array((w + 1) * (l + 1)), r = 9;
    for (let b = 0; b < l; b++) for (let a = 0, row = 0; a < w; a++) { row += im[b * w + a]; sat[(b + 1) * (w + 1) + a + 1] = sat[b * (w + 1) + a + 1] + row; }
    for (let b = 0; b < l; b++) for (let a = 0; a < w; a++) {
      const x0 = Math.max(0, a - r), x1 = Math.min(w, a + r + 1), y0 = Math.max(0, b - r), y1 = Math.min(l, b + r + 1);
      const m = (sat[y1 * (w + 1) + x1] - sat[y0 * (w + 1) + x1] - sat[y1 * (w + 1) + x0] + sat[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      s[b * w + a] = clamp(1 - im[b * w + a] / (m + 0.02), 0, 1);
    }
    return s;
  }

  /* Clutter filter: keep a dark cell only if at least 6 of the 25 around it are dark.
   * Grass stubble gives lone specks; cracks and hollows give runs of cells. */
  function clean(score, thr) {
    const sat = new Int32Array((NX + 1) * (NY + 1)), on = new Uint8Array(N);
    for (let j = 0; j < NY; j++) for (let i = 0, row = 0; i < NX; i++) { row += score[j * NX + i] >= thr ? 1 : 0; sat[(j + 1) * (NX + 1) + i + 1] = sat[j * (NX + 1) + i + 1] + row; }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      if (score[j * NX + i] < thr) continue;
      const x0 = Math.max(0, i - 2), x1 = Math.min(NX, i + 3), y0 = Math.max(0, j - 2), y1 = Math.min(NY, j + 3);
      if (sat[y1 * (NX + 1) + x1] - sat[y0 * (NX + 1) + x1] - sat[y1 * (NX + 1) + x0] + sat[y0 * (NX + 1) + x0] >= 6) on[j * NX + i] = 1;
    }
    return on;
  }

  /* Join flagged cells into marks, then name each mark from its shape and place. */
  function findMarks(score, thr) {
    const seen = new Uint8Array(N), groups = [], G = 2, on = clean(score, thr);
    for (let k0 = 0; k0 < N; k0++) {
      if (seen[k0] || !on[k0]) continue;
      const st = [k0], cells = []; seen[k0] = 1;
      while (st.length) {
        const k = st.pop(); cells.push(k);
        const i = k % NX, j = (k / NX) | 0;
        for (let b = -G; b <= G; b++) for (let a = -G; a <= G; a++) {
          const ii = i + a, jj = j + b;
          if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue;
          const q = jj * NX + ii;
          if (!seen[q] && on[q]) { seen[q] = 1; st.push(q); }
        }
      }
      if (cells.length < 7) continue;
      let x0 = NX, x1 = 0, y0 = NY, y1 = 0;
      for (const k of cells) { const i = k % NX, j = (k / NX) | 0; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
      groups.push({ cells, x0, x1, y0, y1 });
    }
    return joinHalves(groups).map(name);
  }

  /* Front and back strips light the two ends of a hollow as separate crescents.
   * Two short groups facing each other along the pitch are one hollow: join them
   * and include the floor between, which has no shadow of its own. */
  function joinHalves(gs) {
    const small = g => Math.max(g.x1 - g.x0, g.y1 - g.y0) < 30;
    for (let a = 0; a < gs.length; a++) for (let b = a + 1; b < gs.length; b++) {
      const p = gs[a], q = gs[b]; if (!small(p) || !small(q)) continue;
      const share = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) + 1, gap = Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1);
      if (gap > 18 || share * 2 < Math.min(p.y1 - p.y0, q.y1 - q.y0) + 1) continue;
      const m = { x0: Math.min(p.x0, q.x0), x1: Math.max(p.x1, q.x1), y0: Math.min(p.y0, q.y0), y1: Math.max(p.y1, q.y1), cells: [] };
      for (let j = m.y0; j <= m.y1; j++) for (let i = m.x0; i <= m.x1; i++) m.cells.push(j * NX + i);
      gs[a] = m; gs.splice(b, 1); b = a;
    }
    return gs;
  }

  function name({ cells, x0, x1, y0, y1 }) {
      let mx = 0, my = 0;
      for (const k of cells) { mx += k % NX; my += (k / NX) | 0; }
      mx /= cells.length; my /= cells.length;
      let sxx = 0, syy = 0, sxy = 0;
      for (const k of cells) { const u = k % NX - mx, v = ((k / NX) | 0) - my; sxx += u * u; syy += v * v; sxy += u * v; }
      const t = (sxx + syy) / 2, d = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy);
      const elong = Math.sqrt((t + d) / Math.max(t - d, cells.length * 0.08));
      const size = Math.max(x1 - x0, y1 - y0) + 1, xm = mx * CELL;
      const kind = elong > 3.4 && size > 18 ? 'crack' : size > 13 ? 'footmark' : 'ball mark';
      return { kind, cells, x0, x1, y0, y1, x: xm, y: my * CELL, nearCrease: xm < 2.6 || xm > LEN - 2.6 };
  }

  // --------------------------------------------------------------- planning
  /* Lawnmower lanes. The robot steers all four wheels, so it changes lane by
   * crabbing sideways past the end of the pitch and never pivots on the clay. */
  function lanes(width, overlap) {
    const n = Math.ceil((WID - width) / (width * (1 - overlap)) + 1 - 1e-9), ys = [];
    for (let i = 0; i < n; i++) ys.push(width / 2 + (WID - width) * (n === 1 ? 0.5 : i / (n - 1)));
    return ys;
  }

  /* Visit order: nearest first, then uncross the route (2-opt). */
  function order(stops, sx, sy) {
    const left = stops.slice(), out = []; let x = sx, y = sy;
    while (left.length) {
      let b = 0, bd = 1e9;
      left.forEach((s, i) => { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; b = i; } });
      const s = left.splice(b, 1)[0]; out.push(s); x = s.x; y = s.y;
    }
    const D = (a, b) => a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, S = { x: sx, y: sy };
    for (let go = true, n = 0; go && n < 30; n++) {
      go = false;
      for (let i = 0; i < out.length - 1; i++) for (let j = i + 1; j < out.length; j++) {
        const a = i ? out[i - 1] : S, d = out[j + 1];
        if (D(a, out[j]) + D(out[i], d) < D(a, out[i]) + D(out[j], d) - 1e-6) { out.splice(i, j - i + 1, ...out.slice(i, j + 1).reverse()); go = true; }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- mission
  /* How well clay packs at this moisture, 0 to 1. Peak near 22 %. The peak follows
   * published roller trials; the width of the curve is an assumption. */
  const packing = m => Math.exp(-(((m - 22) / 6.5) ** 2));

  class Sim {
    constructor(opts) { this.reset(opts); }
    reset(opts) {
      this.o = Object.assign({}, DEFAULTS, opts);
      this.pitch = new Pitch(this.o.seed, this.o.damage, this.o.stubble);
      this.R = rng(this.o.seed + 991);
      this.restart();
    }
    /* Start the mission again on the pitch as it is now. */
    restart() {
      this.t = 0; this.phase = 'ready'; this.done = false;
      this.x = -1.1; this.y = lanes(ROBOT.hoodW, this.o.overlap)[0];
      this.vx = 0; this.vy = 0;
      this.tool = { x: 0, y: 0, name: 'parked', down: 0 };
      this.rollerDown = false; this.frame = null; this.lastShot = -9;
      this.score = new Float32Array(N); this.scanned = new Uint8Array(N); this.rolled = new Uint8Array(N);
      this.marks = []; this.stops = []; this.stop = null; this.stopIndex = 0;
      this.dirty = { x0: 0, x1: NX - 1, y0: 0, y1: NY - 1 };
      this.used = { loam: 0, water: 0, wh: 0, dist: 0 };
      this.before = this.pitch.metrics(); this.after = null; this.times = {};
      this.log = []; this.queue = []; this.act = null;
      for (const d of this.pitch.defects) d.found = false;
    }
    configure(o) { Object.assign(this.o, o); }
    say(msg) { this.log.push({ t: this.t, msg }); }
    touch(x0, x1, y0, y1) {
      x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(NX - 1, Math.ceil(x1)); y1 = Math.min(NY - 1, Math.ceil(y1));
      if (x1 < x0 || y1 < y0) return;
      const d = this.dirty;
      this.dirty = d ? { x0: Math.min(d.x0, x0), x1: Math.max(d.x1, x1), y0: Math.min(d.y0, y0), y1: Math.max(d.y1, y1) } : { x0, x1, y0, y1 };
    }
    start() {
      if (this.phase !== 'ready') return;
      this.phase = 'survey';
      const ys = lanes(ROBOT.hoodW, this.o.overlap);
      this.say(`Survey: ${ys.length} lanes, ${this.o.lights ? this.o.lights + ' raking light' + (this.o.lights > 1 ? 's' : '') : 'overhead lamp'}`);
      this._lanes(ys, -0.70, LEN + 0.10 - ROBOT.hoodX + 0.36, this.o.surveySpeed);
      this.queue.push({ fn: () => this._plan() });
    }
    _lanes(ys, a, b, v) {
      let atA = Math.abs(this.x - a) <= Math.abs(this.x - b);
      for (const y of ys) {
        this.queue.push({ x: atA ? a : b, y, v: 0.4 }, { x: atA ? b : a, y, v });
        atA = !atA;
      }
    }
    _plan() {
      this.times.survey = this.t;
      this.marks = findMarks(this.score, this.o.threshold);
      const flag = new Uint8Array(N);
      for (const m of this.marks) for (const k of m.cells) flag[k] = 1;
      const near = (k, r) => {
        const i = k % NX, j = (k / NX) | 0;
        for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NY && flag[jj * NX + ii]) return true; }
        return false;
      };
      for (const d of this.pitch.defects) { let c = 0; for (const k of d.cells) if (near(k, 1)) c++; d.found = c >= 0.4 * d.cells.length; }
      const truth = new Uint8Array(N);
      for (const d of this.pitch.defects) for (const k of d.cells) truth[k] = 1;
      for (const m of this.marks) {
        m.real = m.cells.some(k => { const i = k % NX, j = (k / NX) | 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const q = clamp(j + b, 0, NY - 1) * NX + clamp(i + a, 0, NX - 1); if (truth[q]) return true; } return false; });
      }
      this.found = this.pitch.defects.filter(d => d.found).length;
      this.falseAlarms = this.marks.filter(m => !m.real).length;
      const c = {}; this.marks.forEach(m => c[m.kind] = (c[m.kind] || 0) + 1);
      this.say(`Survey done: ${this.marks.length} marks` + (this.marks.length ? ' (' + Object.entries(c).map(([k, v]) => `${v} ${k}${v > 1 ? 's' : ''}`).join(', ') + ')' : ''));
      if (this.o.mission === 'survey') return this._finish();
      if (this.o.moisture < 12 || this.o.moisture > 30) {
        this.say(`Repair refused: soil is too ${this.o.moisture < 12 ? 'dry' : 'wet'} at ${this.o.moisture}%`);
        this.refused = true; return this._finish();
      }
      let todo = this.marks;
      if (this.o.mission === 'daily') {
        todo = todo.filter(m => m.nearCrease && m.kind !== 'ball mark');
        this.say(`Match rules: ${todo.length} foothole${todo.length === 1 ? '' : 's'} near the creases, the rest left alone`);
      }
      // Cut each mark into windows the tool carriage can reach without driving.
      const WX = 28, WY = 54, stops = [];
      for (const m of todo) {
        const nx = Math.ceil((m.x1 - m.x0 + 5) / WX), ny = Math.ceil((m.y1 - m.y0 + 5) / WY);
        const cx = (m.x0 + m.x1) / 2, cy = (m.y0 + m.y1) / 2;
        for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
          const x = cx + (a - (nx - 1) / 2) * WX, y = cy + (b - (ny - 1) / 2) * WY;
          const cells = m.cells.filter(k => Math.abs(k % NX - x) <= WX / 2 && Math.abs(((k / NX) | 0) - y) <= WY / 2);
          if (cells.length) stops.push({ mark: m, cells, x: x * CELL, y: y * CELL, tries: 0, state: 'waiting' });
        }
      }
      this.stops = order(stops, this.x, this.y);
      this.stops.forEach((s, i) => this.queue.push({ fn: () => { this.phase = 'repair'; this.stop = s; this.stopIndex = i; } }, { x: s.x - ROBOT.toolX, y: s.y, v: 0.4 }, { fn: () => this._repair(s) }));
      this.queue.push({ fn: () => this._roll() });
    }
    /* One stop: measure, sweep, wet, fill, tamp, check, and top up once if low. */
    _repair(s) {
      const { pitch: p, o } = this, h = p.h, ci = Math.round(s.x / CELL), cj = Math.round(s.y / CELL);
      const x0 = Math.max(0, ci - 15), x1 = Math.min(NX - 1, ci + 15), y0 = Math.max(0, cj - 28), y1 = Math.min(NY - 1, cj + 28);
      const ring = []; for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) ring.push(h[j * NX + i]);
      ring.sort((a, b) => a - b);
      const level = clamp(ring[Math.round(ring.length * 0.6)], -1.2, 1.2);
      const need = new Map(), acts = [];
      const flagged = new Set();
      for (const k of s.cells) { const i = k % NX, j = (k / NX) | 0; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const ii = i + a, jj = j + b; if (ii >= x0 && ii <= x1 && jj >= y0 && jj <= y1) flagged.add(jj * NX + ii); } }
      const measure = () => {
        need.clear();
        if (o.laser) { for (const k of flagged) { const d = level - h[k] + this.R.n() * 0.25; if (d > 1.0) need.set(k, d); } }
        else if (!s.tries) for (const k of s.cells) need.set(k, 7);
        return need.size;
      };
      s.state = 'working';
      const work = () => {
        const list = [...need.keys()].sort((a, b) => ((a / NX) | 0) - ((b / NX) | 0) || a - b);
        const ml = [...need.values()].reduce((a, b) => a + b, 0) * 0.1;           // 1 cm2 x 1 mm = 0.1 ml
        const BULK = 1.45;                                                        // loose loam takes this much more room
        const out = [];
        if (!s.tries) out.push({ tool: 'brush', dur: 3, cells: list, fn: k => { const r = 3, i = k % NX, j = (k / NX) | 0; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue; const q = jj * NX + ii; if (h[q] > level + 0.6) h[q] += (level + 0.3 - h[q]) * 0.3; } } });
        out.push({ tool: 'mist', dur: 1.5 + list.length / 120, cells: list, fn: k => { p.damp[k] = 1; this.used.water += 0.03; } });
        out.push({ tool: 'nozzle', dur: 1 + ml * BULK / 12, cells: list, fn: k => { const d = need.get(k) * BULK * (1 + this.R.n() * 0.04); h[k] += d; p.loose[k] += d; p.fill[k] = 1; this.used.loam += d * 0.1 * 1.25 / 1000; } });
        // 8 cm plate positions that cover the filled cells
        const plates = new Map();
        for (const k of list) { const a = ((k % NX) / 7) | 0, b = (((k / NX) | 0) / 7) | 0; plates.set(b * 1000 + a, [a * 7 + 3, b * 7 + 3]); }
        const rate = 0.42 * packing(o.moisture), target = 1 / BULK;
        const pl = [...plates.values()];
        out.push({
          tool: 'tamper', dur: pl.length * o.blows / 4 + 0.5, cells: pl.map(q => clamp(q[1], 0, NY - 1) * NX + clamp(q[0], 0, NX - 1)), hit: true,
          fn: k => {
            const i = k % NX, j = (k / NX) | 0, left = target + (1 - target) * Math.pow(1 - rate, o.blows);
            for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
              const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue; const q = jj * NX + ii;
              if (p.loose[q] > 0) { h[q] -= p.loose[q] * (1 - left); p.loose[q] *= (left - target) / Math.max(left, 1e-6); }
            }
            this.packed = 100 * (1 - (left - target) / (1 - target));
          }
        });
        return out;
      };
      const seq = [{ tool: 'laser', dur: 2, sweep: true, end: () => {
        const n = measure();
        if (n < 4) { s.state = 'skipped'; this.say(`Stop ${this.stopIndex + 1}: laser finds no hole, moving on`); this.act = null; return; }
        if (!s.tries) this.say(`Stop ${this.stopIndex + 1}: ${s.mark.kind}, ${o.laser ? Math.max(...need.values()).toFixed(0) + ' mm deep' : 'depth guessed'}`);
        acts.push(...work(), { tool: 'laser', dur: 1.5, sweep: true, end: () => {
          if (o.laser && s.tries < 1) { let low = 0; for (const k of flagged) if (level - h[k] > DAMAGE_MM) low++; if (low > 3) { s.tries++; measure(); this.say(`Stop ${this.stopIndex + 1}: ${low} cm² still low, topping up`); acts.push(...work()); return; } }
          s.state = 'done';
        } });
      } }];
      acts.push(...seq);
      this.act = { acts, box: { x0, x1, y0, y1 }, s, cur: null };
    }
    _roll() {
      this.times.repair = this.t; this.stop = null; this.tool.name = 'parked'; this.tool.down = 0;
      if (this.o.mission === 'daily') { this.say('No rolling: match rules limit it to the permitted times'); return this._finish(); }
      if (!this.o.rollPasses || !this.o.rollerMass) return this._finish();
      this.phase = 'roll'; this.rollerDown = true;
      const ys = lanes(ROBOT.rollerW, 0.08), all = [];
      for (let n = 0; n < this.o.rollPasses; n++) all.push(...(n % 2 ? ys.slice().reverse() : ys));
      this.say(`Finishing roll: ${this.o.rollPasses} pass${this.o.rollPasses > 1 ? 'es' : ''}, ${this.o.rollerMass} kg on the roller`);
      this._lanes(all, -0.15, LEN + 0.55, 0.19);     // 0.7 km/h
      this.queue.push({ fn: () => this._finish() });
    }
    _finish() {
      this.rollerDown = false; this.stop = null; this.tool.name = 'parked'; this.tool.down = 0; this.queue = [];
      this.phase = 'done'; this.done = true; this.times.total = this.t; this.vx = this.vy = 0;
      this.after = this.pitch.metrics();
      this.say(`Finished in ${Math.round(this.t / 60)} min`);
    }
    step(dt) {
      if (this.done || this.phase === 'ready') return;
      this.t += dt;
      let watts = 55;                               // computer, lights, sensors
      if (this.act) watts += this._work(dt);
      else {
        let left = dt; this.vx = this.vy = 0;
        while (left > 1e-9 && this.queue.length && !this.act) {
          const q = this.queue[0];
          if (q.fn) { this.queue.shift(); q.fn(); continue; }
          const dx = q.x - this.x, dy = q.y - this.y, d = Math.hypot(dx, dy), m = Math.min(d, q.v * left);
          if (d > 1e-9) {
            this.x += dx / d * m; this.y += dy / d * m; this.vx = dx / d * q.v; this.vy = dy / d * q.v;
            this.used.dist += m; watts += ROBOT.mass * 9.81 * 0.08 * q.v / 0.6 * (m / (q.v * dt));
          }
          left -= m / q.v;
          if (d - m < 1e-6) this.queue.shift();
        }
      }
      this.used.wh += watts * dt / 3600;
      if (this.done) return;
      if (this.phase === 'survey') {
        const hx = this.x + ROBOT.hoodX, key = hx + this.y * 100;
        if (Math.abs(key - this.lastShot) >= 0.18) { this.lastShot = key; this._shoot(hx); }
      }
      if (this.rollerDown && Math.abs(this.vx) > 0) this._press(dt);
    }
    _shoot(hx) {
      const w = 40, l = 60, i0 = Math.round(hx / CELL) - 20, j0 = Math.round(this.y / CELL) - 30;
      if (i0 + 20 < 0 || i0 + 20 >= NX) return;
      const f = this.frame = capture(this.pitch, i0, j0, w, l, this.o, this.R); f.i0 = i0; f.j0 = j0;
      for (let b = 0; b < l; b++) for (let a = 0; a < w; a++) {
        const i = i0 + a, j = j0 + b; if (i < 0 || j < 0 || i >= NX || j >= NY) continue;
        // Skip the frame border, where the one-light comparison has fewer neighbours.
        const k = j * NX + i; if (this.scanned[k] && (a < 4 || b < 4 || a >= w - 4 || b >= l - 4)) continue;
        this.score[k] = f.score[b * w + a]; this.scanned[k] = 1;
      }
      this.touch(i0, i0 + w, j0, j0 + l);
    }
    _work(dt) {
      const A = this.act; this.vx = this.vy = 0;
      if (!A.cur) {
        const a = A.acts.shift();
        if (!a) { this.act = null; this.tool.down = 0; return 0; }
        A.cur = a; a.t = 0; a.i = 0; this.tool.name = a.tool;
      }
      const a = A.cur, B = A.box; a.t += dt;
      const f = Math.min(1, a.t / a.dur);
      if (a.cells && a.cells.length) {
        const to = Math.min(a.cells.length, Math.floor(f * a.cells.length + 1e-6));
        while (a.i < to) a.fn(a.cells[a.i++]);
        const k = a.cells[Math.min(a.cells.length - 1, to)];
        this.tool.x = (k % NX) * CELL - this.x - ROBOT.toolX; this.tool.y = ((k / NX) | 0) * CELL - this.y;
        this.tool.down = a.hit ? Math.abs(Math.sin(a.t * Math.PI * 4)) : 1;
        this.touch(B.x0 - 4, B.x1 + 4, B.y0 - 4, B.y1 + 4);
      } else { this.tool.x = -ROBOT.reachX + 2 * ROBOT.reachX * f; this.tool.y = 0; this.tool.down = 0; }
      if (f >= 1) { A.cur = null; if (a.end) a.end(); }
      return a.tool === 'tamper' ? 160 : 40;
    }
    /* A rigid roller rides on the high spots and presses those down. */
    _press() {
      const { pitch: p, o } = this, rx = this.x + ROBOT.rollerX, i1 = Math.round(rx / CELL);
      const i0 = this._ri === undefined || Math.abs(this._ri - i1) > 30 ? i1 : this._ri; this._ri = i1;
      const j0 = Math.max(0, Math.round((this.y - 0.3) / CELL)), j1 = Math.min(NY - 1, Math.round((this.y + 0.3) / CELL));
      const k = clamp(0.38 * (o.rollerMass / 60) * packing(o.moisture), 0, 0.9), dir = i1 >= i0 ? 1 : -1;
      for (let i = i0; i !== i1; i += dir) {
        if (i < 0 || i >= NX) continue;
        const line = []; for (let j = j0; j <= j1; j++) line.push(p.h[j * NX + i]);
        const m = line.sort((a, b) => a - b)[(line.length * 0.6) | 0];       // level of the sound ground
        for (let j = j0; j <= j1; j++) { const q = j * NX + i, d = p.h[q] - m; if (d > 0) p.h[q] -= d * k; if (this.rolled[q] < 9) this.rolled[q]++; p.damp[q] *= 0.6; }
      }
      this.touch(Math.min(i0, i1) - 2, Math.max(i0, i1) + 2, j0 - 2, j1 + 2);
    }
    /* Run to the end without drawing. */
    run(dt) { this.start(); for (let n = 0; !this.done && n < 1e6; n++) this.step(dt || 0.1); return this.result(); }
    result() {
      const d = this.pitch.defects;
      return { before: this.before, after: this.after, defects: d.length, found: this.found, falseAlarms: this.falseAlarms, marks: this.marks.length, stops: this.stops.length, skipped: this.stops.filter(s => s.state === 'skipped').length, times: this.times, used: this.used, refused: !!this.refused };
    }
  }

  return { CELL, LEN, WID, NX, NY, ROBOT, DEFAULTS, BEST_THRESHOLD, DAMAGE_MM, Pitch, Sim, capture, shadowScore, clean, findMarks, lanes, order, packing, rng };
});
