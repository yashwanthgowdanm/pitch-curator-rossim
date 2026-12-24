/* The Pitch Curator robot as a three.js model.
 * Local axes: +X forward, +Y up, +Z to the robot's right. Sizes in metres, from PitchCore.ROBOT. */
(function (root) {
  'use strict';
  root.buildRobot = function (THREE, R) {
    const g = new THREE.Group(), shell = [];
    const mat = (color, rough, metal, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal }, extra));
    const M = {
      green: mat(0x14502c, 0.32, 0.05), cream: mat(0xf3ead2, 0.45, 0), dark: mat(0x1b1d1c, 0.75, 0.1),
      rubber: mat(0x161616, 0.95, 0), steel: mat(0xd4d6d6, 0.22, 0.95), alu: mat(0xa9adae, 0.4, 0.8),
      red: mat(0xa3161f, 0.35, 0), led: mat(0xffffff, 0.4, 0, { emissive: 0xfff2cf, emissiveIntensity: 0 }),
      laser: mat(0xff2a2a, 0.4, 0, { emissive: 0xff1010, emissiveIntensity: 0 }), amber: mat(0xffa21a, 0.4, 0, { emissive: 0xff8a00, emissiveIntensity: 0.4 }),
      loam: mat(0x7a5532, 1, 0)
    };
    const add = (geo, m, x, y, z, parent) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; (parent || g).add(o); return o; };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const cyl = (r, h, n) => new THREE.CylinderGeometry(r, r, h, n || 28);
    /* Box with rounded edges, w along X, h along Y, d along Z. */
    const rbox = (w, h, d, r) => {
      const b = Math.min(0.012, r / 2), W = w / 2 - b, H = h / 2 - b, q = r, s = new THREE.Shape();
      s.moveTo(-W + q, -H); s.lineTo(W - q, -H); s.quadraticCurveTo(W, -H, W, -H + q); s.lineTo(W, H - q); s.quadraticCurveTo(W, H, W - q, H);
      s.lineTo(-W + q, H); s.quadraticCurveTo(-W, H, -W, H - q); s.lineTo(-W, -H + q); s.quadraticCurveTo(-W, -H, -W + q, -H);
      const e = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 8 });
      e.translate(0, 0, -(d - 2 * b) / 2); return e;
    };

    // Frame
    for (const z of [-0.315, 0.315]) add(rbox(1.10, 0.05, 0.03, 0.008), M.alu, 0.0, 0.265, z);
    for (const x of [-0.17, 0.13]) add(box(0.03, 0.04, 0.63), M.alu, x, 0.265, 0);

    // Wheels: each one drives and steers
    const wheels = [];
    for (const x of [-0.27, 0.27]) for (const z of [-0.375, 0.375]) {
      const st = new THREE.Group(); st.position.set(x, 0, z); g.add(st);
      const w = add(cyl(0.105, 0.07, 36), M.rubber, 0, 0.105, 0, st); w.rotation.x = Math.PI / 2;
      const hub = add(cyl(0.055, 0.074, 24), M.cream, 0, 0, 0, w); hub.castShadow = false;
      for (let i = 0; i < 5; i++) { const b = add(cyl(0.007, 0.078, 8), M.dark, Math.cos(i * 1.257) * 0.034, 0, Math.sin(i * 1.257) * 0.034, w); b.castShadow = false; }
      add(box(0.05, 0.02, 0.09), M.dark, 0, 0.225, 0, st);
      add(cyl(0.028, 0.07), M.dark, 0, 0.262, 0, st);
      wheels.push({ st, w });
    }

    // Light hood: black box open at the bottom, four LED strips just above the soil
    const hx = R.hoodX, hl = R.hoodL, hw = R.hoodW;
    shell.push(add(rbox(hl, 0.17, hw, 0.03), M.green, hx, 0.165, 0));
    for (const s of [-1, 1]) {
      add(box(0.008, 0.06, hw), M.rubber, hx + s * (hl / 2 - 0.004), 0.05, 0);
      add(box(hl, 0.06, 0.008), M.rubber, hx, 0.05, s * (hw / 2 - 0.004));
    }
    const strips = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => add(a ? box(0.012, 0.014, hw - 0.04) : box(hl - 0.04, 0.014, 0.012), M.led.clone(), hx + a * (hl / 2 + 0.004), 0.028, b * (hw / 2 + 0.004)));
    shell.push(add(rbox(0.26, 0.07, 0.40, 0.025), M.green, hx - 0.01, 0.275, 0));
    add(cyl(0.045, 0.06), M.dark, hx, 0.33, 0); add(cyl(0.03, 0.012), M.steel, hx, 0.365, 0);
    add(box(0.004, 0.018, 0.50), M.cream, hx + hl / 2 + 0.001, 0.17, 0);
    for (const s of [-1, 1]) add(box(hl - 0.06, 0.018, 0.004), M.cream, hx, 0.17, s * (hw / 2 + 0.001));
    add(box(0.02, 0.03, 0.58), M.rubber, 0.575, 0.12, 0);      // bumper

    // Rear body: battery, computer and loam hopper above the roller
    shell.push(add(rbox(0.40, 0.17, 0.56, 0.05), M.green, -0.385, 0.375, 0));
    for (const s of [-1, 1]) { add(box(0.34, 0.014, 0.004), M.cream, -0.385, 0.405, s * 0.281); add(box(0.34, 0.005, 0.004), M.cream, -0.385, 0.385, s * 0.281); }
    add(cyl(0.085, 0.05), M.cream, -0.33, 0.475, -0.12); add(cyl(0.075, 0.052), M.loam, -0.33, 0.4765, -0.12);
    add(cyl(0.03, 0.02), M.amber, -0.52, 0.465, 0.19); const beacon = add(cyl(0.022, 0.05), M.amber, -0.52, 0.495, 0.19);
    add(cyl(0.04, 0.02), M.dark, -0.33, 0.468, 0.12); add(cyl(0.032, 0.03), M.red, -0.33, 0.49, 0.12);   // emergency stop
    add(cyl(0.006, 0.30, 8), M.dark, -0.54, 0.60, -0.2); const ball = add(new THREE.SphereGeometry(0.028, 24, 16), M.red, -0.54, 0.765, -0.2);
    const seam = add(new THREE.TorusGeometry(0.0282, 0.002, 6, 32), M.cream, 0, 0, 0, ball); seam.castShadow = false;

    // Roller on lifting arms
    const roll = new THREE.Group(); roll.position.set(R.rollerX, R.rollerD / 2, 0); g.add(roll);
    const drum = add(cyl(R.rollerD / 2, R.rollerW, 48), M.steel, 0, 0, 0, roll); drum.rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) { const c = add(cyl(0.07, 0.004), M.green, 0, s * (R.rollerW / 2 + 0.001), 0, drum); for (let i = 0; i < 6; i++) add(box(0.012, 0.006, 0.12), M.cream, 0, 0, 0, c).rotation.y = i * Math.PI / 3; }
    for (const s of [-1, 1]) { const a = add(rbox(0.05, 0.20, 0.012, 0.012), M.alu, 0.0, 0.07, s * 0.312, roll); a.castShadow = false; }

    // Tool carriage: a beam that slides along X, and a trolley that slides along Z
    for (const z of [-0.29, 0.29]) add(cyl(0.008, 0.32, 10), M.steel, R.toolX, 0.235, z).rotation.z = Math.PI / 2;
    const beam = new THREE.Group(); beam.position.set(R.toolX, 0.235, 0); g.add(beam);
    add(box(0.045, 0.035, 0.60), M.alu, 0, 0, 0, beam); add(box(0.047, 0.006, 0.56), M.red, 0, 0.018, 0, beam);
    const trolley = new THREE.Group(); beam.add(trolley);
    add(rbox(0.12, 0.07, 0.11, 0.012), M.cream, 0, 0.045, 0, trolley);
    const tool = (name, build) => { const t = new THREE.Group(); trolley.add(t); build(t); return [name, t]; };
    const tools = Object.fromEntries([
      tool('tamper', t => { add(cyl(0.012, 0.16), M.steel, 0, -0.06, 0, t); add(rbox(0.08, 0.018, 0.08, 0.006), M.steel, 0, -0.142, 0, t); add(cyl(0.026, 0.09), M.dark, 0, 0.09, 0, t); }),
      tool('nozzle', t => { add(cyl(0.013, 0.13), M.dark, 0.05, -0.05, 0.035, t); const c = add(new THREE.ConeGeometry(0.018, 0.045, 20), M.red, 0.05, -0.135, 0.035, t); c.rotation.x = Math.PI; }),
      tool('mist', t => { add(cyl(0.006, 0.13), M.steel, 0.05, -0.05, -0.035, t); add(cyl(0.014, 0.02), M.alu, 0.05, -0.12, -0.035, t); }),
      tool('brush', t => { const b = add(cyl(0.024, 0.09, 14), M.loam, -0.05, -0.135, 0, t); b.rotation.x = Math.PI / 2; t.userData.spin = b; add(cyl(0.007, 0.12), M.steel, -0.05, -0.06, 0.0, t); }),
      tool('laser', t => { add(box(0.03, 0.03, 0.05), M.dark, -0.05, -0.01, 0.045, t); })
    ]);
    const line = new THREE.Mesh(box(0.004, 0.002, 0.56), M.laser); line.position.set(0, -0.228, 0); line.visible = false; beam.add(line);
    const hose = new THREE.Mesh(new THREE.BufferGeometry(), M.dark); hose.castShadow = true; g.add(hose);

    let spin = 0, steer = 0, lift = 0;
    const travel = { tamper: 0.082, nozzle: 0.06, mist: 0.04, brush: 0.074, laser: 0 };
    return {
      group: g,
      setGhost(on) { M.green.transparent = on; M.green.opacity = on ? 0.16 : 1; M.green.depthWrite = !on; M.green.needsUpdate = true; for (const s of shell) s.castShadow = !on; },
      /* dt is display time. simDt is mission time, for wheel rotation. */
      update(sim, dt, simDt, clock) {
        g.position.set(sim.x - 10.06, 0, sim.y - 1.525);
        const v = Math.hypot(sim.vx, sim.vy);
        if (v > 0.01) {
          let a = Math.atan2(sim.vy, sim.vx), s = 1;
          if (a > 1.6) { a -= Math.PI; s = -1; } if (a < -1.6) { a += Math.PI; s = -1; }
          if (Math.abs(sim.vx) < 1e-6) { a = Math.PI / 2; s = Math.sign(sim.vy); }
          steer += (a - steer) * Math.min(1, dt * 9); spin += s * v * Math.min(simDt, dt * 4) / 0.105;
          if (sim.rollerDown) drum.rotation.y -= sim.vx * Math.min(simDt, dt * 4) / 0.1;
        }
        for (const w of wheels) { w.st.rotation.y = -steer; w.w.rotation.y = -spin; }
        lift += ((sim.rollerDown ? 0 : 0.035) - lift) * Math.min(1, dt * 5); roll.position.y = R.rollerD / 2 + lift;
        const t = sim.tool, k = Math.min(1, dt * 14);
        const tx = t.name === 'parked' ? 0 : Math.max(-R.reachX, Math.min(R.reachX, t.x)), ty = t.name === 'parked' ? 0 : Math.max(-0.23, Math.min(0.23, t.y));
        beam.position.x += (R.toolX + tx - beam.position.x) * k; trolley.position.z += (ty - trolley.position.z) * k;
        for (const n in tools) {
          const on = t.name === n, d = on ? -travel[n] * (n === 'tamper' ? Math.abs(Math.sin(clock * 12.5)) : 1) : 0;
          tools[n].position.y += (d - tools[n].position.y) * (n === 'tamper' ? 1 : k);
        }
        if (t.name === 'brush') tools.brush.userData.spin.rotation.y = clock * 30;
        line.visible = t.name === 'laser'; M.laser.emissiveIntensity = 3;
        const a = new THREE.Vector3(-0.25, 0.43, -0.12), b = new THREE.Vector3(beam.position.x + 0.05, 0.30, trolley.position.z + 0.035);
        hose.geometry.dispose(); hose.geometry = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, new THREE.Vector3((a.x + b.x) / 2, 0.52, (a.z + b.z) / 2), b), 14, 0.010, 7);
        const n = sim.o.lights, scan = sim.phase === 'survey', fl = Math.floor(clock * 16) % Math.max(1, n);
        strips.forEach((s, i) => { s.visible = i < n; s.material.emissiveIntensity = scan && n ? (i < n ? (i === fl ? 5 : 0.8) : 0) : 0; });
        M.amber.emissiveIntensity = sim.phase === 'ready' || sim.done ? 0.3 : 0.4 + 2.2 * Math.max(0, Math.sin(clock * 6)); void beacon;
      }
    };
  };
})(typeof self !== 'undefined' ? self : this);
