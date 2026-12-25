// Main salju: tumpukan salju di tepi atas panel lirik yang bisa dikeruk jadi bola
// dan ditumpuk jadi boneka salju.
// Mencabut fitur ini: hapus <script src="snow-play.js"> dan baris "snowPlay" di tick() pada index.html.
(() => {
'use strict';

// ---------- pengaturan ----------
const AREA_H = 220;        // tinggi area main di atas panel (px)
const SHADOW = 4;          // ruang untuk bayangan di bawah garis lantai (px)
const COL_W = 3;           // lebar satu kolom heightmap (px)
const MAX_H = 52;          // tinggi maksimum tumpukan dari salju turun (px)
const GRAVITY = 1500;      // gravitasi bola dan serpihan (px/detik²)
const BALL_MIN = 10;       // jari-jari bola terkecil (px)
const BALL_MAX = 32;       // jari-jari bola terbesar (px)
const SCOOP_FULL = 1500;   // luas salju (px²) yang menghasilkan bola terbesar
const SCOOP_MIN = 90;      // keruk di bawah luas ini tidak jadi bola
const SNOW_RATE = 9;       // butiran salju turun per detik
const FLAKE_ADD = .6;      // tambahan tinggi tumpukan per butiran (px)
const MAX_SLOPE = 1.7;     // beda tinggi antar kolom sebelum longsor (px)
const BRUSH = 15;          // jari-jari kerukan (px)
const HIT_MIN = 22;        // jari-jari area sentuh minimal (44px)
const SNAP_DIST = 34;      // jarak lepas ke puncak bola lain supaya menempel (px)
const ROLL_DRAG = 4;       // hambatan salju pada bola menggelinding (per detik)
const STICK_SLOPE = .45;   // lereng lebih landai dari ini tidak membuat bola diam menggelinding
const SMALL_BALL = 19;     // bola lemparan di bawah ukuran ini pecah saat kena boneka
const THROW_SPEED = 160;   // kecepatan minimal dianggap lemparan (px/detik)
const MAX_PARTS = 80;      // batas partikel (butiran + serpihan + syal)
const DPR_MAX = 2;

const COLORS = { snowTop:'#ffffff', snowBot:'#dbe6f6', shadow:'rgba(120,150,210,.30)', ballHi:'#ffffff', ballLo:'#cbd8ee',
  ballEdge:'rgba(140,165,210,.55)', eye:'#1b2130', carrot:'#ff8a1f', twig:'#6b4a2b', scarf:'#ff8a1f', scarf2:'#ffb35c' };

const panel = document.getElementById('code');
if (!panel) return;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- canvas transparan di atas panel ----------
const cvs = document.createElement('canvas');
cvs.setAttribute('aria-hidden', 'true');
cvs.style.cssText = 'position:fixed;z-index:1;pointer-events:none;touch-action:none';
document.body.appendChild(cvs);
const g = cvs.getContext('2d');
// petunjuk "ketuk langit" dinaikkan supaya tidak tertutup salju
const hint = document.getElementById('hint');
if (hint) hint.style.bottom = `calc(var(--code) + ${MAX_H + 16}px)`;

let W = 0, H = AREA_H + SHADOW, FLOOR = AREA_H, dpr = 1, left = 0, top = 0;
let h = new Float32Array(0);
const balls = [], parts = [];
let time = 0, snowAcc = 0;

function layout() {
  const r = panel.getBoundingClientRect();
  left = r.left; top = r.top - AREA_H;
  const w = Math.max(1, Math.round(r.width));
  dpr = Math.min(DPR_MAX, devicePixelRatio || 1);
  cvs.style.left = left + 'px'; cvs.style.top = top + 'px';
  cvs.style.width = w + 'px'; cvs.style.height = H + 'px';
  cvs.width = Math.round(w*dpr); cvs.height = Math.round(H*dpr);
  const n = Math.ceil(w/COL_W) + 1;
  if (!h.length) { W = w; h = new Float32Array(n); initPile(); }
  else if (n !== h.length) {
    // ubah lebar: tumpukan lama diregangkan ke jumlah kolom baru
    const old = h; h = new Float32Array(n);
    for (let i = 0; i < n; i++) h[i] = old[Math.min(old.length - 1, Math.round(i*(old.length - 1)/(n - 1)))];
    const sx = w/W; for (const b of balls) b.x = Math.min(w - b.r, b.x*sx);
  }
  W = w;
}
function initPile() {
  for (let i = 0; i < h.length; i++) {
    const x = i*COL_W;
    h[i] = 5 + 2*Math.sin(x*.045) + 1.2*Math.sin(x*.13 + 1)
      + 30*Math.exp(-((x - W*.2)**2)/(2*38*38))   // gundukan besar kiri
      + 15*Math.exp(-((x - W*.82)**2)/(2*24*24)); // gundukan kecil kanan
  }
}

// ---------- heightmap ----------
const colOf = x => Math.max(0, Math.min(h.length - 1, Math.round(x/COL_W)));
const surf = x => FLOOR - h[colOf(x)];
function addMound(x, area, sigma) {
  const c0 = colOf(x - sigma*3), c1 = colOf(x + sigma*3);
  let sum = 0;
  for (let c = c0; c <= c1; c++) sum += Math.exp(-((c*COL_W - x)**2)/(2*sigma*sigma));
  if (!sum) return;
  for (let c = c0; c <= c1; c++) h[c] += area/COL_W*Math.exp(-((c*COL_W - x)**2)/(2*sigma*sigma))/sum;
}
function settle(passes) {
  for (let p = 0; p < passes; p++) {
    const fwd = p % 2 === 0;
    for (let k = 0; k < h.length - 1; k++) {
      const i = fwd ? k : h.length - 2 - k, d = h[i] - h[i+1];
      if (Math.abs(d) <= MAX_SLOPE) continue;
      const m = (Math.abs(d) - MAX_SLOPE)*.25;
      if (d > 0) { h[i] -= m; h[i+1] += m; } else { h[i] += m; h[i+1] -= m; }
    }
  }
}
// keruk lingkaran di titik (x,y); kembalikan luas salju yang terambil
function carve(x, y) {
  let got = 0;
  for (let c = colOf(x - BRUSH); c <= colOf(x + BRUSH); c++) {
    const d = c*COL_W - x; if (Math.abs(d) > BRUSH) continue;
    const bottom = y + Math.sqrt(BRUSH*BRUSH - d*d), keep = Math.max(0, FLOOR - bottom);
    if (h[c] > keep) { got += (h[c] - keep)*COL_W; h[c] = keep; }
  }
  return got;
}

// ---------- bola ----------
const radius = area => BALL_MIN + (BALL_MAX - BALL_MIN)*Math.sqrt(Math.min(1, area/SCOOP_FULL));
function newBall(x, y, area) {
  const b = { x, y, vx:0, vy:0, area, r:radius(area), held:false, below:null, above:null, rest:false, ground:false, squash:0, wob:0, faceAt:-9, scarfAt:-9 };
  balls.push(b); return b;
}
const baseOf = b => { while (b.below) b = b.below; return b; };
const topOf = b => { while (b.above) b = b.above; return b; };
const stackOf = b => { const s = []; for (let q = baseOf(b); q; q = q.above) s.push(q); return s; };
const removeBall = b => { const i = balls.indexOf(b); if (i >= 0) balls.splice(i, 1); };
function markFace(base) {
  const s = stackOf(base), t = s[s.length - 1];
  if (s.length >= 2 && t.faceAt < 0) t.faceAt = time;
  for (const q of s) if (q !== t) { q.faceAt = -9; q.scarfAt = -9; }
  if (s.length >= 3 && t.scarfAt < 0) t.scarfAt = time;
  if (s.length < 3) t.scarfAt = -9;
}
function detach(b) {
  if (b.below) { const under = b.below; under.above = null; b.below = null; markFace(baseOf(under)); }
  // bola di atasnya jatuh bebas
  let a = b.above; b.above = null;
  while (a) { const next = a.above; a.below = a.above = null; a.vx = (Math.random() - .5)*120; a.vy = -60; a.rest = false; a.faceAt = a.scarfAt = -9; a = next; }
  b.faceAt = b.scarfAt = -9;
}

// ---------- partikel ----------
function addPart(p) { if (parts.length < MAX_PARTS) parts.push(p); }
function burst(x, y, n, spread) {
  if (reduce.matches) return;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI*Math.random(), v = spread*(.4 + Math.random()*.8);
    addPart({ k:'bit', x:x + (Math.random() - .5)*12, y, vx:Math.cos(a)*v, vy:Math.sin(a)*v, r:1.2 + Math.random()*2.2, life:1 });
  }
}
function collapse(base, extra) {
  const s = stackOf(base); if (extra) s.push(extra);
  const x = base.x; let area = 0, cy = FLOOR;
  const top3 = s[Math.min(2, s.length - 1)];
  if (!reduce.matches) addPart({ k:'scarf', x:top3.x, y:top3.y + top3.r*.8, vx:(Math.random() - .5)*160, vy:-140, a:0, va:(Math.random() - .5)*8, w:top3.r*1.9, life:1.6 });
  for (const b of s) { area += b.area; cy = Math.min(cy, b.y); burst(b.x, b.y, 7, 260); removeBall(b); }
  addMound(x, area, 26 + Math.min(30, area/200));
}
function shatter(b, hit) {
  burst(b.x, b.y, 12, 220);
  addMound(b.x, b.area, 10 + b.r*.6);
  removeBall(b);
  const base = baseOf(hit); base.wob = 1;
}

// ---------- sentuhan ----------
let drag = null; // {id, mode:'scoop'|'ball', ball, lx, ly, vx, vy, lt, ox, oy}
const local = e => [e.clientX - left, e.clientY - top];
const isOpen = () => typeof opened === 'undefined' || opened;
function hitBall(x, y) {
  let best = null, bd = 1e9;
  for (const b of balls) {
    const d = Math.hypot(x - b.x, y - b.y);
    if (d < Math.max(b.r + 4, HIT_MIN) && d < bd) { best = b; bd = d; }
  }
  return best;
}
function hitSnow(x, y) {
  if (x < 0 || x > W) return false;
  const c = colOf(x);
  return h[c] >= 2 && y >= FLOOR - h[c] - 10 && y <= FLOOR + SHADOW;
}
function inArea(x, y) { return x >= 0 && x <= W && y >= 0 && y <= H; }

function onDown(e) {
  if (drag || !isOpen() || e.button > 0) return;
  if (e.target && e.target.closest && e.target.closest('button')) return;
  const [x, y] = local(e);
  if (!inArea(x, y)) return;
  const b = hitBall(x, y);
  if (b) {
    detach(b);
    b.held = true; b.rest = false; b.vx = b.vy = 0;
    drag = { id:e.pointerId, mode:'ball', ball:b, ox:b.x - x, oy:b.y - y };
  } else if (hitSnow(x, y)) {
    drag = { id:e.pointerId, mode:'scoop', ball:null, area:0 };
    const got = carve(x, y);
    if (got) drag.area += got;
  } else return;
  Object.assign(drag, { lx:x, ly:y, vx:0, vy:0, lt:e.timeStamp });
  e.preventDefault(); e.stopPropagation();
  setCursor('grabbing');
  // tetap coba putar lagu kalau sebelumnya ditolak browser
  if (typeof song !== 'undefined' && typeof playSong === 'function' && song.paused) playSong();
}
function onMove(e) {
  if (!drag) {
    if (e.pointerType === 'mouse') { const [x, y] = local(e); setCursor(inArea(x, y) && (hitBall(x, y) || hitSnow(x, y)) ? 'grab' : ''); }
    return;
  }
  if (e.pointerId !== drag.id) return;
  e.preventDefault(); e.stopPropagation();
  const [x, y] = local(e), dt = Math.max(.008, (e.timeStamp - drag.lt)/1000);
  drag.vx = drag.vx*.5 + (x - drag.lx)/dt*.5; drag.vy = drag.vy*.5 + (y - drag.ly)/dt*.5;
  if (drag.mode === 'scoop') {
    // keruk di sepanjang jalur jari, langkah 4px
    const steps = Math.max(1, Math.ceil(Math.hypot(x - drag.lx, y - drag.ly)/4));
    for (let i = 1; i <= steps; i++) drag.area += carve(drag.lx + (x - drag.lx)*i/steps, drag.ly + (y - drag.ly)*i/steps);
    if (drag.area >= SCOOP_MIN) {
      if (!drag.ball) { drag.ball = newBall(x, y, drag.area); drag.ball.held = true; }
      const b = drag.ball; b.area = drag.area; b.r = radius(b.area);
      b.x = Math.max(b.r, Math.min(W - b.r, x)); b.y = Math.min(y - b.r - 6, FLOOR - b.r);
    }
  } else {
    const b = drag.ball;
    b.x = Math.max(b.r, Math.min(W - b.r, x + drag.ox)); b.y = Math.min(FLOOR - b.r, y + drag.oy);
  }
  drag.lx = x; drag.ly = y; drag.lt = e.timeStamp;
}
function onUp(e) {
  if (!drag || e.pointerId !== drag.id) return;
  e.preventDefault(); e.stopPropagation();
  const d = drag; drag = null; setCursor('');
  if (d.mode === 'scoop' && !d.ball) { if (d.area) addMound(d.lx, d.area, 8); return; }
  const b = d.ball; b.held = false;
  if (e.type === 'pointercancel') { b.vx = b.vy = 0; return; }
  b.vx = Math.max(-1400, Math.min(1400, d.vx)); b.vy = Math.max(-1400, Math.min(1400, d.vy));
  // menempel ke puncak bola lain?
  let target = null, td = 1e9;
  for (const o of balls) {
    if (o === b || o.held || o.above || !(o.ground || o.below)) continue;
    const dx = Math.abs(b.x - o.x), gap = (o.y - o.r) - (b.y + b.r);
    if (dx < Math.max(SNAP_DIST, o.r*1.1) && gap > -b.r*1.2 && gap < 70 && dx + Math.abs(gap) < td) { target = o; td = dx + Math.abs(gap); }
  }
  if (!target) return;
  const base = baseOf(target);
  if (stackOf(base).length >= 3) { collapse(base, b); return; }
  target.above = b; b.below = target; b.vx = b.vy = 0; b.rest = true;
  b.squash = 1; target.squash = .5;
  markFace(base);
}
let cursorNow = '';
function setCursor(c) {
  if (c === cursorNow) return; cursorNow = c;
  document.documentElement.style.cursor = c;
  const tree = document.getElementById('c'); if (tree) tree.style.cursor = c;
}
addEventListener('pointerdown', onDown, { capture:true, passive:false });
addEventListener('pointermove', onMove, { capture:true, passive:false });
addEventListener('pointerup', onUp, { capture:true, passive:false });
addEventListener('pointercancel', onUp, { capture:true, passive:false });
// halaman tidak ikut scroll selama bola atau salju sedang di-drag
addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { capture:true, passive:false });
addEventListener('resize', layout);
addEventListener('orientationchange', () => setTimeout(layout, 200));
if (window.ResizeObserver) new ResizeObserver(layout).observe(panel);

