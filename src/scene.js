/* The ground, the light and the camera. Turns the height map into something you can see. */
(function (root) {
  'use strict';
  root.buildScene = function (THREE, C, canvas) {
    const { NX, NY, LEN, WID } = C;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!root.__FILM });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, 0.05, 400);
    scene.fog = new THREE.Fog(0xe9dcc0, 45, 170);
    const tex = (w, h, draw, srgb) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
    const rnd = C.rng(3);

    // Late-afternoon sky, also used for reflections
    const skyT = tex(8, 256, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#4f8fc4'); g.addColorStop(0.36, '#a9cbdc'); g.addColorStop(0.5, '#f4e2bd'); g.addColorStop(0.505, '#5b7a45'); g.addColorStop(1, '#3f5f30'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(190, 24, 24), new THREE.MeshBasicMaterial({ map: skyT, side: THREE.BackSide, fog: false }));
    scene.add(sky);
    const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 24), new THREE.MeshBasicMaterial({ map: skyT, side: THREE.BackSide })));
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es).texture;
    const sun = new THREE.DirectionalLight(0xffe2b0, 2.7), off = new THREE.Vector3(-4.2, 3.9, -4.6);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004; sun.shadow.radius = 3;
    Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 14 });
    scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfe3f2, 0x6d7f45, 0.55));

    // Outfield, square and neighbouring strips
    const lambert = (o) => new THREE.MeshLambertMaterial(o);
    const flat = (w, d, m, x, y, z) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); p.rotation.x = -Math.PI / 2; p.position.set(x, y, z); p.receiveShadow = true; scene.add(p); return p; };
    const grass = (a, b, dots) => tex(512, 512, (x, w, h) => { x.fillStyle = a; x.fillRect(0, 0, w, h); x.fillStyle = b; x.fillRect(0, 0, w / 2, h); for (let i = 0; i < dots; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '20,45,10' : '190,205,110'},${rnd() * 0.16})`; x.fillRect(rnd() * w, rnd() * h, 1.5, 3 + rnd() * 4); } });
    const og = grass('#5c8a3c', '#6d9a47', 26000); og.repeat.set(14, 34);
    const outfield = new THREE.Mesh(new THREE.CircleGeometry(175, 64), lambert({ map: og })); outfield.rotation.x = -Math.PI / 2; outfield.position.y = -0.012; outfield.receiveShadow = true; 
    { const uv = outfield.geometry.attributes.uv, p = outfield.geometry.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 90, p.getY(i) / 90); og.repeat.set(9, 60); }
    scene.add(outfield);
    const sg = grass('#7f9c4b', '#88a452', 30000); sg.repeat.set(6, 5);
    flat(26, 21.4, lambert({ map: sg }), 0, -0.006, 0);
    [-9.3, -6.2, -3.1, 3.1, 6.2, 9.3].forEach((z, i) => flat(LEN, 2.95, lambert({ color: ['#a8a565', '#b3a96c', '#98a35c', '#b9ad72', '#9fa660', '#aaa768'][i], transparent: true, opacity: 0.55 }), 0, -0.004, z));
    const rope = new THREE.Mesh(new THREE.TorusGeometry(62, 0.14, 8, 160), lambert({ color: 0xffffff })); rope.rotation.x = Math.PI / 2; rope.position.y = 0.1; scene.add(rope);
    const block = (w, h, d, c, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert({ color: c })); b.position.set(x, y, z); scene.add(b); return b; };
    for (const s of [-1, 1]) { block(0.4, 6, 14, 0xf7f7f2, s * 67, 3.6, 0); block(0.6, 0.6, 14, 0x33403a, s * 67, 0.4, 0); }
    // Pavilion
    { block(26, 5, 7, 0xf1ecdc, 8, 2.5, -74); block(28, 0.3, 4, 0x8a2a22, 8, 4.0, -69.4); const r = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 7.4, 3.4, 4), lambert({ color: 0x8a2a22 })); r.rotation.y = Math.PI / 4; r.scale.set(2.7, 1, 0.85); r.position.set(8, 6.6, -74); scene.add(r); block(2.2, 2.4, 2.2, 0xf7f2e2, 8, 8.6, -74); for (let i = 0; i < 9; i++) block(0.22, 3.9, 0.22, 0xffffff, -4 + i * 3, 1.95, -67.8); for (let i = 0; i < 8; i++) block(1.7, 1.9, 0.1, 0x35505a, -2.5 + i * 3, 2, -70.45); }
    { const n = 210, m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), lambert({ color: 0xffffff }), n), o = new THREE.Object3D(), c = new THREE.Color();
      for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rnd() * 0.03, r = 84 + rnd() * 16, s = 4 + rnd() * 4.5; o.position.set(Math.cos(a) * r, s * 0.75, Math.sin(a) * r); o.scale.set(s, s * (1 + rnd() * 0.5), s); o.rotation.y = rnd() * 6; o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.setHSL(0.24 + rnd() * 0.06, 0.32, 0.22 + rnd() * 0.10)); } scene.add(m); }

    // The pitch: one texel per 1 cm cell
    const px = new Uint8Array(NX * NY * 4), map = new THREE.DataTexture(px, NX, NY, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = 16;
    const detail = tex(256, 256, (x, w, h) => { const d = x.createImageData(w, h); for (let i = 0; i < w * h; i++) { const v = 128 + (rnd() - 0.5) * 120 * (rnd() < 0.15 ? 1.9 : 0.7); d.data.set([v, v, v, 255], i * 4); } x.putImageData(d, 0, 0); }, false);
    const pm2 = new THREE.MeshStandardMaterial({ map, roughness: 0.96, metalness: 0, envMapIntensity: 0.5 });
    pm2.onBeforeCompile = s => { s.uniforms.detail = { value: detail }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D detail;').replace('#include <map_fragment>', '#include <map_fragment>\nfloat dd = texture2D(detail, vMapUv * vec2(26.0, 4.0)).r * 0.6 + texture2D(detail, vMapUv * vec2(71.3, 11.1)).r * 0.4; diffuseColor.rgb *= 0.72 + 0.56 * dd;'); };
    const pitch = flat(LEN, WID, pm2, 0, 0, 0);
    { const uv = pitch.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); }

    const white = new Uint8Array(NX * NY);
    { const bar = (x0, x1, y0, y1) => { for (let j = Math.max(0, Math.round(y0 * 100)); j < Math.min(NY, Math.round(y1 * 100)); j++) for (let i = Math.max(0, Math.round(x0 * 100)); i < Math.min(NX, Math.round(x1 * 100)); i++) white[j * NX + i] = 1; };
      for (const f of [x => x, x => LEN - x]) { const b = (a, c, y0, y1) => bar(Math.min(f(a), f(c)), Math.max(f(a), f(c)), y0, y1); b(0, 0.025, 0.2, WID - 0.2); b(1.195, 1.22, 0, WID); b(0, 1.22, WID / 2 - 1.345, WID / 2 - 1.32); b(0, 1.22, WID / 2 + 1.32, WID / 2 + 1.345); } }

    let mode = 'eye';
    function paint(sim, all) {
      const d = all ? { x0: 0, x1: NX - 1, y0: 0, y1: NY - 1 } : sim.dirty; if (!d) return; sim.dirty = null;
      const { h, albedo, damp, fill } = sim.pitch, { score, scanned, rolled } = sim, thr = sim.o.threshold;
      for (let j = d.y0; j <= d.y1; j++) for (let i = d.x0; i <= d.x1; i++) {
        const k = j * NX + i, z = h[k], a = albedo[k];
        const gx = (h[i < NX - 1 ? k + 1 : k] - h[i ? k - 1 : k]), gy = (h[j < NY - 1 ? k + NX : k] - h[j ? k - NX : k]);
        let s = 1 - (gx + gy) * 0.055; s = s < 0.45 ? 0.45 : s > 1.4 ? 1.4 : s;
        if (z < -1) s *= Math.max(0.34, 1 + (z + 1) * 0.055);
        let r, g, b;
        if (mode === 'height') {
          const t = Math.max(-1, Math.min(1, z / 8));
          if (t < 0) { r = 238 + t * 225; g = 232 + t * 150; b = 214 + t * 60; } else { r = 238 - t * 40; g = 232 - t * 130; b = 214 - t * 180; }
        } else if (mode === 'camera') {
          const q = scanned[k] ? Math.min(1, score[k]) : -1;
          if (q < 0) { r = 92; g = 88; b = 78; } else if (q >= thr) { r = 214; g = 28; b = 38; } else { const v = 236 - q * 190; r = v; g = v; b = v * 0.96; }
        } else {
          const l = a * s; r = 205 * l; g = 176 * l; b = 126 * l;
          if (fill[k]) { r *= 0.86; g *= 0.80; b *= 0.74; }
          if (damp[k] > 0.02) { const w = 1 - 0.28 * damp[k]; r *= w; g *= w; b *= w; }
          if (rolled[k]) { const w = 1 + 0.035 * Math.min(2, rolled[k]); r *= w; g *= w; b *= w; }
          if (white[k]) { r = r * 0.25 + 185; g = g * 0.25 + 187; b = b * 0.25 + 185; }
        }
        const o = k * 4; px[o] = r > 255 ? 255 : r; px[o + 1] = g > 255 ? 255 : g; px[o + 2] = b > 255 ? 255 : b; px[o + 3] = 255;
      }
      map.needsUpdate = true;
    }

    // Frames around the marks the robot has found
    const COL = { waiting: 0xffffff, working: 0xffd23a, done: 0x2f9a4a, skipped: 0x8d8d88, left: 0x8d8d88 };
    const marksG = new THREE.Group(); scene.add(marksG); let sig = '';
    function drawMarks(sim) {
      const st = m => { const s = sim.stops.filter(q => q.mark === m); return !s.length ? 'left' : s.some(q => q.state === 'working') ? 'working' : s.every(q => q.state === 'skipped') ? 'skipped' : s.every(q => q.state !== 'waiting') ? 'done' : 'waiting'; };
      const states = sim.marks.map(st), now = sim.o.seed + ':' + sim.marks.length + states.join();
      if (now === sig) return; sig = now;
      for (const c of marksG.children) { c.geometry.dispose(); c.material.dispose(); } marksG.clear();
      const by = {}; sim.marks.forEach((m, i) => (by[states[i]] = by[states[i]] || []).push(m));
      for (const s in by) {
        const v = [], t = 0.012, q = (x0, z0, x1, z1) => v.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0);
        for (const m of by[s]) { const x0 = m.x0 / 100 - 10.12, x1 = m.x1 / 100 - 9.99, z0 = m.y0 / 100 - 1.585, z1 = m.y1 / 100 - 1.455; q(x0, z0, x1, z0 + t); q(x0, z1 - t, x1, z1); q(x0, z0, x0 + t, z1); q(x1 - t, z0, x1, z1); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
        const me = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COL[s], fog: false })); me.position.y = 0.004; me.frustumCulled = false; marksG.add(me);
      }
    }

    // Camera: drag to orbit around a target that follows the robot
    const view = { az: 0.75, el: 0.42, dist: 3.4, tx: -9, ty: 0.15, tz: 0, follow: true };
    const cur = Object.assign({}, view);
    function place(dt, snap) {
      const k = snap ? 1 : 1 - Math.exp(-dt * 4.5);
      for (const n of ['az', 'el', 'dist', 'tx', 'ty', 'tz']) cur[n] += (view[n] - cur[n]) * k;
      cam.position.set(cur.tx + cur.dist * Math.cos(cur.el) * Math.cos(cur.az), Math.max(0.06, cur.ty + cur.dist * Math.sin(cur.el)), cur.tz + cur.dist * Math.cos(cur.el) * Math.sin(cur.az));
      cam.lookAt(cur.tx, cur.ty, cur.tz);
    }
    const ray = new THREE.Raycaster(), P = new THREE.Vector2();
    function pick(e) { const r = canvas.getBoundingClientRect(); P.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(P, cam); const h = ray.intersectObject(pitch)[0]; return h ? { x: h.point.x + LEN / 2, y: h.point.z + WID / 2 } : null; }
    function resize(w, h, dpr) { renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h < 1 ? 46 : 36; cam.updateProjectionMatrix(); }
    function render(focus) { sun.target.position.set(focus.x, 0, focus.z); sun.position.copy(sun.target.position).add(off); renderer.render(scene, cam); }
    return { scene, cam, renderer, view, cur, paint, drawMarks, place, pick, resize, render, setMode(m) { mode = m; } };
  };
})(typeof self !== 'undefined' ? self : this);
