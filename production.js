// Production section: a 3D cinema camera that comes apart and goes back together on scroll,
// then zooms into its monitor, followed by a curved carousel of Instagram reels.
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sec = document.getElementById('production');
const pin = document.getElementById('pd-pin');
const cv = document.getElementById('pd-cv');
const chs = [...document.querySelectorAll('.pd-ch')];
const specs = [...document.querySelectorAll('.pd-spec')];
const nEl = document.getElementById('pd-n');
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- scroll progress + chapter copy (works with or without WebGL) ---------- */
let P = 0;
function progress() {
  const r = pin.getBoundingClientRect();
  return clamp(-r.top / Math.max(1, r.height - innerHeight));
}
function copy(p) {
  const ch = p < 0.2 ? 0 : p < 0.5 ? 1 : p < 0.74 ? 2 : -1;
  chs.forEach((c, i) => c.classList.toggle('on', i === ch));
  specs.forEach((c, i) => c.classList.toggle('on', i === ch));
  if (ch > -1 && nEl) nEl.textContent = `0${ch + 1}`;
  sec.style.setProperty('--pp', p.toFixed(4));
  sec.style.setProperty('--z', ss(0.9, 0.99, p).toFixed(3));
  sec.classList.toggle('zooming', p > 0.74);
}
let sq = 0;
addEventListener('scroll', () => { if (!sq) { sq = 1; requestAnimationFrame(() => { sq = 0; P = progress(); copy(P); }); } }, { passive: true });
P = progress(); copy(P);

/* ---------- 3D camera ---------- */
function hasGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
let started = false;
const near = new IntersectionObserver(es => {
  if (es.some(e => e.isIntersecting) && !started) { started = true; near.disconnect(); boot(); }
}, { rootMargin: '120% 0px' });
if (hasGL()) near.observe(pin); else sec.classList.add('nogl');

