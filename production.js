// Production section: a 3D cinema camera (GLB) that comes apart and goes back together on scroll,
// then zooms into its rear screen, followed by a curved carousel of production reels.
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
  let THREE, GLTFLoader, RoomEnvironment;
  try {
    THREE = await import('./vendor/three.module.min.js');
    ({ GLTFLoader } = await import('./vendor/GLTFLoader.js'));
    ({ RoomEnvironment } = await import('./vendor/RoomEnvironment.js'));
  } catch (e) { sec.classList.add('nogl'); return; }

  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.02, 100);

  // soft white key, warm orange rims, cool fill
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-4, 6, 5); scene.add(key);
  const rim = new THREE.PointLight(0xff6a1a, 70, 30, 2); rim.position.set(4, 2.5, -4); scene.add(rim);
  const rim2 = new THREE.PointLight(0xff9a4d, 30, 30, 2); rim2.position.set(-4, -1, -3); scene.add(rim2);
  const fill = new THREE.DirectionalLight(0x9db4ff, 0.6); fill.position.set(5, -2, 4); scene.add(fill);

  let gltf;
  try { gltf = await new GLTFLoader().loadAsync('models/camera.glb'); }
  catch (e) { sec.classList.add('nogl'); return; }

  const rig = new THREE.Group(); scene.add(rig);
  const model = new THREE.Group(); rig.add(model);
  const src = gltf.scene; model.add(src);
  src.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(src), ctr = bbox.getCenter(new THREE.Vector3());

  // Work out how each part travels when the camera comes apart, from where it sits on the body.
  // Offsets are in model units (the camera is about 0.42 long); they are converted into each
  // part's own parent space so they work whatever transform the file gives its nodes.
  const parts = [];
  const tmpM = new THREE.Matrix3();
  src.traverse(o => {
    if (!o.isMesh) return;
    const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const name = (o.parent && o.parent.name) || o.name;
    const d = new THREE.Vector3(); let rot = 0;
    if (/lens/i.test(name) && Math.abs(c.x) < 0.02 && c.z > 0.09) {
      d.set(0, 0, 0.035 + (c.z - 0.095) * 1.35);                       // lens rings fan out forward
    } else if (/case_2/.test(name)) { d.set(0, 0.035, -0.13); rot = -0.25; } // screen hood
    else if (/case_1/.test(name)) d.set(0, 0, -0.065);                     // back shell
    else if (Math.abs(c.x) > 0.095) d.set(Math.sign(c.x) * (s.x < 0.012 && s.y < 0.06 ? 0.085 : 0.06), 0, 0); // side panels, ports pop further
    else if (c.y > 0.08) d.set(0, 0.055, 0);                              // top plate
    else if (c.y < -0.07) d.set(0, -0.055, 0);                            // bottom plates
    else if (c.z > 0.04) d.set(0, 0, 0.05);                               // front plate
    else if (c.z < -0.035) d.set(0, 0, s.z < 0.025 ? -0.1 : -0.035);      // screen layers
    const inv = new THREE.Matrix4().copy(o.parent.matrixWorld).invert();
    const local = d.clone().applyMatrix3(tmpM.setFromMatrix4(inv));
    parts.push({ o, home: o.position.clone(), d: local, rot });
  });

  // top face of the camera body (lens left out), so falling snow can settle on it
  const bodyBox = new THREE.Box3();
  src.traverse(o => { if (!o.isMesh) return; const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()); if (!(c.z > 0.09 && Math.abs(c.x) < 0.02)) bodyBox.union(b); });
  const topPts = [[bodyBox.min.x, bodyBox.min.z], [bodyBox.max.x, bodyBox.min.z], [bodyBox.min.x, bodyBox.max.z], [bodyBox.max.x, bodyBox.max.z]].map(([x, z]) => new THREE.Vector3(x, bodyBox.max.y, z));
  const tv = new THREE.Vector3();

  // our own picture on the camera's rear screen (the file's screen sits at z ≈ -0.052, facing back)
  const STEX = document.createElement('canvas'); STEX.width = 1024; STEX.height = 704;
  const sctx = STEX.getContext('2d'); const stex = new THREE.CanvasTexture(STEX); stex.colorSpace = THREE.SRGBColorSpace; stex.anisotropy = 4;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.152, 0.1045), new THREE.MeshBasicMaterial({ map: stex, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  screen.rotation.y = Math.PI; screen.position.set(0, 0, -0.0545);
  model.add(screen);
  const screenHome = screen.position.clone();
  const screenOff = new THREE.Vector3(0, 0, -0.1);

  function drawScreen(t) {
    const W = 1024, H = 704, c = sctx;
    const g = c.createRadialGradient(W / 2, H * 0.55, 40, W / 2, H / 2, W * 0.7);
    g.addColorStop(0, '#2a1608'); g.addColorStop(0.55, '#120c08'); g.addColorStop(1, '#0b0b0c');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 4;
    const m = 58, L = 70;
    [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]].forEach(([x, y, sx, sy]) => { c.beginPath(); c.moveTo(x, y + sy * L); c.lineTo(x, y); c.lineTo(x + sx * L, y); c.stroke(); });
    c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(W / 3, m); c.lineTo(W / 3, H - m); c.moveTo(2 * W / 3, m); c.lineTo(2 * W / 3, H - m); c.moveTo(m, H / 3); c.lineTo(W - m, H / 3); c.moveTo(m, 2 * H / 3); c.lineTo(W - m, 2 * H / 3); c.stroke();
    c.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif'; c.textBaseline = 'middle';
    if (Math.floor(t * 1.6) % 2 === 0) { c.fillStyle = '#ff2a1a'; c.beginPath(); c.arc(m + 22, m + 42, 12, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText('REC', m + 46, m + 43);
    c.textAlign = 'right'; c.fillText('4K  ·  25 FPS', W - m, m + 43);
    const fr = Math.floor(t * 25), tc = [Math.floor(fr / 90000) % 24, Math.floor(fr / 1500) % 60, Math.floor(fr / 25) % 60, fr % 25].map(n => String(n).padStart(2, '0')).join(':');
    c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText(tc, m, H - m - 38);
    c.textAlign = 'right'; c.fillStyle = '#ff9a4d'; c.fillText('PRODUCTION REEL', W - m, H - m - 38);
    c.textAlign = 'center'; c.fillStyle = '#ff6a1a'; c.font = '800 70px "Plus Jakarta Sans", system-ui, sans-serif'; c.fillText('ALI AHMAD', W / 2, H / 2 - 12);
    c.fillStyle = 'rgba(255,255,255,.7)'; c.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif'; c.fillText('SHOT  ·  EDITED  ·  GRADED', W / 2, H / 2 + 50);
    stex.needsUpdate = true;
  }
  drawScreen(0);

  // centre the camera on the rig and size it like a hero object
  const S = 9;
  model.position.set(-ctr.x, -ctr.y, -ctr.z);
  rig.scale.setScalar(S);

  // ---------- layout ----------
  let W = 1, H = 1, narrow = false;
  function size() {
    W = cv.clientWidth; H = cv.clientHeight; narrow = W < 760;
    renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
  }
  new ResizeObserver(size).observe(cv); size();

  const look = new THREE.Vector3(), sp = new THREE.Vector3(), sn = new THREE.Vector3(), startPos = new THREE.Vector3(), endPos = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  let visible = false, raf = 0, t0 = performance.now(), lastTex = 0, cur = P;

  function frame(now) {
    raf = 0; if (!visible) return;
    const t = (now - t0) / 1000;
    cur += (P - cur) * (RM ? 1 : 0.12);           // eased follow of the scroll
    const p = cur;

    // pose: turn, come apart, go back together, face the screen to the viewer
    const ex = ss(0.16, 0.38, p) * (1 - ss(0.5, 0.68, p));
    const turn = lerp(-0.62, -1.25, ss(0.05, 0.42, p));
    const toBack = ss(0.52, 0.8, p);
    const idle = RM ? 0 : Math.sin(t * 0.5) * 0.08 * (1 - toBack);
    rig.rotation.y = lerp(turn, -Math.PI, toBack) + idle;
    rig.rotation.x = lerp(0.14 + ex * 0.1, 0.0, toBack) + (RM ? 0 : Math.sin(t * 0.7) * 0.02 * (1 - toBack));
    parts.forEach((q, i) => {
      const e = ex * (1 + Math.sin(i * 1.7) * 0.08);
      q.o.position.copy(q.home).addScaledVector(q.d, e);
      q.o.rotation.x = q.rot * e;
    });
    screen.position.copy(screenHome).addScaledVector(screenOff, ex);

    // camera: orbit view, then fly into the rear screen
    const dist = (narrow ? 17.5 : 10.2) + ex * (narrow ? 15 : 7);
    const zoom = ss(0.74, 0.97, p);
    rig.updateMatrixWorld(true);
    screen.getWorldPosition(sp);
    screen.getWorldQuaternion(qa); sn.set(0, 0, 1).applyQuaternion(qa);
    const fov = cam.fov * Math.PI / 180;
    const sh = 0.1045 * S;
    const endD = (sh / 2) / Math.tan(fov / 2) * (narrow ? Math.max(0.7, 0.7 / Math.min(1, cam.aspect * 1.5)) : 0.72);
    startPos.set(0, 0.5 + (narrow ? -0.2 : 0), dist);
    endPos.copy(sp).addScaledVector(sn, endD);
    cam.position.lerpVectors(startPos, endPos, zoom);
    look.set(0, narrow ? 0.25 : 0.05, 0).lerp(sp, zoom);
    cam.lookAt(look);

    // frame the camera to the right of the copy on desktop, lower on phones
    const shift = 1 - zoom;
    if (narrow) cam.setViewOffset(W, H, W * (0.02 - 0.1 * ex) * shift, -H * 0.15 * shift, W, H);
    else cam.setViewOffset(W, H, -W * (0.12 + 0.05 * ex) * shift, 0, W, H);

    if (now - lastTex > 90) { drawScreen(t); lastTex = now; }
    renderer.render(scene, cam);

    // tell the snow where the top of the camera is on screen (only while it is whole and in view)
    const cr = cv.getBoundingClientRect();
    const ys = [], xs = [];
    for (const q of topPts) { tv.copy(q).applyMatrix4(model.matrixWorld).project(cam); xs.push(cr.left + (tv.x + 1) / 2 * cr.width); ys.push(cr.top + (1 - tv.y) / 2 * cr.height); }
    // the near top edge of the body: the two top corners lowest on screen, left to right
    const near = ys.map((y, i) => [y, i]).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, i]) => i).sort((a, b) => xs[a] - xs[b]);
    const [ia, ib] = near, lx = xs[ia], rx = xs[ib], ly = ys[ia], ry = ys[ib];
    const inset = (rx - lx) * 0.1;
    window.__camSurf = { x: lx + inset, w: rx - lx - inset * 2, y: ly + (ry - ly) * 0.1 + 2, dy: (ry - ly) * 0.8, show: ex < 0.03 && zoom < 0.02 && p < 0.5 };
    raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(es => {
    visible = es.some(e => e.isIntersecting);
    if (!visible) window.__camSurf = null;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  }, { rootMargin: '10% 0px' }).observe(pin);
  sec.classList.add('gl');
}

