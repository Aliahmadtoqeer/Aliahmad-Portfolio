// Falling snow that settles on the page: it piles up on headings, video frames, the reel card,
// the header and the 3D camera. Sweep the cursor (or a finger) through a pile and the snow you
// gather rolls into a snowball. Flakes drift gently away from the cursor. Off for reduced motion.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas');
  cv.id = 'snow'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, flakes = [];
  const R = 95;                                   // reach of the cursor on falling flakes
  const STEP = 3;                                 // pile resolution in px
  const mouse = { x: -9999, y: -9999, vx: 0, vy: 0, t: 0 };

  /* ---------- falling flakes ---------- */
  function make(randomY, x, y) {
    const z = Math.random();
    return {
      x: x ?? Math.random() * W, y: y ?? (randomY ? Math.random() * H : -10 - Math.random() * 40),
      r: 0.6 + z * 1.9, a: 0.25 + z * 0.6,
      fall: 0.22 + z * 0.6, sway: Math.random() * Math.PI * 2, swaySpeed: 0.004 + Math.random() * 0.009,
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
    if (mouse.t && now - mouse.t < 120) { mouse.vx = (x - mouse.x) / dt * 16; mouse.vy = (y - mouse.y) / dt * 16; }
    mouse.x = x; mouse.y = y; mouse.t = now;
  }
  addEventListener('pointermove', e => move(e.clientX, e.clientY), { passive: true });
  addEventListener('touchmove', e => { const t = e.touches[0]; if (t) move(t.clientX, t.clientY); }, { passive: true });
  addEventListener('touchend', () => { mouse.x = mouse.y = -9999; }, { passive: true });
  document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
  addEventListener('blur', () => { mouse.x = mouse.y = -9999; });

  /* ---------- surfaces snow can settle on ---------- */
  // Each surface reports the top edge it shows on screen right now: {x, y, w} in viewport px.
  const surfaces = [];
  function textTop(el) {                          // top of the first line of text, not the whole box
    const rg = document.createRange(); rg.selectNodeContents(el);
    const fs = parseFloat(getComputedStyle(el).fontSize) || 40;
    const rs = [...rg.getClientRects()].filter(q => q.width > 1);
    if (!rs.length) return null;
    const top = Math.min(...rs.map(q => q.top)), line = rs.filter(q => q.top < top + fs * 0.4);
    const l = Math.min(...line.map(q => q.left)), rt = Math.max(...line.map(q => q.right));
    return { x: l + fs * 0.04, y: top + fs * 0.16, w: rt - l - fs * 0.08 };
  }
  function boxTop(el, inset = 0) {
    const r = el.getBoundingClientRect();
    if (!r.width || getComputedStyle(el).visibility === 'hidden') return null;
    return { x: r.left + inset, y: r.top, w: r.width - inset * 2 };
  }
  function add(el, kind, cap) {
    if (surfaces.some(s => s.el === el)) return;
    surfaces.push({ el, kind, cap, cols: null, n: 0, ball: null, near: false, gather: 0 });
  }
  function scan() {
    document.querySelectorAll('h1.disp, h2.disp, .ws-txt h3, .cf-head h3').forEach(el => add(el, 'text', 9));
    document.querySelectorAll('.lap-scr, .phn, .fp').forEach(el => add(el, 'box', 12));
    document.querySelectorAll('.cf-card').forEach(el => add(el, 'card', 12));
    const hd = document.querySelector('header'); if (hd) add(hd, 'header', 7);
    io && surfaces.forEach(s => s.el && !s.watched && (io.observe(s.el), s.watched = true));
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
    const s = surfaces.find(q => q.el === e.target); if (s) s.near = e.isIntersecting;
  }), { rootMargin: '200px 0px' }) : null;
  const cam = { el: null, kind: 'cam', cap: 8, cols: null, n: 0, ball: null, near: true, gather: 0 };
  surfaces.push(cam);

  function rectOf(s) {
    if (s.kind === 'cam') { const c = window.__camSurf; return c && c.show ? c : null; }
    if (!s.near) return null;
    if (s.kind === 'text') return textTop(s.el);
    if (s.kind === 'card') return s.el.classList.contains('on') ? boxTop(s.el, 10) : null;
    if (s.kind === 'header') return s.el.classList.contains('float') ? boxTop(s.el, 20) : null;
    return boxTop(s.el, s.el.classList.contains('phn') ? 12 : 4);
  }
  function fit(s, w) {                             // (re)build the height map when the width changes
    const n = Math.max(2, Math.round(w / STEP));
    if (s.n === n) return;
    const old = s.cols, on = s.n; s.cols = new Float32Array(n); s.n = n;
    if (old) for (let i = 0; i < n; i++) s.cols[i] = old[Math.min(on - 1, Math.round(i * on / n))];
    else {                                           // start with a light, uneven dusting
      const ph = Math.random() * 10, base = s.kind === 'cam' ? 0.5 : 0.42;
      for (let i = 0; i < n; i++) s.cols[i] = capAt(s, i) * Math.max(0, base + 0.22 * Math.sin(i * 0.11 + ph) + 0.12 * Math.sin(i * 0.37 + ph * 2));
    }
  }
  const baseY = (r, s, i) => r.y + (r.dy || 0) * (i / Math.max(1, s.n - 1));   // surfaces can slope (the camera)
  const capAt = (s, i) => s.cap * Math.min(1, Math.min(i + 1, s.n - i) / 6);   // rounded ends
  function shakeOff(s, r) {                        // the pile falls as flakes (camera coming apart)
    if (!s.cols || !r) { if (s.cols) s.cols.fill(0); s.ball = null; return; }
    for (let i = 0; i < s.n; i += 2) if (s.cols[i] > 1) {
      const f = make(false, r.x + i * STEP, baseY(r, s, i) - s.cols[i]); f.vy = 0.5 + Math.random(); f.vx = (Math.random() - 0.5) * 1.5; flakes.push(f);
    }
    s.cols.fill(0); s.ball = null;
  }

  /* ---------- loop ---------- */
  let raf = 0, last = performance.now(), frameNo = 0;
  scan(); setTimeout(scan, 1500); setTimeout(scan, 5000);
  function frame(now) {
    const k = Math.min(3, (now - last) / 16.7); last = now; frameNo++;
    if (frameNo % 120 === 0) scan();
    ctx.clearRect(0, 0, W, H);
    mouse.vx *= 0.9; mouse.vy *= 0.9;

    // where every surface is this frame
    const live = [];
    for (const s of surfaces) {
      const r = rectOf(s);
      if (s.kind === 'cam' && !r && s.cols && s.cols.some(v => v > 0.5)) shakeOff(s, s.last);
      if (!r || r.w < 30 || r.y < -40 || r.y > H + 40) continue;
      fit(s, r.w); s.last = r; live.push([s, r]);
    }

    // falling flakes
    ctx.fillStyle = '#fff';
    const want = Math.round(Math.min(220, Math.max(60, (W * H) / 8500)));
    for (let fi = flakes.length - 1; fi >= 0; fi--) {
      const f = flakes[fi];
      f.sway += f.swaySpeed * k;
      const dx = f.x - mouse.x, dy = f.y - mouse.y, d2 = dx * dx + dy * dy;
      if (d2 < R * R) {                            // a soft, slow nudge away from the cursor
        const d = Math.sqrt(d2) || 1, push = (1 - d / R) * (0.5 + f.z * 0.5);
        f.vx += (dx / d) * push * 0.22 + mouse.vx * 0.012 * push;
        f.vy += (dy / d) * push * 0.22 + mouse.vy * 0.012 * push;
      }
      f.vx *= 0.96; f.vy *= 0.96;
      const py = f.y;
      f.x += (Math.sin(f.sway) * 0.3 + f.vx) * k;
      f.y += (f.fall + f.vy) * k;
      let landed = false;
      if (f.z > 0.25) for (const [s, r] of live) {   // near flakes settle; far ones fall behind
        if (f.x < r.x || f.x > r.x + r.w) continue;
        const i = Math.min(s.n - 1, Math.max(0, Math.floor((f.x - r.x) / STEP)));
        const top = baseY(r, s, i) - s.cols[i];
        if (py <= top && f.y >= top) {
          const amt = 1.1 + f.r * 0.9;
          for (let j = -4; j <= 4; j++) { const c = i + j; if (c >= 0 && c < s.n) s.cols[c] = Math.min(capAt(s, c), s.cols[c] + amt * Math.exp(-j * j / 6)); }
          landed = true; break;
        }
      }
      if (landed || f.y > H + 6) {
        if (flakes.length > want) flakes.splice(fi, 1); else Object.assign(f, make(false));
        continue;
      }
      if (f.x < -10) f.x = W + 10; else if (f.x > W + 10) f.x = -10;
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // piles: settle, react to the cursor, draw
    const moving = Math.abs(mouse.vx) > 0.4 || Math.abs(mouse.vy) > 0.4;
    for (const [s, r] of live) {
      const c = s.cols, n = s.n;
      for (let i = 0; i < n - 1; i++) {            // snow slumps until it rests at a natural angle
        const d = c[i] - c[i + 1];
        if (d > 1.2) { const m = (d - 1.2) * 0.25; c[i] -= m; c[i + 1] += m; }
        else if (d < -1.2) { const m = (-d - 1.2) * 0.25; c[i] += m; c[i + 1] -= m; }
      }
      // sweeping the cursor through the pile scoops snow up into a ball
      const mi = Math.floor((mouse.x - r.x) / STEP);
      const my0 = baseY(r, s, Math.min(n - 1, Math.max(0, mi)));
      if (moving && mi >= -3 && mi <= n + 3 && mouse.y > my0 - s.cap - 10 && mouse.y < my0 + 8) {
        let took = 0;
        for (let j = -4; j <= 4; j++) { const q = mi + j; if (q >= 0 && q < n && c[q] > 0) { const t = Math.min(c[q], 0.6); c[q] -= t; took += t; } }
        s.gather += took;
        if (!s.ball && s.gather > 14) s.ball = { x: Math.min(n - 1, Math.max(0, mi)) * STEP, vol: s.gather, vx: 0 };
        else if (s.ball) s.ball.vol += took;
      }
      if (!moving) s.gather *= 0.98;
      const b = s.ball;
      if (b) {
        b.r = Math.min(17, 1.6 * Math.sqrt(b.vol));
        const bx = r.x + b.x, gi = Math.min(n - 1, Math.max(0, Math.round(b.x / STEP)));
        const by = baseY(r, s, gi) - c[gi] - b.r;
        const ddx = mouse.x - bx, ddy = mouse.y - by;
        if (moving && ddx * ddx + ddy * ddy < (b.r + 16) ** 2) b.vx += mouse.vx * 0.05;   // nudge the ball
        b.vx *= 0.94;
        b.x = Math.min(r.w - b.r, Math.max(b.r, b.x + b.vx * k));
        if (Math.abs(b.vx) > 0.2) {                  // rolling picks up snow in its path
          for (let j = -2; j <= 2; j++) { const q = gi + j; if (q >= 0 && q < n && c[q] > 0.3) { const t = Math.min(c[q], 0.25); c[q] -= t; b.vol += t * 0.6; } }
        }
      }
      // draw the pile as a soft white cap with a faint shadow underneath
      let any = false; for (let i = 0; i < n; i++) if (c[i] > 0.4) { any = true; break; }
      if (any) {
        ctx.beginPath(); ctx.moveTo(r.x, baseY(r, s, 0) + 1);
        for (let i = 0; i < n; i++) {
          const x = r.x + i * STEP + STEP / 2, y = baseY(r, s, i) - c[i];
          if (i === 0) ctx.lineTo(x, y); else { const px = r.x + (i - 1) * STEP + STEP / 2, pyy = baseY(r, s, i - 1) - c[i - 1]; ctx.quadraticCurveTo(px, pyy, (px + x) / 2, (pyy + y) / 2); }
        }
        ctx.lineTo(r.x + r.w, baseY(r, s, n - 1) + 1); ctx.closePath();
        ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1.5;
        ctx.fillStyle = '#f3f3f1'; ctx.fill();
        ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      }
      if (b && b.r > 2) {
        const bx = r.x + b.x, gi = Math.min(n - 1, Math.max(0, Math.round(b.x / STEP))), by = baseY(r, s, gi) - c[gi] - b.r + 1;
        const g = ctx.createRadialGradient(bx - b.r * 0.35, by - b.r * 0.4, b.r * 0.1, bx, by, b.r);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#ececea'); g.addColorStop(1, '#cfcfcc');
        ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2;
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      }
    }
    raf = requestAnimationFrame(frame);
  }
  function start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  start();
})();