async function boot() {
  let THREE, RoundedBoxGeometry, RoomEnvironment;
  try {
    THREE = await import('./vendor/three.module.min.js');
    ({ RoundedBoxGeometry } = await import('./vendor/RoundedBoxGeometry.js'));
    ({ RoomEnvironment } = await import('./vendor/RoomEnvironment.js'));
  } catch (e) { sec.classList.add('nogl'); return; }

  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 100);

  // lights: soft white key, warm orange rim, cool fill
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-4, 6, 5); scene.add(key);
  const rim = new THREE.PointLight(0xff6a1a, 60, 30, 2); rim.position.set(4, 2.5, -4); scene.add(rim);
  const rim2 = new THREE.PointLight(0xff9a4d, 25, 30, 2); rim2.position.set(-4, -1, -3); scene.add(rim2);
  const fill = new THREE.DirectionalLight(0x9db4ff, 0.5); fill.position.set(5, -2, 4); scene.add(fill);

  // materials
  const M = {
    body: new THREE.MeshPhysicalMaterial({ color: 0x1b1b1f, metalness: 0.55, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0d0d0f, metalness: 0.2, roughness: 0.85 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xa7a7ad, metalness: 1, roughness: 0.28 }),
    alu: new THREE.MeshStandardMaterial({ color: 0x55555c, metalness: 1, roughness: 0.4 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xff6a1a, metalness: 0.3, roughness: 0.35, emissive: 0xff5a0a, emissiveIntensity: 0.35 }),
    red: new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff2010, emissiveIntensity: 1.2 }),
    white: new THREE.MeshStandardMaterial({ color: 0xdedee2, roughness: 0.6 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x05070d, metalness: 0.1, roughness: 0.04, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [200, 600] }),
    sensor: new THREE.MeshPhysicalMaterial({ color: 0x1a1030, metalness: 0.9, roughness: 0.15, iridescence: 1, iridescenceThicknessRange: [300, 900], emissive: 0x2a1200, emissiveIntensity: 0.6 }),
  };

  const rig = new THREE.Group(); scene.add(rig);
  const parts = [];
  // a part: group with its assembled position and the direction it travels when the camera comes apart
  function part(g, off, rot) { rig.add(g); parts.push({ g, home: g.position.clone(), off: new THREE.Vector3(...off), rot: rot || [0, 0, 0] }); return g; }
  const rbox = (w, h, d, r, m) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, r), m);
  const cyl = (r1, r2, h, m, seg = 64, open = false) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg, 1, open), m);
  // ribbed ring, like a focus or zoom ring
  function knurl(r, h, ribs, m) {
    const g = new THREE.CylinderGeometry(r, r, h, ribs * 4, 1, false);
    const pos = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i); const len = Math.hypot(v.x, v.z); if (len < 1e-4) continue;
      const a = Math.atan2(v.z, v.x), k = 1 + 0.035 * Math.max(0, Math.cos(a * ribs));
      pos.setXYZ(i, v.x / len * r * k, v.y, v.z / len * r * k);
    }
    g.computeVertexNormals(); return new THREE.Mesh(g, m);
  }
  const alongZ = o => { o.rotation.x = Math.PI / 2; return o; };

  // body
  const body = new THREE.Group();
  body.add(rbox(1.5, 1.25, 2.0, 0.09, M.body));
  for (let i = 0; i < 7; i++) { const v = rbox(0.05, 0.05, 1.1, 0.02, M.dark); v.position.set(-0.45 + i * 0.15, 0.63, -0.2); body.add(v); }
  const tally = rbox(0.18, 0.06, 0.04, 0.02, M.red); tally.position.set(0.5, 0.45, 1.0); body.add(tally);
  const sensor = rbox(0.52, 0.38, 0.03, 0.01, M.sensor); sensor.position.set(0, 0, 0.98); body.add(sensor);
  part(body, [0, 0, 0]);

  // left side plate with buttons and an orange stripe
  const side = new THREE.Group(); side.position.set(-0.79, 0, 0);
  side.add(rbox(0.07, 1.02, 1.7, 0.03, M.alu));
  const stripe = rbox(0.02, 0.06, 1.4, 0.01, M.orange); stripe.position.set(-0.045, -0.38, 0); side.add(stripe);
  for (let i = 0; i < 4; i++) { const b = alongZ(cyl(0.055, 0.055, 0.05, M.dark, 24)); b.rotation.z = Math.PI / 2; b.rotation.x = 0; b.position.set(-0.06, 0.25, -0.45 + i * 0.22); side.add(b); }
  const scrn = rbox(0.02, 0.22, 0.38, 0.01, M.glass); scrn.position.set(-0.045, -0.05, 0.4); side.add(scrn);
  part(side, [-0.75, 0, 0], [0, 0, 0.15]);

  // right hand grip with a red record button
  const grip = new THREE.Group(); grip.position.set(0.98, -0.05, 0.45);
  grip.add(rbox(0.38, 0.95, 0.55, 0.16, M.dark));
  const rec = alongZ(cyl(0.07, 0.07, 0.05, M.red, 24)); rec.rotation.x = 0; rec.position.set(0, 0.5, 0.05); grip.add(rec);
  part(grip, [0.8, 0, 0.1], [0, 0, -0.15]);

  // base plate
  const base = new THREE.Group(); base.position.set(0, -0.72, 0.05);
  base.add(rbox(1.3, 0.12, 2.2, 0.04, M.alu));
  part(base, [0, -0.65, 0]);

  // lens mount
  const mount = new THREE.Group(); mount.position.set(0, 0, 1.08);
  mount.add(alongZ(cyl(0.5, 0.5, 0.12, M.metal)));
  const mr = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.018, 12, 64), M.orange); mr.position.z = 0.07; mount.add(mr);
  part(mount, [0, 0, 0.45]);

  // lens, built from rings that spread out along the optical axis
  const lensBits = [
    () => alongZ(cyl(0.42, 0.42, 0.34, M.alu)),
    () => alongZ(knurl(0.47, 0.3, 36, M.dark)),
    () => { const g = new THREE.Group(); g.add(alongZ(cyl(0.44, 0.44, 0.24, M.body))); const t = new THREE.Mesh(new THREE.TorusGeometry(0.445, 0.008, 8, 64), M.white); g.add(t); return g; },
    () => alongZ(knurl(0.5, 0.3, 40, M.dark)),
    () => { const g = new THREE.Group(); g.add(alongZ(cyl(0.54, 0.5, 0.24, M.body))); const t = new THREE.Mesh(new THREE.TorusGeometry(0.535, 0.02, 10, 64), M.orange); t.position.z = 0.08; g.add(t); return g; },
  ];
  let z = 1.31;
  const lens = [];
  [0.34, 0.3, 0.24, 0.3, 0.24].forEach((len, i) => {
    const g = new THREE.Group(); g.add(lensBits[i]()); z += len / 2; g.position.set(0, 0, z); z += len / 2 + 0.005;
    lens.push(part(g, [0, 0, 0.55 + i * 0.26]));
  });
  const front = new THREE.Group(); front.position.set(0, 0, z + 0.005);
  const gl = new THREE.Mesh(new THREE.SphereGeometry(0.62, 48, 16, 0, Math.PI * 2, 0, 0.72), M.glass); gl.rotation.x = Math.PI / 2; gl.position.z = -0.47; gl.scale.z = 0.6; front.add(gl);
  part(front, [0, 0, 1.95]);

  // matte box (open hood in front of the lens)
  const matte = new THREE.Group(); matte.position.set(0, 0, z + 0.32);
  const fw = 1.45, fh = 1.02, fd = 0.5, ft = 0.04;
  [[0, fh / 2, fw, ft], [0, -fh / 2, fw, ft]].forEach(([x, y, w, t]) => { const b = rbox(w, t, fd, 0.015, M.dark); b.position.set(x, y, 0); matte.add(b); });
  [[fw / 2, 0], [-fw / 2, 0]].forEach(([x]) => { const b = rbox(ft, fh, fd, 0.015, M.dark); b.position.set(x, 0, 0); matte.add(b); });
  const back = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.75, 4, 1, Math.PI / 4), M.dark); back.scale.set(1.35, 0.95, 1); back.position.z = -fd / 2; matte.add(back);
  const flagTop = rbox(fw, ft, 0.35, 0.015, M.alu); flagTop.position.set(0, fh / 2, fd / 2 + 0.16); flagTop.rotation.x = -0.35; matte.add(flagTop);
  part(matte, [0, 0.1, 2.5], [-0.12, 0, 0]);

  // top handle
  const handle = new THREE.Group(); handle.position.set(0, 0.98, 0.35);
  handle.add(rbox(0.2, 0.14, 1.35, 0.06, M.dark));
  [-0.5, 0.5].forEach(zz => { const p = rbox(0.14, 0.32, 0.14, 0.03, M.alu); p.position.set(0, -0.2, zz); handle.add(p); });
  part(handle, [0, 0.8, 0.2], [0.18, 0, 0]);

  // battery at the back with an orange charge strip
  const batt = new THREE.Group(); batt.position.set(0, -0.08, -1.2);
  batt.add(rbox(1.02, 0.78, 0.36, 0.06, M.dark));
  const led = rbox(0.6, 0.05, 0.02, 0.01, M.orange); led.position.set(0, -0.22, -0.18); batt.add(led);
  part(batt, [0, -0.2, -1.1]);

  // monitor on the back, facing the operator (and later, the viewer)
  const STEX = document.createElement('canvas'); STEX.width = 1024; STEX.height = 640;
  const sctx = STEX.getContext('2d'); const stex = new THREE.CanvasTexture(STEX); stex.colorSpace = THREE.SRGBColorSpace; stex.anisotropy = 4;
  const monitor = new THREE.Group(); monitor.position.set(0, 1.12, -0.86);
  const arm = rbox(0.14, 0.3, 0.14, 0.03, M.alu); arm.position.set(0, -0.32, 0.22); monitor.add(arm);
  monitor.add(rbox(1.18, 0.76, 0.1, 0.04, M.dark));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.6625), new THREE.MeshBasicMaterial({ map: stex, toneMapped: false }));
  screen.position.z = -0.052; screen.rotation.y = Math.PI; monitor.add(screen);
  part(monitor, [0, 0.7, -0.6], [-0.2, 0, 0]);

  function drawScreen(t) {
    const W = 1024, H = 640, c = sctx;
    const g = c.createRadialGradient(W / 2, H * 0.55, 40, W / 2, H / 2, W * 0.7);
    g.addColorStop(0, '#2a1608'); g.addColorStop(0.55, '#120c08'); g.addColorStop(1, '#0b0b0c');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 4;
    const m = 56, L = 70;
    [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]].forEach(([x, y, sx, sy]) => { c.beginPath(); c.moveTo(x, y + sy * L); c.lineTo(x, y); c.lineTo(x + sx * L, y); c.stroke(); });
    c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(W / 3, m); c.lineTo(W / 3, H - m); c.moveTo(2 * W / 3, m); c.lineTo(2 * W / 3, H - m); c.moveTo(m, H / 3); c.lineTo(W - m, H / 3); c.moveTo(m, 2 * H / 3); c.lineTo(W - m, 2 * H / 3); c.stroke();
    c.font = '700 30px "Plus Jakarta Sans", system-ui, sans-serif'; c.textBaseline = 'middle';
    if (Math.floor(t * 1.6) % 2 === 0) { c.fillStyle = '#ff2a1a'; c.beginPath(); c.arc(m + 20, m + 40, 11, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#fff'; c.fillText('REC', m + 42, m + 41);
    c.textAlign = 'right'; c.fillText('4K  ·  25 FPS', W - m, m + 41);
    const fr = Math.floor(t * 25), tc = [Math.floor(fr / 90000) % 24, Math.floor(fr / 1500) % 60, Math.floor(fr / 25) % 60, fr % 25].map(n => String(n).padStart(2, '0')).join(':');
    c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText(tc, m, H - m - 36);
    c.textAlign = 'right'; c.fillStyle = '#ff9a4d'; c.fillText('PRODUCTION REEL', W - m, H - m - 36);
    c.textAlign = 'center'; c.fillStyle = '#ff6a1a'; c.font = '800 64px "Plus Jakarta Sans", system-ui, sans-serif'; c.fillText('ALI AHMAD', W / 2, H / 2 - 10);
    c.fillStyle = 'rgba(255,255,255,.7)'; c.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif'; c.fillText('SHOT  ·  EDITED  ·  GRADED', W / 2, H / 2 + 46);
    stex.needsUpdate = true;
  }
  drawScreen(0);

  // centre the rig on the body + lens
  rig.position.set(0, 0, -0.6); rig.scale.setScalar(0.86);

  // ---------- layout ----------
  let W = 1, H = 1, narrow = false;
  function size() {
    W = cv.clientWidth; H = cv.clientHeight; narrow = W < 760;
    renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
  }
  new ResizeObserver(size).observe(cv); size();

  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), sp = new THREE.Vector3(), sn = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  let visible = false, raf = 0, t0 = performance.now(), lastTex = 0, cur = P;

  function frame(now) {
    raf = 0; if (!visible) return;
    const t = (now - t0) / 1000;
    cur += (P - cur) * (RM ? 1 : 0.12);           // eased follow of the scroll
    const p = cur;

    // pose
    const ex = ss(0.16, 0.38, p) * (1 - ss(0.5, 0.68, p));   // apart, then back together
    const turn = lerp(-0.62, -1.25, ss(0.05, 0.42, p));
    const toBack = ss(0.52, 0.8, p);
    const idle = RM ? 0 : Math.sin(t * 0.5) * 0.08 * (1 - toBack);
    rig.rotation.y = lerp(turn, -Math.PI, toBack) + idle;
    rig.rotation.x = lerp(0.12 + ex * 0.1, 0.0, toBack) + (RM ? 0 : Math.sin(t * 0.7) * 0.02 * (1 - toBack));
    parts.forEach((q, i) => {
      const e = ex * (1 + Math.sin(i * 1.7) * 0.06);
      q.g.position.copy(q.home).addScaledVector(q.off, e);
      q.g.rotation.set(q.rot[0] * e, q.rot[1] * e, q.rot[2] * e);
    });

    // camera: orbit view, then fly into the monitor
    const dist = (narrow ? 14 : 9.4) + ex * (narrow ? 6.5 : 4.2);
    const zoom = ss(0.74, 0.97, p);
    rig.updateMatrixWorld(true);
    screen.getWorldPosition(sp);
    screen.getWorldQuaternion(qa); sn.set(0, 0, 1).applyQuaternion(qa);   // screen faces the viewer once turned round
    const fov = cam.fov * Math.PI / 180;
    const fill = (0.6625 * 0.86 / 2) / Math.tan(fov / 2) * 0.7;                 // distance at which the screen overfills the frame
    const endD = Math.max(fill, 0.4 / cam.aspect + 0.2);
    const startPos = tmp.set(0, 0.55 + (narrow ? -0.2 : 0), dist);
    const endPos = sp.clone().addScaledVector(sn, endD * (narrow ? 1 / Math.min(1, cam.aspect * 1.6) : 1));
    cam.position.lerpVectors(startPos, endPos, zoom);
    look.set(0, narrow ? 0.25 : 0.05, -0.4).lerp(sp, zoom);
    cam.lookAt(look);

    // frame the camera to the right of the copy on desktop, lower on phones
    const shift = 1 - zoom;
    if (narrow) cam.setViewOffset(W, H, -W * (0.2 + 0.14 * ex) * shift, -H * 0.14 * shift, W, H);
    else cam.setViewOffset(W, H, -W * (0.17 + 0.11 * ex) * shift, 0, W, H);

    if (now - lastTex > 90) { drawScreen(t); lastTex = now; }
    renderer.render(scene, cam);
    raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(es => {
    visible = es.some(e => e.isIntersecting);
    if (visible && !raf) raf = requestAnimationFrame(frame);
  }, { rootMargin: '10% 0px' }).observe(pin);
  sec.classList.add('gl');
}