/* ---------- reels carousel ---------- */
// [file, brand, landscape?]
const REELS = [
  ['p01', 'HBA Services'], ['p02', 'BloxDot', 1], ['p03', 'BloxDot', 1], ['p04', 'BloxDot'], ['p05', 'BloxDot'],
  ['p06', 'BloxDot'], ['p07', 'BloxDot'], ['p08', 'BloxDot'], ['p09', 'BloxDot'], ['p10', 'BloxDot'],
  ['p11', 'BloxDot'], ['p12', 'BloxDot'], ['p13', 'BloxDot', 1], ['p14', 'BloxDot'], ['p15', 'BloxDot'],
  ['p16', 'HBA Services'], ['p17', 'HBA Services'], ['p18', 'HBA Services'], ['p19', 'HBA Services'],
];
const cf = document.getElementById('cf'), rbox = document.getElementById('pd-reels'), bg = document.getElementById('cf-bg');
const cfN = document.getElementById('cf-n'), cfT = document.getElementById('cf-t'), snd = document.getElementById('cf-s');
const N = REELS.length;
const pad = n => String(n).padStart(2, '0');
cf.innerHTML = REELS.map(([f, b, land], i) => `<div class="cf-card${land ? ' land' : ''}" data-i="${i}" role="group" aria-roledescription="slide" aria-label="${b}, reel ${i + 1} of ${N}">
  <img class="cf-po" src="reels/${f}.jpg" alt="" loading="lazy" decoding="async">
  <div class="cf-cap"><span>${pad(i + 1)}</span><b>${b}</b></div>
  <span class="cf-play" aria-hidden="true"></span>
</div>`).join('');
const cards = [...cf.children];
let act = 0, muted = true, vid = null, onScreen = false;