// ---------- fisika ----------
function groundUnder(b) {
  let m = 0;
  for (let c = colOf(b.x - b.r*.6); c <= colOf(b.x + b.r*.6); c++) m = Math.max(m, h[c]);
  return FLOOR - m*.85; // bola sedikit terbenam di salju
}
function stepBall(b, dt) {
  const locked = !!b.above; // dasar boneka tidak menggelinding
  b.vy += GRAVITY*dt;
  b.x += b.vx*dt; b.y += b.vy*dt;
  if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx)*.4; }
  if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx)*.4; }
  if (b.y < b.r - AREA_H*.6) { b.y = b.r - AREA_H*.6; b.vy = Math.abs(b.vy)*.3; }
  const gy = groundUnder(b);
  b.rest = b.ground = false;
  if (b.y + b.r >= gy) {
    b.y = gy - b.r;
    if (b.vy > 140) { b.vy = -b.vy*.3; if (!reduce.matches) b.squash = Math.max(b.squash, .5); }
    else { b.vy = 0; b.ground = true; }
    // menggelinding menuruni lereng, salju menahan laju bola
    const slope = (h[colOf(b.x + b.r*.5)] - h[colOf(b.x - b.r*.5)])/Math.max(1, b.r);
    // salju lengket: di lereng landai bola yang pelan langsung berhenti
    if (Math.abs(slope) > STICK_SLOPE || Math.abs(b.vx) > 40) b.vx += -slope*GRAVITY*.3*dt;
    b.vx *= Math.max(0, 1 - ROLL_DRAG*dt);
    if (Math.abs(b.vx) < 14) b.vx = 0;
    if ((b.x <= b.r + .5 && b.vx < 0) || (b.x >= W - b.r - .5 && b.vx > 0)) b.vx = 0;
    b.rest = b.ground && b.vx === 0;
  }
  if (locked) { b.vx = 0; }
}
function update(dt) {
  time += dt;
  // salju turun pelan
  if (!reduce.matches) {
    snowAcc += dt*SNOW_RATE*Math.min(2, W/400);
    while (snowAcc >= 1) {
      snowAcc--;
      if (parts.length < MAX_PARTS - 20) addPart({ k:'flake', x:Math.random()*W, y:-4, vy:28 + Math.random()*22, ph:Math.random()*6.3, r:1 + Math.random()*1.4, life:1 });
    }
  }
  // bola bebas dan dasar boneka
  for (const b of balls) if (!b.held && !b.below) stepBall(b, dt);
  // bola bertumpuk mengikuti bola di bawahnya, boneka bisa bergoyang
  for (const b of balls) {
    if (b.below || !b.above) continue;
    b.wob *= Math.exp(-3*dt);
    const ang = reduce.matches ? 0 : Math.sin(time*16)*b.wob*.12;
    let prev = b, hgt = 0;
    for (let q = b.above; q; q = q.above) {
      hgt += (prev.r + q.r)*.85;
      q.x = b.x + Math.sin(ang)*hgt; q.y = b.y - Math.cos(ang)*hgt; q.vx = q.vy = 0; q.rest = true;
      prev = q;
    }
  }
  // tabrakan: lemparan ke boneka, dan bola tidak saling tembus
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i]; if (!b || b.held || b.below || b.above) continue;
    for (const o of balls) {
      if (o === b || o.held) continue;
      const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy), min = b.r + o.r;
      if (d >= min || d === 0) continue;
      const inMan = !!(o.below || o.above), speed = Math.hypot(b.vx, b.vy);
      if (inMan && speed > THROW_SPEED && b.r < SMALL_BALL) { shatter(b, o); break; }
      const nx = dx/d, ny = dy/d, push = min - d;
      b.x += nx*push; b.y += ny*push;
      const vn = b.vx*nx + b.vy*ny;
      if (vn < 0) { b.vx -= 1.4*vn*nx; b.vy -= 1.4*vn*ny; }
      if (inMan && speed > THROW_SPEED) baseOf(o).wob = Math.max(baseOf(o).wob, .6);
      if (!inMan && !o.below && !o.above && !o.held) { o.x -= nx*push*.5; }
    }
  }
  // partikel
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.k === 'flake') {
      p.y += p.vy*dt; p.x += Math.sin(time*1.3 + p.ph)*12*dt;
      if (p.y >= surf(p.x)) { const c = colOf(p.x); if (h[c] < MAX_H) h[c] += FLAKE_ADD; parts.splice(i, 1); }
      continue;
    }
    p.vy += GRAVITY*dt; p.x += p.vx*dt; p.y += p.vy*dt;
    if (p.k === 'bit') { if (p.y >= surf(p.x) && p.vy > 0) parts.splice(i, 1); continue; }
    // syal jatuh lalu memudar
    p.a += p.va*dt; p.life -= dt;
    const gy = surf(p.x) - 2;
    if (p.y > gy) { p.y = gy; p.vy = 0; p.vx *= .9; p.va *= .8; }
    if (p.life <= 0) parts.splice(i, 1);
  }
  settle(reduce.matches ? 12 : 2);
  for (const b of balls) b.squash *= Math.exp(-7*dt);
}

