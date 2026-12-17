// "Human meets AI" intro above the work ring: a human hand and a robot hand reach toward each other
// as the visitor scrolls, and a warm light grows where their fingertips almost touch.
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sec = document.getElementById('touch');
const pin = document.getElementById('ht-pin');
const cv = document.getElementById('ht-cv');
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

let P = 0;
const progress = () => { const r = pin.getBoundingClientRect(); return clamp(-r.top / Math.max(1, r.height - innerHeight)); };
function css(p) {
  sec.style.setProperty('--hp', p.toFixed(4));
  sec.style.setProperty('--orb', ss(0.25, 0.6, p).toFixed(3));
}
let sq = 0;
addEventListener('scroll', () => { if (!sq) { sq = 1; requestAnimationFrame(() => { sq = 0; P = progress(); css(P); }); } }, { passive: true });
P = progress(); css(P);
// pointer adds a small parallax tilt
let mx = 0, my = 0;
addEventListener('pointermove', e => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });

function hasGL() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } }
let started = false;
const near = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !started) { started = true; near.disconnect(); boot(); } }, { rootMargin: '100% 0px' });
if (hasGL()) near.observe(pin); else sec.classList.add('nogl');

async function boot() {
  let THREE, GLTFLoader, RoomEnvironment, MeshoptDecoder;
  try {
    THREE = await import('./vendor/three.module.min.js');
    ({ GLTFLoader } = await import('./vendor/GLTFLoader.js'));
    ({ RoomEnvironment } = await import('./vendor/RoomEnvironment.js'));
    ({ MeshoptDecoder } = await import('./vendor/meshopt_decoder.module.js'));
  } catch (e) { sec.classList.add('nogl'); return; }

  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 200);

  const key = new THREE.DirectionalLight(0xfff4ea, 2.2); key.position.set(-2, 5, 4); scene.add(key);
  const fill = new THREE.DirectionalLight(0x9db4ff, 0.35); fill.position.set(3, -2, 3); scene.add(fill);
  const spark = new THREE.PointLight(0xff7a2a, 0, 6, 2); scene.add(spark);   // light between the fingertips
  const rimL = new THREE.PointLight(0xff6a1a, 30, 20, 2); rimL.position.set(-3, 2.5, -2); scene.add(rimL);
  const rimR = new THREE.PointLight(0xff9a4d, 30, 20, 2); rimR.position.set(3, 2.5, -2); scene.add(rimR);

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let human, robot;
  try { [human, robot] = await Promise.all([loader.loadAsync('models/hand-human.glb'), loader.loadAsync('models/hand-robot.glb')]); }
  catch (e) { sec.classList.add('nogl'); return; }

  // Both files stand upright with the fingers pointing up. Lay each one on its side so the
  // fingers point at the other hand, then measure where the fingertip ends up.
  function prep(gltf, len, spin, roll, pitch) {
    const outer = new THREE.Group(), inner = new THREE.Group(), m = gltf.scene;
    inner.add(m); outer.add(inner);
    let box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3()), s = len / size.y;
    m.scale.setScalar(s);
    box = new THREE.Box3().setFromObject(m);
    const c = box.getCenter(new THREE.Vector3());
    m.position.set(-c.x, -box.max.y, -c.z);      // fingertips at the local origin, arm running down -y
    inner.rotation.set(pitch, roll, spin, 'ZYX');
    scene.add(outer);
    m.traverse(o => { if (o.isMesh) { o.frustumCulled = false; if (o.material) o.material.envMapIntensity = 0.8; } });
    return outer;
  }
  const H = prep(human, 2.6, -Math.PI / 2, -1.15, 0.12);   // human left hand from the left, back of the hand up
  const R = prep(robot, 3.9, Math.PI / 2, 1.05, -0.08);     // robot arm from the right

  let W = 1, Hh = 1, narrow = false;
  function size() { W = cv.clientWidth; Hh = cv.clientHeight; narrow = W / Hh < 0.9; renderer.setSize(W, Hh, false); cam.aspect = W / Hh; cam.updateProjectionMatrix(); }
  new ResizeObserver(size).observe(cv); size();

  let visible = false, raf = 0, cur = P, t0 = performance.now(), sx = 0, sy = 0;
  function frame(now) {
    raf = 0; if (!visible) return;
    const t = (now - t0) / 1000;
    cur += (P - cur) * (RM ? 1 : 0.1);
    const p = cur;
    sx += (mx - sx) * 0.05; sy += (my - sy) * 0.05;

    // frame: keep roughly 5.6 units of width in view, more on narrow screens
    const halfW = narrow ? 1.55 : 2.9;
    const dist = halfW / (Math.tan(cam.fov * Math.PI / 360) * cam.aspect);
    cam.position.set(sx * 0.4, 0.15 - sy * 0.25, dist);
    cam.lookAt(0, 0, 0);

    // the hands slide in from the edges and close the gap, then breathe
    const inP = ss(0.0, 0.55, p), close = ss(0.45, 0.8, p);
    const gap = lerp(0.55, 0.12, close) + (RM ? 0 : Math.sin(t * 1.3) * 0.025 * close);
    const away = (1 - inP) * (halfW * 1.25);
    H.position.set(-gap / 2 - away, 0.02 + (RM ? 0 : Math.sin(t * 0.9) * 0.02), 0);
    R.position.set(gap / 2 + away, 0.04 + (RM ? 0 : Math.sin(t * 0.9 + 1.2) * 0.02), 0);
    H.rotation.z = 0.24 + (1 - inP) * 0.12; R.rotation.z = 0.16 - (1 - inP) * 0.12;
    spark.position.set((H.position.x + R.position.x) / 2, 0.02, 0.25);
    spark.intensity = close * (6 + (RM ? 0 : Math.sin(t * 3) * 1.5));

    renderer.render(scene, cam);
    raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(es => { visible = es.some(e => e.isIntersecting); if (visible && !raf) raf = requestAnimationFrame(frame); }, { rootMargin: '10% 0px' }).observe(pin);
  sec.classList.add('gl');
}