/* ---------- reels carousel ---------- */
const REELS = ['DV84ZV4iFxA', 'DZKWppcjqQf', 'DWwCi-2CEVG', 'DWjND-AE-un', 'DWY4IleDdNV', 'DVyLTJtCCJK', 'DUdSV7iiIAw', 'DUVj04EiE_A', 'DUGIaw1iF00', 'DT2rtP6iFbQ', 'DTIV0itCOeZ', 'DS-FkrtCN2_', 'DSkQzVAiEPN', 'DReySFLiNwS', 'DdL7CHbu_oV', 'DeUcZCwOxsa', 'DeHmTVTu8Vj', 'DdWUvcIu-sP', 'DdoS3Pgu8X6', 'DdwW5RsukKr', 'DdEEmh8OyuL', 'DcV5aemuUnW'];
const cf = document.getElementById('cf');
const cfN = document.getElementById('cf-n'), cfA = document.getElementById('cf-a');
const N = REELS.length;
const pad = n => String(n).padStart(2, '0');
const IG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.4" cy="6.6" r="1.2" fill="currentColor"/></svg>';
cf.innerHTML = REELS.map((id, i) => `<div class="cf-card" data-i="${i}" role="group" aria-roledescription="slide" aria-label="Reel ${i + 1} of ${N}">
  <div class="cf-ph" style="--h:${(i * 37) % 360}"><span class="cf-k">${IG} Production</span><b>${pad(i + 1)}</b><span class="cf-t">Reel ${pad(i + 1)}</span><span class="cf-play" aria-hidden="true"></span></div>
</div>`).join('');
const cards = [...cf.children];
let act = 0, onScreen = false, loadT = 0;
const url = id => `https://www.instagram.com/reel/${id}/`;