// ---------- gambar ----------
function snowPath() {
  g.beginPath(); g.moveTo(0, FLOOR + 1);
  let px = 0, py = FLOOR - h[0];
  g.lineTo(px, py);
  for (let i = 1; i < h.length; i++) {
    const x = i*COL_W, y = FLOOR - h[i];
    g.quadraticCurveTo(px, py, (px + x)/2, (py + y)/2);
    px = x; py = y;
  }
  g.lineTo(px, py); g.lineTo(W, FLOOR + 1); g.closePath();
}
function drawBall(b) {
  const s = b.squash, sx = 1 + .16*s, sy = 1 - .16*s;
  g.save(); g.translate(b.x, b.y + b.r*(1 - sy)); g.scale(sx, sy);
  const gr = g.createRadialGradient(-b.r*.35, -b.r*.4, b.r*.1, 0, 0, b.r);
  gr.addColorStop(0, COLORS.ballHi); gr.addColorStop(1, COLORS.ballLo);
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, b.r, 0, Math.PI*2); g.fill();
  g.strokeStyle = COLORS.ballEdge; g.lineWidth = 1; g.stroke();
  g.restore();
}
function fade(at) { return reduce.matches ? 1 : Math.max(0, Math.min(1, (time - at)/.35)); }
function drawArms(body, a) {
  g.globalAlpha = a; g.strokeStyle = COLORS.twig; g.lineCap = 'round'; g.lineWidth = Math.max(2, body.r*.09);
  for (const side of [-1, 1]) {
    const x0 = body.x + side*body.r*.9, y0 = body.y - body.r*.15, x1 = x0 + side*body.r*.95, y1 = y0 - body.r*.55;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
    const fx = x0 + (x1 - x0)*.7, fy = y0 + (y1 - y0)*.7;
    g.moveTo(fx, fy); g.lineTo(fx + side*body.r*.28, fy + body.r*.05);
    g.moveTo(x1, y1); g.lineTo(x1 + side*body.r*.05, y1 - body.r*.3);
    g.stroke();
  }
  g.globalAlpha = 1;
}
function drawFace(t, a) {
  g.globalAlpha = a; const r = t.r;
  g.fillStyle = COLORS.eye;
  for (const side of [-1, 1]) { g.beginPath(); g.arc(t.x + side*r*.32, t.y - r*.2, Math.max(1.6, r*.09), 0, Math.PI*2); g.fill(); }
  for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(t.x - r*.3 + k*r*.2, t.y + r*.42 + Math.abs(k - 1.5)*-r*.06, Math.max(1, r*.05), 0, Math.PI*2); g.fill(); }
  g.fillStyle = COLORS.carrot; g.beginPath();
  g.moveTo(t.x, t.y - r*.06 - r*.1); g.lineTo(t.x + r*.85, t.y + r*.05); g.lineTo(t.x, t.y + r*.12); g.closePath(); g.fill();
  g.globalAlpha = 1;
}
function drawScarf(t, a) {
  g.globalAlpha = a; const r = t.r, y = t.y + r*.8, w = r*1.9, hh = Math.max(4, r*.3);
  g.fillStyle = COLORS.scarf; g.beginPath(); g.roundRect ? g.roundRect(t.x - w/2, y - hh/2, w, hh, hh/2) : g.rect(t.x - w/2, y - hh/2, w, hh); g.fill();
  g.fillRect(t.x + r*.35, y, hh*.9, r*.9);
  g.fillStyle = COLORS.scarf2;
  for (let k = 0; k < 3; k++) g.fillRect(t.x + r*.35, y + r*.25 + k*r*.22, hh*.9, Math.max(1, r*.07));
  g.globalAlpha = 1;
}
function draw() {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  // bayangan kebiruan tipis, lalu tumpukan putih
  snowPath(); g.save(); g.translate(0, 2.5); g.fillStyle = COLORS.shadow; g.fill(); g.restore();
  snowPath();
  const gr = g.createLinearGradient(0, FLOOR - MAX_H, 0, FLOOR);
  gr.addColorStop(0, COLORS.snowTop); gr.addColorStop(1, COLORS.snowBot);
  g.fillStyle = gr; g.fill();
  // butiran dan serpihan
  g.fillStyle = '#ffffff';
  for (const p of parts) {
    if (p.k === 'scarf') continue;
    g.globalAlpha = p.k === 'flake' ? .8 : .95;
    g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI*2); g.fill();
  }
  g.globalAlpha = 1;
  // bola: boneka dari bawah ke atas, lalu bola bebas, yang dipegang paling atas
  const order = balls.filter(b => !b.below && !b.held).concat(balls.filter(b => b.held));
  for (const base of order) {
    const s = stackOf(base);
    for (const b of s) drawBall(b);
    if (s.length >= 2) {
      const t = s[s.length - 1], body = s[s.length - 2], a = fade(t.faceAt);
      drawArms(body, a);
      if (s.length >= 3) drawScarf(t, fade(t.scarfAt));
      drawFace(t, a);
    }
  }
  for (const p of parts) {
    if (p.k !== 'scarf') continue;
    g.save(); g.globalAlpha = Math.max(0, Math.min(1, p.life)); g.translate(p.x, p.y); g.rotate(p.a);
    g.fillStyle = COLORS.scarf; g.fillRect(-p.w/2, -3, p.w, 6); g.fillRect(p.w*.2, 0, 6, p.w*.4);
    g.restore();
  }
}

// dipanggil dari loop requestAnimationFrame yang sudah ada di index.html
function frame(dt) {
  if (document.hidden || !W) return;
  update(dt); draw();
}
layout();
window.snowPlay = { frame, layout, _debug: { balls, parts, get h() { return h; }, carve, newBall, collapse, stackOf, onUp, get W() { return W; }, FLOOR } };
})();
