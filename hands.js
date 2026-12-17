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
  const R = prep(robot, 3.9, Math.PI / 2, 1.05 - Math.PI, -0.08);     // robot arm from the right

  // Robot: keep the index finger straight and curl the others towards the palm, like a pointing hand.
  const B = {}; robot.scene.traverse(o => { if (o.isBone) B[o.name.split('_')[0]] = o; });
  const curl = (n, a) => { if (B[n]) B[n].quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a)); };
  [['Bone006', 0.55], ['Bone007', 0.95], ['Bone008', 0.7],     // middle
   ['Bone009', 0.75], ['Bone010', 1.05], ['Bone011', 0.75],    // ring
   ['Bone012', 0.9], ['Bone013', 1.1], ['Bone014', 0.8],       // little finger
   ['Bone016', 0.08], ['Bone017', 0.06],                       // index, barely relaxed
   ['Bone015', 0.35], ['Bone004', 0.35]].forEach(([n, a]) => curl(n, a));

  // final tilt of each arm (Creation of Adam diagonal)
  const HZ = 0.24, RZ = 0.16;
  // find the fingertip that leads: the point of each hand closest to the other, measured on the posed mesh
  function tip(outer, z, dir) {
    outer.position.set(0, 0, 0); outer.rotation.set(0, 0, z); outer.updateMatrixWorld(true);
    let best = null, bx = -Infinity; const v = new THREE.Vector3();
    outer.traverse(o => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 40000));
      for (let i = 0; i < pos.count; i += step) {
        o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
        const x = v.x * dir; if (x > bx) { bx = x; best = v.clone(); }
      }
    });
    return best;                                               // in the group's own (unmoved) space
  }
  const hTip = tip(H, HZ, 1), rTip = tip(R, RZ, -1);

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
    cam.position.set(sx * 0.4, -sy * 0.25, dist);
    cam.lookAt(0, 0, 0);

    // the hands travel in from the edges along a slight diagonal until only the fingertips touch
    const inP = ss(0.0, 0.72, p);
    const touch = ss(0.62, 0.74, p);                          // the moment they meet
    const idle = RM ? 0 : Math.sin(t * 1.1) * 0.012 * (1 - touch);
    const reach = (1 - inP) * halfW * 1.35;
    const gap = 0.006 + (1 - ss(0.5, 0.72, p)) * 0.05 + idle;   // ends with the tips just meeting
    H.rotation.set(0, 0, HZ + (1 - inP) * 0.18);
    R.rotation.set(0, 0, RZ - (1 - inP) * 0.18);
    H.position.set(-hTip.x - gap / 2 - reach, -hTip.y - reach * 0.32, 0);
    R.position.set(-rTip.x + gap / 2 + reach, -rTip.y + reach * 0.32, 0);
    spark.position.set(0, 0, 0.3);
    spark.intensity = touch * (7 + (RM ? 0 : Math.sin(t * 3) * 1.5));
    sec.style.setProperty('--tch', touch.toFixed(3));

    renderer.render(scene, cam);
    raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(es => { visible = es.some(e => e.isIntersecting); if (visible && !raf) raf = requestAnimationFrame(frame); }, { rootMargin: '10% 0px' }).observe(pin);
  sec.classList.add('gl');
}
