// Falling snow over the whole page. Flakes drift away from the cursor (or a finger) and swirl
// in the wind it leaves behind. Off for visitors who ask for reduced motion.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas');
  cv.id = 'snow'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, flakes = [];
  const R = 130;                       // how far the cursor pushes snow
  const mouse = { x: -9999, y: -9999, vx: 0, vy: 0, t: 0 };

  function make(randomY) {
    const z = Math.random();           // depth: far flakes are small, faint and slow
    return {
      x: Math.random() * W, y: randomY ? Math.random() * H : -10 - Math.random() * 40,
      r: 0.6 + z * 1.9, a: 0.25 + z * 0.6,
      fall: 0.25 + z * 0.75, sway: Math.random() * Math.PI * 2, swaySpeed: 0.004 + Math.random() * 0.01,
      vx: 0, vy: 0, z
    };
  }
  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = Math.round(Math.min(220, Math.max(60, (W * H) / 8500)));
    while (flakes.length < want) flakes.push(make(true));
    flakes.length = want;
  }
  size();
  addEventListener('resize', size, { passive: true });

  function move(x, y) {
    const now = performance.now(), dt = Math.max(16, now - mouse.t);
    if (mouse.t) { mouse.vx = (x - mouse.x) / dt * 16; mouse.vy = (y - mouse.y) / dt * 16; }
    mouse.x = x; mouse.y = y; mouse.t = now;
  }
  addEventListener('pointermove', e => move(e.clientX, e.clientY), { passive: true });
  addEventListener('touchmove', e => { const t = e.touches[0]; if (t) move(t.clientX, t.clientY); }, { passive: true });
  document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
  addEventListener('blur', () => { mouse.x = mouse.y = -9999; });

  let raf = 0, last = performance.now();
  function frame(now) {
    const k = Math.min(3, (now - last) / 16.7); last = now;
    ctx.clearRect(0, 0, W, H);
    mouse.vx *= 0.92; mouse.vy *= 0.92;
    ctx.fillStyle = '#fff';
    for (const f of flakes) {
      f.sway += f.swaySpeed * k;
      // push away from the cursor, and get carried a little by its movement
      const dx = f.x - mouse.x, dy = f.y - mouse.y, d2 = dx * dx + dy * dy;
      if (d2 < R * R) {
        const d = Math.sqrt(d2) || 1, push = (1 - d / R) * (0.9 + f.z);
        f.vx += (dx / d) * push * 1.4 + mouse.vx * 0.06 * push;
        f.vy += (dy / d) * push * 1.4 + mouse.vy * 0.06 * push;
      }
      f.vx *= 0.94; f.vy *= 0.94;
      f.x += (Math.sin(f.sway) * 0.35 + f.vx) * k;
      f.y += (f.fall + f.vy) * k;
      if (f.y > H + 6) { Object.assign(f, make(false)); }
      if (f.x < -10) f.x = W + 10; else if (f.x > W + 10) f.x = -10;
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  function start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  start();
})();