function place() {
  const w = cf.clientWidth, cw = cards[0].offsetWidth, gap = Math.min(cw * 0.8, w * 0.3);
  cards.forEach((c, i) => {
    let d = i - act; if (d > N / 2) d -= N; if (d < -N / 2) d += N;
    const a = Math.abs(d), s = Math.sign(d);
    const x = s * (a === 0 ? 0 : gap * (0.92 + (a - 1) * 0.7));
    const rot = -s * Math.min(a, 1) * 30 - s * Math.max(0, a - 1) * 6;
    c.style.transform = `translateX(${x.toFixed(1)}px) translateZ(${(-a * 150).toFixed(0)}px) rotateY(${rot}deg) scale(${a ? 0.9 : 1})`;
    c.style.opacity = a > 3 ? 0 : 1;
    c.style.zIndex = 100 - a;
    c.classList.toggle('on', a === 0);
    c.classList.toggle('far', a > 3);
    c.setAttribute('aria-hidden', a > 3 ? 'true' : 'false');
  });
  cfN.textContent = `${pad(act + 1)} / ${N}`;
  cfT.textContent = REELS[act][1];
  bg.style.backgroundImage = `url(reels/${REELS[act][0]}.jpg)`;
}
// videos only start when the visitor clicks the centre card; moving to another card stops it
function stopVideo() {
  if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); vid.remove(); vid = null; }
  cards.forEach(c => c.classList.remove('live', 'paused', 'loading'));
}
function playActive() {
  const c = cards[act], f = REELS[act][0];
  if (vid) { if (vid.paused) { const pr = vid.play(); if (pr) pr.catch(() => {}); } else vid.pause(); c.classList.toggle('paused', vid.paused); return; }
  const v = document.createElement('video');
  v.className = 'cf-v'; v.src = `reels/${f}.mp4`; v.poster = `reels/${f}.jpg`;
  v.muted = muted; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
  v.addEventListener('playing', () => { c.classList.remove('loading'); c.classList.add('live'); });
  c.classList.add('loading'); c.appendChild(v); vid = v;
  const pr = v.play(); if (pr) pr.catch(() => { v.muted = true; const p2 = v.play(); if (p2) p2.catch(() => {}); });
}
function go(i) { stopVideo(); act = ((i % N) + N) % N; place(); if (onScreen) playActive(); }
function setSound(on) {
  muted = !on; snd.setAttribute('aria-pressed', on ? 'true' : 'false'); snd.querySelector('span').textContent = on ? 'Sound on' : 'Sound off';
  if (vid) { vid.muted = muted; if (on) { const pr = vid.play(); if (pr) pr.catch(() => {}); } }
}
document.getElementById('cf-p').addEventListener('click', () => go(act - 1));
document.getElementById('cf-x').addEventListener('click', () => go(act + 1));
snd.addEventListener('click', () => setSound(muted));
let sx = null, dragged = false;
cf.addEventListener('pointerdown', e => { sx = e.clientX; dragged = false; });
addEventListener('pointerup', e => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 40) { dragged = true; go(act + (dx < 0 ? 1 : -1)); } });
cf.addEventListener('click', e => {
  if (dragged) { dragged = false; return; }
  const c = e.target.closest('.cf-card'); if (!c) return;
  if (!c.classList.contains('on')) return go(+c.dataset.i);
  playActive();
});
rbox.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') { e.preventDefault(); go(act - 1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); go(act + 1); }
});
// autoplay (muted, as browsers require) while the carousel is on screen; pause when it scrolls away
new IntersectionObserver(es => {
  onScreen = es.some(e => e.isIntersecting);
  if (onScreen) { if (!vid) playActive(); else if (vid.paused && !cards[act].classList.contains('paused')) { const pr = vid.play(); if (pr) pr.catch(() => {}); } }
  else if (vid) vid.pause();
}, { threshold: 0.35 }).observe(cf);
new ResizeObserver(place).observe(cf);
place();