function place() {
  const w = cf.clientWidth, cw = cards[0].offsetWidth, gap = Math.min(cw * 0.78, w * 0.3);
  cards.forEach((c, i) => {
    let d = i - act; if (d > N / 2) d -= N; if (d < -N / 2) d += N;
    const a = Math.abs(d), s = Math.sign(d);
    const x = s * (a === 0 ? 0 : gap * (0.9 + (a - 1) * 0.72));
    const rot = -s * Math.min(a, 1) * 32 - s * Math.max(0, a - 1) * 6;
    c.style.transform = `translateX(${x.toFixed(1)}px) translateZ(${(-a * 140).toFixed(0)}px) rotateY(${rot}deg) scale(${a ? 0.9 : 1})`;
    c.style.opacity = a > 3 ? 0 : 1;
    c.style.zIndex = 100 - a;
    c.classList.toggle('on', a === 0);
    c.classList.toggle('far', a > 3);
    c.setAttribute('aria-hidden', a > 3 ? 'true' : 'false');
  });
  cfN.textContent = `${pad(act + 1)} / ${N}`;
  cfA.href = url(REELS[act]);
}
// only the centre card holds a live Instagram player; the rest stay light
function loadActive() {
  clearTimeout(loadT);
  cards.forEach((c, i) => { if (i !== act) { const f = c.querySelector('iframe'); if (f) f.remove(); c.classList.remove('live'); } });
  if (!onScreen) return;
  loadT = setTimeout(() => {
    const c = cards[act]; if (c.querySelector('iframe')) return;
    const f = document.createElement('iframe');
    f.src = `https://www.instagram.com/reel/${REELS[act]}/embed/`;
    f.title = `Reel ${act + 1} on Instagram`;
    f.loading = 'lazy'; f.setAttribute('scrolling', 'no'); f.setAttribute('allowtransparency', 'true');
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.onload = () => c.classList.add('live');
    c.appendChild(f);
  }, 380);
}
function go(i) { act = ((i % N) + N) % N; place(); loadActive(); }
document.getElementById('cf-p').addEventListener('click', () => go(act - 1));
document.getElementById('cf-x').addEventListener('click', () => go(act + 1));
cf.addEventListener('click', e => { const c = e.target.closest('.cf-card'); if (c && !c.classList.contains('on')) go(+c.dataset.i); });
document.getElementById('pd-reels').addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') { e.preventDefault(); go(act - 1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); go(act + 1); }
});
let sx = null;
cf.addEventListener('pointerdown', e => { if (!e.target.closest('.cf-card.on')) sx = e.clientX; });
addEventListener('pointerup', e => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 40) go(act + (dx < 0 ? 1 : -1)); });
new IntersectionObserver(es => { onScreen = es.some(e => e.isIntersecting); loadActive(); }, { rootMargin: '200px 0px' }).observe(cf);
new ResizeObserver(place).observe(cf);
place();
