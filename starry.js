(() => {
'use strict';
const IMG_SRC = 'starry-night.jpg';
const $ = id => document.getElementById(id);
const canvas = $('gl'), hud = $('hud'), veil = $('veil'), veilText = $('veil-text'), gate = $('gate'), voice = $('voice'), music = $('music');
canvas.inert = hud.inert = true;
const TITLE = 'Звёздная ночь из точек';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const say = msg => { veilText.textContent = msg; };
const face = $('face'), dress = () => { face.media = 'all'; };
if (face.sheet) dress(); else face.addEventListener('load', dress);
for (const el of [canvas, hud, veil]) el.addEventListener('wheel', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });

const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
if (!gl) { say('Этому браузеру не хватает WebGL 2. Откройте сайт в свежем Chrome, Safari или Firefox.'); return; }
let lost = false;
const dim = () => say('Картина погасла. Зажигаю её снова… Если не появится — обновите страницу.');
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; dim(); veil.hidden = false; });

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = a => Math.hypot(a[0], a[1], a[2]);
const wrapPi = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
const pause = msg => { if (msg) say(msg); return new Promise(r => setTimeout(r, 20)); };
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const DEG = Math.PI / 180;
const TP = Math.tan(23 * DEG);
const FLAT_DIST = 9.5, FLOW_RANGE = 0.08, FLOW_LEN = 0.022, NEAR = 0.05, FAR = 460, NW = 12;
const CROP = { l: .012, r: .012, t: .01, b: .012 };
const cu = u => (u - CROP.l) / (1 - CROP.l - CROP.r);
const cv = v => (v - CROP.t) / (1 - CROP.t - CROP.b);
const crop = list => list.map(p => [cu(p[0]), cv(p[1])]);
const RIDGE = crop([[0, .715], [.12, .70], [.30, .70], [.42, .695], [.50, .675], [.58, .655], [.66, .63], [.74, .60], [.80, .575], [.86, .545], [.92, .515], [.96, .505], [1, .52]]);
const CYP = crop([[.193, .04], [.225, .12], [.25, .25], [.275, .40], [.30, .50], [.335, .565], [.375, .67], [.435, .79], [.49, .90], [.50, 1], [.085, 1], [.095, .85], [.11, .65], [.125, .45], [.14, .30], [.155, .15], [.175, .06]]);
const PANO_S = 2 * cu(.91), AZ_K = 2 * Math.PI / PANO_S, EL_K = 109 * DEG, EL_LOW = 2 * Math.PI;
const HORIZON_V = .66, V_BREAK = .9, FILL_SHIFT = .2, UNDER = .13, LAND_FAR = 30, SKY_FAR = 64, WORLD_EDGE = 95, CYP_DIST = 7.2;
const CAP_Z = [cu(.48), cv(.37), .21, 22 * DEG], CAP_N = [cu(.62), cv(.885), .085, 30 * DEG];
let ASPECT = 1.262;

const elevOf = v => v > V_BREAK ? (HORIZON_V - V_BREAK) * EL_K - (v - V_BREAK) * EL_LOW : (HORIZON_V - v) * EL_K;
const landT = el => LAND_FAR * (1 - .72 * Math.pow(Math.min(1, Math.max(0, -el) / (62.2 * DEG)), .9));
const invElev = el => el >= elevOf(V_BREAK) ? HORIZON_V - el / EL_K : V_BREAK + ((HORIZON_V - V_BREAK) * EL_K - el) / EL_LOW;
const BASE_V = cv(.735), EL_BASE = elevOf(BASE_V), SLOPE = Math.tan(56 * DEG);
const RHO_BASE = landT(EL_BASE) * Math.cos(EL_BASE), Y_BASE = landT(EL_BASE) * Math.sin(EL_BASE);
const slopeRho = el => (RHO_BASE - Y_BASE / SLOPE) / (1 - Math.tan(el) / SLOPE);
const place = (u, v, t) => {
  const az = (cu(u) - .5) * AZ_K, el = elevOf(cv(v)), ce = Math.cos(el);
  return [Math.sin(az) * ce * t, Math.sin(el) * t, -Math.cos(az) * ce * t];
};

function ridgeAt(u) {
  for (let i = 1; i < RIDGE.length; i++) {
    if (u <= RIDGE[i][0]) { const a = RIDGE[i - 1], b = RIDGE[i]; return a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0]); }
  }
  return RIDGE[RIDGE.length - 1][1];
}
function inPoly(u, v, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (((a[1] > v) !== (b[1] > v)) && (u < (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]) + a[0])) c = !c;
  }
  return c;
}
const cypAxis = v => .185 + .07 * smooth(clamp((v - .05) / .95, 0, 1));
const cypHalf = v => .012 + .19 * Math.pow(clamp((v - .04) / .96, 0, 1), 1.3);

function buildScenery(rand, sparse, W, H, data, cellCyp) {
  const CAP = sparse > 1 ? 360000 : 900000, out = new Float32Array(CAP * 5);
  let n = 0;
  const put = (x, y, z, pix, size) => {
    if (n >= CAP) return;
    const o = n++ * 5;
    out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = pix; out[o + 4] = size;
  };
  const pixAt = (u, v) => clamp((v * H) | 0, 0, H - 1) * W + clamp((u * W) | 0, 0, W - 1);
  const pal = { wall: [], roof: [], lamp: [], leaf: [], field: [], cyp: [] };
  for (let i = 0; i < 70000; i++) {
    const u = rand(), v = .5 + rand() * .5, p = pixAt(u, v);
    if (cellCyp[p]) { if (pal.cyp.length < 3000) pal.cyp.push(p); continue; }
    if (v < ridgeAt(u)) continue;
    const r = data[p * 4] / 255, g = data[p * 4 + 1] / 255, b = data[p * 4 + 2] / 255, L = .2126 * r + .7152 * g + .0722 * b;
    if (g > r + .02 && g > b - .03 && L > .2 && L < .6) pal.leaf.push(p);
    else if (L < .26) pal.roof.push(p);
    else if (b > r && L > .38 && L < .78) pal.wall.push(p);
    if (v > BASE_V && L > .25 && L < .6) pal.field.push(p);
  }
  for (let i = 0; i < 80; i++) pal.lamp.push(pixAt(cu(.905) + (rand() - .5) * .03, cv(.16) + (rand() - .5) * .05));
  const spare = pal.field.length ? pal.field : [pixAt(.6, .85)];
  for (const k of Object.keys(pal)) if (!pal[k].length) pal[k] = spare;
  const pick = (list, k) => list[(((k | 0) % list.length) + list.length) % list.length];

  const steps = 48, bowlR = new Float32Array(steps), bowlY = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    const el = EL_BASE + (-62.2 * DEG - EL_BASE) * i / (steps - 1), t = landT(el);
    bowlR[i] = t * Math.cos(el); bowlY[i] = t * Math.sin(el);
  }
  const bowlAt = rho => {
    if (rho <= bowlR[steps - 1]) return bowlY[steps - 1] - .2;
    for (let i = 1; i < steps; i++) {
      if (rho >= bowlR[i]) return bowlY[i] + (bowlY[i - 1] - bowlY[i]) * (rho - bowlR[i]) / (bowlR[i - 1] - bowlR[i]);
    }
    return bowlY[0];
  };
  const g = [0, 0, 0, 0];
  const ground = (r, az) => {
    const s = ((az / AZ_K + .5) % PANO_S + PANO_S) % PANO_S, u = Math.min(1, s <= 1 ? s : PANO_S - s);
    const rv = ridgeAt(u), elC = elevOf(rv), crest = slopeRho(elC), yC = crest * Math.tan(elC), foot = crest + .5 * (crest - RHO_BASE);
    let y, v;
    if (r < RHO_BASE) { y = bowlAt(r); v = invElev(Math.atan2(y, r)); }
    else if (r < crest) { y = Y_BASE + (r - RHO_BASE) * SLOPE; v = invElev(Math.atan2(y, r)); }
    else if (r < foot) { y = yC - (r - crest) * (yC - Y_BASE) / (foot - crest); v = invElev(Math.atan2(y, RHO_BASE + (y - Y_BASE) / SLOPE)); }
    else {
      const ease = smooth(clamp((r - foot) / 4, 0, 1)), out = Math.max(0, r - 41);
      const ph = (r - 41) / 7 + .35 * Math.sin(3 * az + 1.1) + .2 * Math.sin(7 * az - .4);
      const hill = (.5 - .5 * Math.cos(2 * Math.PI * ph)) * ease;
      y = Y_BASE + (2.2 + .05 * out) * (.75 + .25 * Math.sin(5 * az + .6 * ph)) * hill + .03 * out * ease;
      v = BASE_V - (BASE_V - rv) * hill;
    }
    g[0] = y; g[1] = u; g[2] = clamp(v, 0, .999); g[3] = r > RHO_BASE + .3 && r < foot - .3 ? 1 : 0;
    return g;
  };

  for (let rho = .2; rho < WORLD_EDGE;) {
    const sp = Math.max(.075, .0085 * rho) * sparse;
    const count = Math.max(6, Math.round(2 * Math.PI * rho / sp)), off = rand() * 2 * Math.PI;
    for (let k = 0; k < count; k++) {
      const az = off + (k + rand() * .9) / count * 2 * Math.PI, r = Math.max(.05, rho + (rand() - .5) * sp);
      const q = ground(r, az);
      if (q[3] || (r > 78 && rand() < (r - 78) / 17)) continue;
      const x = Math.sin(az) * r, z = -Math.cos(az) * r;
      let p = pixAt(q[1], q[2]);
      if (cellCyp[p]) p = pick(pal.field, ((x / .5) | 0) * 31 + ((z / .16) | 0) * 17);
      put(x, q[0] - .2 - .25 * rand(), z, p, sp);
    }
    rho += sp;
  }

  const quad = (o, a, b, sp, tint, keep) => {
    const na = Math.max(1, Math.round(len(a) / sp)), nb = Math.max(1, Math.round(len(b) / sp));
    for (let i = 0; i < na; i++) {
      for (let j = 0; j < nb; j++) {
        const s = (i + rand()) / na, t = (j + rand()) / nb;
        if (keep && !keep(s, t)) continue;
        put(o[0] + a[0] * s + b[0] * t, o[1] + a[1] * s + b[1] * t, o[2] + a[2] * s + b[2] * t, tint(i, j), sp * 1.25);
      }
    }
  };
  const stroke = (p, q, sp, pix) => {
    const d = sub(q, p), m = Math.max(1, Math.round(len(d) / sp));
    for (let i = 0; i <= m; i++) {
      const t = i / m;
      put(p[0] + d[0] * t + (rand() - .5) * sp * .4, p[1] + d[1] * t + (rand() - .5) * sp * .4, p[2] + d[2] * t + (rand() - .5) * sp * .4, pix, sp * 1.6);
    }
  };
  const house = (cx, cz, gy, yaw, w, d, h, rh, seed, lit, sp) => {
    const ex = [Math.cos(yaw), 0, Math.sin(yaw)], ez = [-Math.sin(yaw), 0, Math.cos(yaw)];
    const at = (x, y, z) => [cx + ex[0] * x + ez[0] * z, gy + y, cz + ex[2] * x + ez[2] * z];
    const wall = (i, j) => pick(pal.wall, seed + ((j / 2) | 0) * 13 + ((i / 5) | 0) * 3);
    const roof = (i, j) => pick(pal.roof, seed * 3 + ((j / 2) | 0) * 7 + ((i / 4) | 0));
    const gable = (s, t) => t <= 1 - Math.abs(2 * s - 1);
    const ink = pick(pal.roof, seed * 5), low = -.3;
    quad(at(-w / 2, low, d / 2), mul(ex, w), [0, h - low, 0], sp, wall);
    quad(at(-w / 2, low, -d / 2), mul(ex, w), [0, h - low, 0], sp, wall);
    quad(at(w / 2, low, -d / 2), mul(ez, d), [0, h - low, 0], sp, wall);
    quad(at(-w / 2, low, -d / 2), mul(ez, d), [0, h - low, 0], sp, wall);
    quad(at(-w / 2, h, d / 2), mul(ex, w), add(mul(ez, -d / 2), [0, rh, 0]), sp, roof);
    quad(at(-w / 2, h, -d / 2), mul(ex, w), add(mul(ez, d / 2), [0, rh, 0]), sp, roof);
    quad(at(w / 2, h, -d / 2), mul(ez, d), [0, rh, 0], sp, wall, gable);
    quad(at(-w / 2, h, -d / 2), mul(ez, d), [0, rh, 0], sp, wall, gable);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        stroke(at(sx * w / 2, low, sz * d / 2), at(sx * w / 2, h, sz * d / 2), sp * .7, ink);
        stroke(at(sx * w / 2, h, sz * d / 2), at(sx * w / 2, h + rh, 0), sp * .7, ink);
      }
      stroke(at(-w / 2, h, sx * d / 2), at(w / 2, h, sx * d / 2), sp * .7, ink);
    }
    stroke(at(-w / 2, h + rh, 0), at(w / 2, h + rh, 0), sp * .7, ink);
    if (lit) {
      const side = rand() < .5 ? 1 : -1, x0 = (rand() - .5) * w * .5;
      quad(at(x0 - .11, h * .3, side * (d / 2 + .03)), mul(ex, .22), [0, h * .4, 0], sp * .5, (i, j) => pick(pal.lamp, seed + i * 3 + j));
    }
  };
  const bush = (cx, gy, cz, rx, ry, seed, sp) => {
    const m = Math.round(4 * Math.PI * rx * rx / (sp * sp) * .55);
    for (let i = 0; i < m; i++) {
      const a = rand() * 2 * Math.PI, e = Math.asin(rand() * 1.1 - .1), ce = Math.cos(e), swell = 1 + .12 * Math.sin(5 * a + 3 * e);
      put(cx + Math.cos(a) * ce * rx * swell, gy + (Math.sin(e) * ry + .15) * swell, cz + Math.sin(a) * ce * rx * swell, pick(pal.leaf, seed + ((a * 2.5 + e * 4) | 0) * 5 + i % 3), sp * 1.3);
    }
  };
  const flame = (cx, gy, cz, hgt, rad, seed, sp) => {
    const m = Math.round(hgt * rad * 2 * Math.PI / (sp * sp) * .6);
    for (let i = 0; i < m; i++) {
      const t = Math.pow(rand(), .8), a = rand() * 2 * Math.PI + t * 4;
      const rr = rad * Math.pow(Math.sin(Math.PI * Math.pow(t, .6)), .8) * (1 + .15 * Math.sin(a * 3 + t * 9)) + .03;
      put(cx + Math.cos(a) * rr, gy + t * hgt, cz + Math.sin(a) * rr, pick(pal.cyp, seed + ((a * 2 + t * 14) | 0) * 3 + i % 2), sp * 1.3);
    }
  };

  const spots = [], lay = mulberry32(2026);
  const clear = (x, z, gap) => spots.every(s => Math.hypot(s[0] - x, s[1] - z) > gap + s[2]);
  const inGap = az => {
    const d = az * 180 / Math.PI, m = d < 0 ? d + 360 : d;
    return (d > -80 && d < -4) || (m > 166 && m < 243);
  };
  const seedOf = () => (lay() * 9973) | 0;
  const footing = (x, z, half) => {
    let lo = 1e9, hi = -1e9;
    for (const c of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const px = x + c[0] * half, pz = z + c[1] * half, y = ground(Math.hypot(px, pz), Math.atan2(px, -pz))[0];
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    return hi - lo > .9 ? null : lo;
  };
  let built = 0;
  for (let i = 0; i < 3000 && built < 90; i++) {
    const az = (lay() * 2 - 1) * Math.PI, gap = inGap(az);
    if (!gap && lay() > .3) continue;
    const r = (gap ? 11 : 7.5) + Math.pow(lay(), .8) * (gap ? 12.5 : 16), x = Math.sin(az) * r, z = -Math.cos(az) * r;
    const w = 1 + lay() * 1.1, d = .8 + lay() * .6, base = clear(x, z, 1.5) ? footing(x, z, Math.max(w, d) / 2) : null;
    if (base === null) continue;
    house(x, z, base, lay() * Math.PI, w, d, .55 + lay() * .55, .35 + lay() * .45, seedOf(), lay() < .45, .075 * sparse);
    spots.push([x, z, Math.max(w, d) * .6]);
    built++;
  }
  for (let i = 0, made = 0; i < 2000 && made < 130; i++) {
    const az = (lay() * 2 - 1) * Math.PI, r = 6.5 + lay() * 18.5, x = Math.sin(az) * r, z = -Math.cos(az) * r;
    if (inGap(az) ? r < 11 : lay() > .45) continue;
    if (!clear(x, z, .7)) continue;
    const rx = .45 + lay() * .55;
    bush(x, ground(r, az)[0], z, rx, rx * (.7 + lay() * .4), seedOf(), .08 * sparse);
    spots.push([x, z, rx]);
    made++;
  }
  for (let i = 0, made = 0; i < 900 && made < 40; i++) {
    const az = (lay() * 2 - 1) * Math.PI, r = 9 + lay() * 15.5, x = Math.sin(az) * r, z = -Math.cos(az) * r;
    if ((inGap(az) && r < 11) || !clear(x, z, .6)) continue;
    const rad = .3 + lay() * .25;
    flame(x, ground(r, az)[0], z, 2 + lay() * 2.2, rad, seedOf(), .085 * sparse);
    spots.push([x, z, rad]);
    made++;
  }
  for (let c = 0; c < 9; c++) {
    const az0 = (lay() * 2 - 1) * Math.PI, r0 = 50 + lay() * 34, x0 = Math.sin(az0) * r0, z0 = -Math.cos(az0) * r0;
    for (let i = 0, made = 0, want = 4 + ((lay() * 5) | 0); i < 90 && made < want; i++) {
      const x = x0 + (lay() - .5) * 11, z = z0 + (lay() - .5) * 11;
      const w = 1.6 + lay() * 1.6, d = 1.2 + lay() * .9, base = clear(x, z, 2.2) ? footing(x, z, Math.max(w, d) / 2) : null;
      if (base === null) continue;
      house(x, z, base, lay() * Math.PI, w, d, .9 + lay() * .8, .6 + lay() * .6, seedOf(), lay() < .5, .16 * sparse);
      spots.push([x, z, Math.max(w, d) * .6]);
      made++;
    }
  }
  for (let i = 0, made = 0; i < 2500 && made < 240; i++) {
    const az = (lay() * 2 - 1) * Math.PI, r = 30 + lay() * 60, q = ground(r, az), x = Math.sin(az) * r, z = -Math.cos(az) * r;
    if (q[3] || !clear(x, z, 1.2)) continue;
    const y = q[0];
    if (lay() < .22) { const rad = .5 + lay() * .5; flame(x, y, z, 3.5 + lay() * 4, rad, seedOf(), .17 * sparse); spots.push([x, z, rad]); }
    else { const rx = .9 + lay() * 1.3; bush(x, y, z, rx, rx * (.6 + lay() * .4), seedOf(), .17 * sparse); spots.push([x, z, rx]); }
    made++;
  }
  return { data: out, n };
}

function boxBlur(src, w, h, r, passes) {
  let a = src;
  const k = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(w * h), c = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += a[row + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        b[row + x] = sum * k;
        sum += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += b[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        c[y * w + x] = sum * k;
        sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
    a = c;
  }
  return a;
}

function bilin(arr, w, h, u, v) {
  const x = clamp(u * w - .5, 0, w - 1), y = clamp(v * h - .5, 0, h - 1);
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = arr[y0 * w + x0], b = arr[y0 * w + x1], c = arr[y1 * w + x0], d = arr[y1 * w + x1];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function buildFlow(lum, w, h, cyp) {
  const n = w * h;
  const jxx = new Float32Array(n), jxy = new Float32Array(n), jyy = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1) * w, yc = y * w, yp = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(w - 1, x + 1);
      const gx = (lum[ym + xp] + 2 * lum[yc + xp] + lum[yp + xp]) - (lum[ym + xm] + 2 * lum[yc + xm] + lum[yp + xm]);
      const gy = (lum[yp + xm] + 2 * lum[yp + x] + lum[yp + xp]) - (lum[ym + xm] + 2 * lum[ym + x] + lum[ym + xp]);
      const i = yc + x;
      jxx[i] = gx * gx; jxy[i] = gx * gy; jyy[i] = gy * gy;
    }
  }
  const bxx = boxBlur(jxx, w, h, 2, 2), bxy = boxBlur(jxy, w, h, 2, 2), byy = boxBlur(jyy, w, h, 2, 2);
  const vx = new Float32Array(n), vy = new Float32Array(n), coh = new Float32Array(n);
  let seed = 0;
  for (let i = 0; i < n; i++) {
    const a = bxx[i], b = bxy[i], c = byy[i];
    const th = .5 * Math.atan2(2 * b, a - c);
    vx[i] = -Math.sin(th); vy[i] = Math.cos(th);
    coh[i] = Math.sqrt((a - c) * (a - c) + 4 * b * b) / (a + c + 1e-6);
    if (coh[i] > coh[seed]) seed = i;
  }

  const cap = 4 * n + 8;
  const hk = new Float32Array(cap), hi = new Int32Array(cap), hp = new Int32Array(cap);
  let hn = 0;
  const push = (k, i, p) => {
    let c = hn++;
    while (c > 0) {
      const par = (c - 1) >> 1;
      if (hk[par] >= k) break;
      hk[c] = hk[par]; hi[c] = hi[par]; hp[c] = hp[par];
      c = par;
    }
    hk[c] = k; hi[c] = i; hp[c] = p;
  };
  const sink = () => {
    hn--;
    if (hn <= 0) return;
    const k = hk[hn], i = hi[hn], p = hp[hn];
    let c = 0;
    for (;;) {
      let l = 2 * c + 1;
      if (l >= hn) break;
      if (l + 1 < hn && hk[l + 1] > hk[l]) l++;
      if (hk[l] <= k) break;
      hk[c] = hk[l]; hi[c] = hi[l]; hp[c] = hp[l];
      c = l;
    }
    hk[c] = k; hi[c] = i; hp[c] = p;
  };
  const seen = new Uint8Array(n);
  const edge = (i, j) => { if (!seen[j]) push(Math.abs(vx[i] * vx[j] + vy[i] * vy[j]) * (.2 + Math.min(coh[i], coh[j])), j, i); };
  const spread = i => {
    const x = i % w, y = (i / w) | 0;
    if (x > 0) edge(i, i - 1);
    if (x < w - 1) edge(i, i + 1);
    if (y > 0) edge(i, i - w);
    if (y < h - 1) edge(i, i + w);
  };
  seen[seed] = 1; spread(seed);
  while (hn > 0) {
    const i = hi[0], p = hp[0];
    sink();
    if (seen[i]) continue;
    if (vx[i] * vx[p] + vy[i] * vy[p] < 0) { vx[i] = -vx[i]; vy[i] = -vy[i]; }
    seen[i] = 1; spread(i);
  }

  let drift = 0;
  const skyRows = (h * .6) | 0;
  for (let i = 0; i < skyRows * w; i++) drift += vx[i] * coh[i];
  const flip = drift < 0 ? -1 : 1;
  for (let i = 0; i < n; i++) {
    let s = flip;
    if (cyp[i] > .5) s = vy[i] * flip > 0 ? -flip : flip;
    vx[i] *= s; vy[i] *= s;
  }
  const sx = boxBlur(vx, w, h, 1, 1), sy = boxBlur(vy, w, h, 1, 1);
  for (let i = 0; i < n; i++) {
    const m = .25 + .75 * smooth(clamp((coh[i] - .08) / .47, 0, 1));
    sx[i] *= m; sy[i] *= m;
  }
  return { vx: sx, vy: sy };
}

async function build(img) {
  const sx0 = img.naturalWidth * CROP.l, sy0 = img.naturalHeight * CROP.t;
  const sw = img.naturalWidth * (1 - CROP.l - CROP.r), sh = img.naturalHeight * (1 - CROP.t - CROP.b);
  ASPECT = sw / sh;
  const budget = (coarse || Math.min(screen.width, screen.height) < 700) ? 530000 : 1730000;
  const W = Math.round(Math.sqrt(budget / 3.4 * ASPECT)), H = Math.round(W / ASPECT), N = W * H;
  const big = document.createElement('canvas');
  big.width = W; big.height = H;
  const bx = big.getContext('2d', { willReadFrequently: true });
  bx.imageSmoothingQuality = 'high';
  bx.drawImage(img, sx0, sy0, sw, sh, 0, 0, W, H);
  const data = bx.getImageData(0, 0, W, H).data;

  const gw = 256, gh = Math.round(gw / ASPECT);
  const small = document.createElement('canvas');
  small.width = gw; small.height = gh;
  const sxc = small.getContext('2d', { willReadFrequently: true });
  sxc.imageSmoothingQuality = 'high';
  sxc.drawImage(img, sx0, sy0, sw, sh, 0, 0, gw, gh);
  const sd = sxc.getImageData(0, 0, gw, gh).data;
  const lumS = new Float32Array(gw * gh), cls = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x, r = sd[i * 4] / 255, g = sd[i * 4 + 1] / 255, b = sd[i * 4 + 2] / 255;
      const L = .2126 * r + .7152 * g + .0722 * b;
      lumS[i] = L;
      cls[i] = (L < .34 && b - Math.max(r, g) < .04 && inPoly((x + .5) / gw, (y + .5) / gh, CYP)) ? 1 : 0;
    }
  }
  const blurL = boxBlur(lumS, gw, gh, 3, 3);
  const blurWide = boxBlur(lumS, gw, gh, 8, 2);
  const cypM = boxBlur(cls, gw, gh, 2, 2);
  await pause('Читаю направление мазков…');
  const flow = buildFlow(lumS, gw, gh, cypM);
  await pause('Разворачиваю картину в пространство…');

  const rand = mulberry32(1889);
  const isCypAt = (u, v, r, g, b, L) => L < .52 && b - Math.max(r, g) < .09 && bilin(cypM, gw, gh, u, v) > .3 && inPoly(u, v, CYP);
  const cellCyp = new Uint8Array(N);
  for (let iy = 0; iy < H; iy++) {
    for (let ix = 0; ix < W; ix++) {
      const c = iy * W + ix, r = data[c * 4] / 255, g = data[c * 4 + 1] / 255, b = data[c * 4 + 2] / 255;
      cellCyp[c] = isCypAt((ix + .5) / W, (iy + .5) / H, r, g, b, .2126 * r + .7152 * g + .0722 * b) ? 1 : 0;
    }
  }
  const terr = buildScenery(rand, budget < 1000000 ? 1.7 : 1, W, H, data, cellCyp);
  const room = Math.ceil(N * 4) + terr.n;
  const jobCell = new Uint32Array(room), jobMode = new Uint8Array(room);
  let M = 0;
  const job = (cell, mode) => {
    if (M >= room) throw new Error('particle list is full');
    jobCell[M] = cell; jobMode[M++] = mode;
  };
  const shift = Math.round(FILL_SHIFT * W), mirrorMax = PANO_S - 1, SEAM = .025;
  const rim = (u, v, capDef) => {
    const d = Math.hypot((u - capDef[0]) * ASPECT, v - capDef[1]) / capDef[2];
    return d < 1 && rand() > smooth(clamp((d - .7) / .3, 0, 1));
  };
  for (let iy = 0; iy < H; iy++) {
    for (let ix = 0; ix < W; ix++) {
      const cell = iy * W + ix, u = (ix + .5) / W, v = (iy + .5) / H;
      job(cell, u > 1 - SEAM && rand() > (1 - u) / SEAM ? 6 : 0);
      if (u <= mirrorMax || (u <= mirrorMax + SEAM && rand() < (mirrorMax + SEAM - u) / SEAM)) job(cell, 1);
      if (cellCyp[cell] && ix + shift < W && !cellCyp[cell + shift]) {
        job(cell + shift, 4);
        if (u <= mirrorMax) job(cell + shift, 5);
      }
      if (rim(u, v, CAP_Z)) job(cell, 2);
      if (rim(u, v, CAP_N)) job(cell, 3);
      const rv = ridgeAt(u);
      if (!cellCyp[cell] && v < rv && v > rv - UNDER) {
        job(cell, 7);
        if (u <= mirrorMax) job(cell, 8);
      }
      if (!cellCyp[cell] && v >= rv && v < BASE_V) {
        job(cell, 9);
        if (u <= mirrorMax) job(cell, 10);
      }
      if (cellCyp[cell]) {
        for (let k = 0; k < 3; k++) {
          job(cell, 12);
          if (u <= mirrorMax) job(cell, 13);
        }
      }
    }
  }
  for (let i = 0; i < terr.n; i++) job(i, 11);
  const order = new Uint32Array(M);
  for (let i = 0; i < M; i++) order[i] = i;
  for (let i = M - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0, t = order[i]; order[i] = order[j]; order[j] = t; }

  const A = new Float32Array(M * 4), F = new Int16Array(M * 4), C = new Uint8Array(M * 4), R = new Uint16Array(M * 4);
  const q16 = x => clamp(Math.round(x / FLOW_RANGE * 32767), -32767, 32767);
  const tmp = [0, 0];
  const trace = (u, v, sgn, reach) => {
    let x = u * gw, y = v * gh;
    const step = sgn * reach / 5;
    for (let s = 0; s < 5; s++) {
      const uu = x / gw, vv = y / gh;
      x = clamp(x + step * bilin(flow.vx, gw, gh, uu, vv), .5, gw - .5);
      y = clamp(y + step * bilin(flow.vy, gw, gh, uu, vv), .5, gh - .5);
    }
    tmp[0] = x / gw - u; tmp[1] = y / gh - v;
  };
  for (let k = 0; k < M; k++) {
    if (k && k % 160000 === 0) await pause('Разворачиваю картину в пространство… ' + Math.round(k / M * 100) + '%');
    const j = order[k], cell = jobCell[j], mode = jobMode[j], o = k * 4;
    R[o] = (rand() * 65536) | 0; R[o + 1] = (rand() * 65536) | 0; R[o + 2] = (rand() * 65536) | 0; R[o + 3] = (rand() * 65536) | 0;
    if (mode === 11) {
      const p = cell * 5, td = terr.data, ti = td[p + 3] * 4;
      A[o] = td[p]; A[o + 1] = td[p + 1]; A[o + 2] = td[p + 2]; A[o + 3] = 11;
      F[o] = Math.round(clamp(td[p + 4] / 2, 0, 1) * 32767);
      C[o] = data[ti]; C[o + 1] = data[ti + 1]; C[o + 2] = data[ti + 2];
      C[o + 3] = Math.round(.2126 * data[ti] + .7152 * data[ti + 1] + .0722 * data[ti + 2]);
      continue;
    }
    const ix = cell % W, iy = (cell / W) | 0, di = cell * 4;
    const u = (ix + rand()) / W, v = (iy + rand()) / H;
    const r = data[di] / 255, g = data[di + 1] / 255, b = data[di + 2] / 255;
    const L = .2126 * r + .7152 * g + .0722 * b;
    const B = bilin(blurL, gw, gh, u, v), B2 = bilin(blurWide, gw, gh, u, v);
    let t, reachK = 1, vOut = v;
    if (mode === 2) t = 54 * (1 - .1 * B2) * (1 + (rand() - .5) * .03);
    else if (mode === 3) { t = 7.4 * (1 + (rand() - .5) * .04); reachK = .4; }
    else {
      const uw = (mode === 4 || mode === 5) ? u - FILL_SHIFT : u;
      const s = (mode === 1 || mode === 5 || mode === 8 || mode === 10 || mode === 13) ? PANO_S - uw : uw;
      const az = (s - .5) * AZ_K, el = elevOf(mode === 7 || mode === 8 ? v + UNDER : v);
      if (mode >= 12 || ((mode < 2 || mode === 6) && isCypAt(u, v, r, g, b, L))) {
        const q = Math.min(1, Math.abs(u - cypAxis(v)) / cypHalf(v));
        const bulge = clamp(cypHalf(v) * AZ_K * CYP_DIST, .6, 2.4) * Math.sqrt(1 - q * q);
        const layer = mode < 12 ? -1 : rand() < .34 ? 1 : rand() * 1.8 - .9;
        const d = CYP_DIST + bulge * layer - (mode < 12 ? .5 * (L - .12) : 0) + (rand() - .5) * .3;
        t = Math.min(d / Math.max(.25, Math.cos(el)), (.8 + .065 * (layer + 1)) * landT(el));
        reachK = .7;
      } else if (mode === 7 || mode === 8 || (mode < 9 && v < ridgeAt(uw))) {
        const n = .5 * Math.sin(2 * az + 1.3) * Math.cos(3 * el) + .3 * Math.sin(5 * az - .7 + 2 * el) + .2 * Math.sin(9 * az + 4 * el + 2.1);
        const calm = 1 - smooth(clamp((el - 50 * DEG) / (18 * DEG), 0, 1));
        const patch = mode === 4 || mode === 5;
        const Bn = patch ? bilin(blurL, gw, gh, uw, v) : B, Bw = patch ? bilin(blurWide, gw, gh, uw, v) : B2;
        t = SKY_FAR * (1 - .2 * Bw - .07 * Bn - (patch ? 0 : .02 * (L - B))) * (1 + .15 * n * calm) * (1 + (rand() - .5) * .03);
        if (rand() < .06) t *= .15 + .8 * Math.pow(rand(), .6);
      } else if (v < BASE_V) {
        const rho = slopeRho(el), y = rho * Math.tan(el), bump = (1 - .04 * (L - .3)) * (1 + (rand() - .5) * .015);
        if (mode >= 9) {
          const crest = slopeRho(elevOf(ridgeAt(uw)));
          const back = (crest + .5 * (crest - rho)) * bump;
          t = Math.hypot(back, y);
          vOut = invElev(Math.atan2(y, back));
        } else t = Math.hypot(rho, y) * bump;
        reachK = .4;
      } else {
        t = landT(el) * (1 - .05 * (L - .3)) * (1 + (rand() - .5) * .02);
        if (rand() < .015) t *= .3 + .65 * rand();
        reachK = .4;
      }
    }
    A[o] = u; A[o + 1] = vOut; A[o + 2] = t; A[o + 3] = mode;
    const reach = reachK * FLOW_LEN * gw;
    trace(u, v, -1, reach); F[o] = q16(tmp[0]); F[o + 1] = q16(tmp[1]);
    trace(u, v, 1, reach); F[o + 2] = q16(tmp[0]); F[o + 3] = q16(tmp[1]);
    C[o] = data[di]; C[o + 1] = data[di + 1]; C[o + 2] = data[di + 2]; C[o + 3] = Math.round(L * 255);
  }

  if (location.hash === '#debug') {
    const dbg = document.createElement('canvas');
    dbg.width = gw * 3; dbg.height = gh * 3;
    dbg.style.cssText = 'position:fixed;left:0;top:0;z-index:5;width:100%;height:auto';
    const dx = dbg.getContext('2d');
    dx.drawImage(img, sx0, sy0, sw, sh, 0, 0, dbg.width, dbg.height);
    dx.fillStyle = 'rgba(255,0,60,.55)';
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (cypM[y * gw + x] > .3 && lumS[y * gw + x] < .52) dx.fillRect(x * 3, y * 3, 3, 3);
    const line = (pts, color, close) => {
      dx.strokeStyle = color; dx.lineWidth = 2; dx.beginPath();
      pts.forEach((p, i) => dx[i ? 'lineTo' : 'moveTo'](p[0] * dbg.width, p[1] * dbg.height));
      if (close) dx.closePath();
      dx.stroke();
    };
    line(RIDGE, '#ffe600', false);
    line(CYP, '#00e5ff', true);
    line([[0, HORIZON_V], [1, HORIZON_V]], '#ffffff', false);
    line([[PANO_S / 2, 0], [PANO_S / 2, 1]], '#ff9d00', false);
    dx.strokeStyle = '#7dff7d';
    [CAP_Z, CAP_N].forEach(c => { dx.beginPath(); dx.ellipse(c[0] * dbg.width, c[1] * dbg.height, c[2] / ASPECT * dbg.width, c[2] * dbg.height, 0, 0, 7); dx.stroke(); });
    document.body.appendChild(dbg);
  }
  return { M, W, H, A, F, C, R };
}

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec4 aA;
layout(location=1) in vec4 aFlow;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 aRnd;
uniform mat4 uView, uProj;
uniform float uTime, uAspect, uTp, uFlatDist, uDepth, uRelief, uFlowAmp, uFlowSpeed;
uniform float uPanoS, uAzK, uElK, uElLow, uHorizonV, uVBreak, uFillShift, uUnder, uGridW, uGridH;
uniform vec4 uCapZ, uCapN;
uniform float uBurst, uSpin;
uniform vec3 uBurstO, uBurstD, uScatC, uScatR;
uniform float uFill, uPxPerUnit, uSizeMul, uGlyphPx, uRoundPx, uMaxPx, uWakeR, uDigitFrac, uDigitK;
uniform vec3 uWakeO[${NW}];
uniform vec3 uWakeD[${NW}];
uniform float uWakeW[${NW}];
out vec3 vCol;
out float vGlyph;
out float vRound;
out float vDigit;
const float FLOW_RANGE = ${FLOW_RANGE.toFixed(3)};
void main(){
  float mode = aA.w;
  float ph = fract(uTime*uFlowSpeed*(0.7+0.6*aRnd.y)+aRnd.x);
  vec2 d0 = aFlow.xy*FLOW_RANGE, d1 = aFlow.zw*FLOW_RANGE;
  vec2 uv = aA.xy+(d0*(1.0-ph)*(1.0-2.0*ph)+d1*ph*(2.0*ph-1.0))*uFlowAmp;
  float life = mix(1.0, smoothstep(0.0,0.14,ph)*(1.0-smoothstep(0.86,1.0,ph)), min(1.0,uFlowAmp*4.0));

  vec2 uvF = uv;
  if(mode>3.5&&mode<5.5) uvF.x -= uFillShift*smoothstep(0.3,0.7,uRelief);
  vec3 dirF = normalize(vec3((2.0*uvF.x-1.0)*uAspect*uTp, (1.0-2.0*uvF.y)*uTp, -1.0));
  vec3 flatPos = mix(dirF*(uFlatDist/(-dirF.z)), dirF*mix(2.4,12.0,pow(clamp(aA.z/64.0,0.0,1.0),0.8)), uRelief);
  float cellF = 2.0*uTp/uGridH;

  vec3 dirW = vec3(0.0,0.0,-1.0);
  float cellW = cellF, azN = 0.0, loose = step(10.5,mode)*step(mode,11.5);
  if(loose>0.5){
    azN = abs(atan(aA.x,-aA.z))/3.14159;
    life = 1.0;
  } else if(mode<1.5||mode>3.5){
    float uu = (mode>3.5&&mode<5.5) ? uv.x-uFillShift : uv.x;
    float s = ((mode>0.5&&mode<1.5)||(mode>4.5&&mode<5.5)||(mode>7.5&&mode<8.5)||(mode>9.5&&mode<10.5)||mode>12.5) ? uPanoS-uu : uu;
    float az = (s-0.5)*uAzK;
    float vv = (mode>6.5&&mode<8.5) ? uv.y+uUnder : uv.y;
    bool low = vv>uVBreak;
    float el = low ? (uHorizonV-uVBreak)*uElK-(vv-uVBreak)*uElLow : (uHorizonV-vv)*uElK;
    float ce = cos(el);
    dirW = vec3(sin(az)*ce, sin(el), -cos(az)*ce);
    cellW = sqrt(uAzK/uGridW*max(ce,0.2)*(low ? uElLow : uElK)/uGridH);
    azN = abs(az>3.14159 ? az-6.28318 : az)/3.14159;
  } else {
    vec4 c = mode<2.5 ? uCapZ : uCapN;
    vec2 p = vec2((uv.x-c.x)*uAspect, uv.y-c.y);
    float th = length(p)/c.z*c.w;
    float phi = atan(p.y, p.x+1e-6);
    dirW = vec3(sin(th)*cos(phi), mode<2.5 ? cos(th) : -cos(th), sin(th)*sin(phi));
    cellW = c.w/c.z/uGridH;
    azN = 0.6;
  }
  float dm = clamp(uDepth*1.5-0.5*azN,0.0,1.0);
  dm = dm*dm*(3.0-2.0*dm);
  vec3 home = loose>0.5 ? aA.xyz : mix(flatPos, dirW*aA.z, dm);
  float ref = length(home);
  float sizeW = loose>0.5 ? aFlow.x*2.0 : mix(cellF, cellW, dm)*ref;
  vec3 q = home;
  vec4 hs = fract(sin(aRnd*vec4(127.1,311.7,74.7,269.5)+aRnd.yzwx*vec4(37.1,91.3,157.9,211.3))*43758.5453);
  float size = 1.0+0.22*sin(uTime*1.7+hs.y*60.0)*smoothstep(0.62,0.85,aCol.a);
  float digit = step(1.0-uDigitFrac,aRnd.w);

  vec3 acc = vec3(0.0);
  float fsum = 0.0, wk = 0.0;
  for(int i=0;i<${NW};i++){
    float w = uWakeW[i];
    if(w>0.001){
      vec3 rel = home-uWakeO[i];
      float along = dot(rel,uWakeD[i]);
      if(along>0.0){
        vec3 perp = rel-uWakeD[i]*along;
        float dist = length(perp);
        float k = max(along,0.3);
        float f = w*(1.0-smoothstep(0.0,uWakeR*k,dist));
        if(f>0.0){
          vec3 outw = perp/max(dist,1e-4);
          float lift = mix(0.05+0.3*hs.z*hs.z, 0.06+0.12*hs.z, digit);
          acc += ((uWakeO[i]-home)*lift+(outw*0.8*hs.x*hs.x+(hs.xyz-0.5)*0.5)*(uWakeR*k))*f;
          fsum += f;
          wk = max(wk,f);
        }
      }
    }
  }
  if(fsum>0.0) q += acc*(wk/fsum);

  vec3 relb = home-uBurstO;
  float alb = dot(relb,uBurstD);
  float ang = length(relb-uBurstD*alb)/max(abs(alb),0.5);
  float delay = clamp(ang*0.9,0.0,0.6)*step(0.0,alb)+0.6*step(alb,0.0)+aRnd.x*0.15;
  float bp = clamp(uBurst*1.75-delay,0.0,1.0);
  bp = bp*bp*(3.0-2.0*bp);
  if(bp>0.0){
    vec3 rv = normalize(hs.xyz*2.0-1.0+1e-4)*pow(hs.w,0.45);
    vec3 b = mix(q, uScatC+rv*uScatR, bp);
    b.y += sin(bp*3.14159)*(0.8+2.6*hs.z)*(0.3+0.07*ref);
    float a = bp*(1.0-bp)*4.0*(0.9+1.6*hs.x)+bp*uSpin;
    vec2 xz = b.xz-uScatC.xz;
    float ca = cos(a), sa = sin(a);
    b.xz = vec2(ca*xz.x-sa*xz.y, sa*xz.x+ca*xz.y)+uScatC.xz;
    b += bp*0.22*vec3(sin(uTime*0.31+hs.x*40.0), sin(uTime*0.27+hs.y*40.0), sin(uTime*0.23+hs.z*40.0));
    q = b;
    size *= 1.0+bp*(0.5+2.5*step(0.9,aRnd.w));
  }

  vec4 mv = uView*vec4(q,1.0);
  float depth = -mv.z;
  gl_Position = uProj*mv;
  float near = smoothstep(0.05,0.4,depth);
  float px = uFill*sizeW*uPxPerUnit/max(depth,0.06)*uSizeMul*size*life*near;
  float picture = (mode<0.5||(mode>3.5&&mode<4.5)||(mode>5.5&&mode<6.5)||(mode>11.5&&mode<12.5)) ? 1.0 : 0.0;
  float appear = (mode>11.5&&mode<12.5) ? max(dm,uRelief) : dm;
  float vis = (1.0-step(5.5,mode)*step(mode,6.5)*dm)*mix(1.0,appear,step(8.5,mode))*mix(1.0,picture,uRelief*(1.0-dm));
  float tall = digit*(1.0-loose);
  px *= mix(1.0,uDigitK,tall);
  px = mix(px, max(px*0.6, uGlyphPx*1.05*life*near), wk*tall)*vis;
  if(vis<0.004) gl_Position = vec4(2.0,2.0,2.0,1.0);
  float glyph = step(uGlyphPx*mix(1.0,3.0,loose*(1.0-digit)),px);
  gl_PointSize = min(px*mix(1.0,1.3,glyph),uMaxPx);
  vGlyph = glyph;
  vRound = step(uRoundPx,px);
  vDigit = floor(aCol.a*9.999);
  vec3 c = pow(aCol.rgb,vec3(0.85));
  c = mix(vec3(dot(c,vec3(0.2126,0.7152,0.0722))),c,1.12)*1.04;
  vCol = mix(c,c*1.2+0.05,glyph);
}`;

const FRAG = `#version 300 es
precision mediump float;
in vec3 vCol;
in float vGlyph;
in float vRound;
in float vDigit;
uniform sampler2D uAtlas;
out vec4 outColor;
void main(){
  if(vGlyph>0.5){
    float gx = (gl_PointCoord.x-0.5)*1.6+0.5;
    if(gx<0.0||gx>1.0) discard;
    if(texture(uAtlas, vec2((vDigit+gx)*0.1, gl_PointCoord.y)).r<0.5) discard;
  } else if(vRound>0.5){
    vec2 d = gl_PointCoord-0.5;
    if(dot(d,d)>0.25) discard;
  }
  outColor = vec4(vCol,1.0);
}`;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function makeAtlas() {
  const cw = 40, ch = 64, c = document.createElement('canvas');
  c.width = cw * 10; c.height = ch;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#fff';
  x.font = '600 58px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let d = 0; d < 10; d++) x.fillText(String(d), cw * d + cw / 2, ch / 2 + 3);
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

async function start(img) {
  const cloud = await build(img);
  await pause('Зажигаю точки…');

  let prog, U, vao, atlas, maxPoint;
  const light = () => {
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    U = {};
    for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const name = gl.getActiveUniform(prog, i).name;
      U[name.replace(/\[0\]$/, '')] = gl.getUniformLocation(prog, name);
    }
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const attrib = (loc, arr, type, norm) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, type, norm, 0, 0);
    };
    attrib(0, cloud.A, gl.FLOAT, false);
    attrib(1, cloud.F, gl.SHORT, true);
    attrib(2, cloud.C, gl.UNSIGNED_BYTE, true);
    attrib(3, cloud.R, gl.UNSIGNED_SHORT, true);
    cloud.A = cloud.F = cloud.C = cloud.R = null;
    atlas = makeAtlas();
    maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 1);
  };
  while (gl.isContextLost()) { dim(); await new Promise(r => canvas.addEventListener('webglcontextrestored', r, { once: true })); }
  light();
  lost = false;
  let entered = false;
  canvas.addEventListener('webglcontextrestored', () => build(img).then(pts => {
    if (gl.isContextLost()) { dim(); return; }
    Object.assign(cloud, pts);
    light();
    lost = false;
    if (entered) veil.hidden = true; else say(TITLE);
  }).catch(err => { console.error(err); say('Не получилось вернуть картину. Обновите страницу.'); }));

  const look = (pos, target) => { const d = sub(target, pos); return { pos, look: target, yaw: Math.atan2(-d[0], -d[2]), pitch: Math.asin(d[1] / len(d)) }; };
  const views = [
    { name: 'Картина целиком', flat: true, ...look([0, 0, 0], [0, 0, -10]) },
    { name: 'Середина долины', ...look([0, 0, 0], place(.5, .53, 30)) },
    { name: 'У кипариса', ...look(place(.36, .62, 4.6), place(.2, .25, 9)) },
    { name: 'Снаружи', pos: [0, 0, 0], look: [0, -26, -97], yaw: 0, pitch: -.26, dist: 150 },
  ];
  const HOME_VIEW = 1, HOME = views[HOME_VIEW];
  const hubAz = (cypAxis(.55) - .5) * AZ_K, HUB = [Math.sin(hubAz) * CYP_DIST, 4.2, -Math.cos(hubAz) * CYP_DIST];
  const orbitPose = a => look([HUB[0] + Math.sin(a) * 19, 3.8 + 1.6 * Math.sin(a * 2 + .6), HUB[2] + Math.cos(a) * 19], HUB);

  const cam = { pos: [0, 0, 0], yaw: 0, pitch: 0, dist: 0, distTo: null, vel: [0, 0, 0], glide: [0, 0], spin: [0, 0] };
  const basisOf = (yaw, pitch) => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    return { f: [-sy * cp, sp, -cy * cp], r: [cy, 0, -sy], u: [sy * sp, cp, cy * sp] };
  };
  const basis = () => basisOf(cam.yaw, cam.pitch);
  const eye = () => sub(cam.pos, mul(basis().f, cam.dist));
  const sway = { x: 0, y: 0, tx: 0, ty: 0 };
  const seen = () => {
    const B = basis(), reach = reduceMotion ? 0 : mix(mix(.35, .7, relief.v), .9, depth.v), sx = sway.x * reach, sy = sway.y * reach * .6;
    return { p: add(eye(), add(mul(B.r, sx), mul(B.u, sy))), B: basisOf(cam.yaw + sx / 26, cam.pitch - sy / 26) };
  };
  const eyeOf = pose => {
    const cp = Math.cos(pose.pitch);
    return sub(pose.pos, mul([-Math.sin(pose.yaw) * cp, Math.sin(pose.pitch), -Math.cos(pose.yaw) * cp], pose.dist || 0));
  };
  const ZOOM_MAX = 190;
  const zoomBy = d => {
    cam.dist -= d;
    if (cam.dist < 0) { cam.pos = add(cam.pos, mul(basis().f, -cam.dist)); cam.dist = 0; }
    if (cam.dist > ZOOM_MAX) cam.dist = ZOOM_MAX;
  };
  const depth = { v: reduceMotion ? 1 : 0, to: reduceMotion ? 1 : 0, dur: 6 };
  const relief = { v: 0, to: 0, dur: 2.5 };
  const turnOf = e => { const at = len(eye()); return e.pointerType !== 'mouse' && depth.v > .5 && at > SKY_FAR && cam.dist > at - SKY_FAR ? -1 : 1; };
  let tanHalf = TP, aspect = 1, pxPerUnit = 1, dpr = 1, resK = 1;
  const proj = new Float32Array(16), view = new Float32Array(16);
  const lens = () => {
    const open = smooth(depth.v);
    tanHalf = mix(TP * 1.1 * Math.max(1, ASPECT / aspect), Math.max(.6, .5 / aspect), open);
    const f = 1 / tanHalf, nf = 1 / (NEAR - FAR);
    proj.set([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (FAR + NEAR) * nf, -1, 0, 0, 2 * FAR * NEAR * nf, 0]);
    pxPerUnit = canvas.height / (2 * tanHalf);
  };
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 2) * resK;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    aspect = w / h;
    lens();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  const rayAt = (cx, cy) => {
    const r = canvas.getBoundingClientRect(), B = seen().B;
    const nx = ((cx - r.left) / r.width * 2 - 1) * tanHalf * aspect, ny = (1 - (cy - r.top) / r.height * 2) * tanHalf;
    const d = add(add(B.f, mul(B.r, nx)), mul(B.u, ny));
    return mul(d, 1 / len(d));
  };

  const ui = {
    burst: $('btn-burst'), auto: $('btn-auto'), full: $('btn-full'), hide: $('btn-hide'), voice: $('btn-voice'), music: $('btn-music'),
    view: $('view'), depth: $('depth'), psize: $('psize'), flow: $('flow'), zoom: $('zoom'), strip: $('zoom').parentElement,
    hint: $('hint'), telemetry: $('telemetry'), count: $('count'),
  };
  const state = { adapt: true, drawFrac: 1 };
  let mode = reduceMotion ? 'free' : 'tour', autoOn = !reduceMotion;
  let go = null, stepI = 0, stepT = 0, orbitA = 0, orbitRate = 0, lastInput = -1e9, now = 0;
  const STEPS = [{ k: 'hold', d: 2.2 }, { k: 'depth', to: 1, d: 6.5 }, { k: 'hold', d: 1.2 }];
  const burst = { v: reduceMotion ? 0 : 1, target: 0, dur: 6, o: [0, 0, 0], d: [0, 0, -1], t0: 0, wait: .8 };
  let introLeft = reduceMotion ? 0 : 7.4;

  const setDepth = (to, dur, own = false) => { depth.to = to; depth.dur = dur; depth.own = own; };
  const setBurst = (to, dur, o, d) => {
    if (to === 1 && burst.v < .02 && o) { burst.o = o.slice(); burst.d = d.slice(); }
    if (to === 1 && burst.target !== 1) burst.t0 = now;
    burst.target = to; burst.dur = dur; burst.wait = 0;
    ui.burst.textContent = to ? 'Собрать' : 'Рассыпать';
    ui.burst.setAttribute('aria-pressed', String(!!to));
  };
  const toggleBurst = dir => setBurst(burst.target > .5 ? 0 : 1, burst.target > .5 ? 4.6 : 3.2, eye(), dir || basis().f);
  const halt = () => { cam.vel = [0, 0, 0]; cam.glide = [0, 0]; cam.spin = [0, 0]; cam.distTo = null; };
  const goTo = (pose, then) => {
    const d = clamp(len(sub(eyeOf(pose), eye())) / (4 + 8 * depth.v) + 1.6, 2.4, 9);
    go = { from: { pos: cam.pos.slice(), yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist }, to: pose, t: 0, d, then };
    halt();
    mode = 'goto';
  };
  const visit = i => {
    const v = views[i];
    ui.view.value = String(i);
    if (v.flat) { relief.to = v.relief ? 1 : 0; relief.dur = 2.5; }
    setDepth(v.flat ? 0 : 1, 3);
    goTo(v, 'free');
  };
  const roam = document.createElement('option');
  roam.value = ''; roam.hidden = true; roam.disabled = true;
  const adrift = label => { roam.textContent = label; ui.view.value = ''; };
  const userInput = () => {
    lastInput = now;
    if (mode === 'tour' && depth.to < 1) setDepth(1, 3);
    if (ui.view.value !== '' || mode === 'orbit') adrift('Свободный полёт');
    if (mode === 'free') return;
    const coast = mode === 'orbit' ? [Math.cos(orbitA) * 19 * orbitRate, 0, -Math.sin(orbitA) * 19 * orbitRate] : [0, 0, 0];
    mode = 'free'; halt(); cam.vel = coast;
  };
  const circle = () => {
    const at = eye();
    orbitA = Math.atan2(at[0] - HUB[0], at[2] - HUB[2]);
    orbitRate = 0;
    adrift('Облёт кипариса');
    setDepth(1, 3);
    goTo(orbitPose(orbitA), 'orbit');
  };
  const setAuto = on => {
    autoOn = on;
    ui.auto.setAttribute('aria-pressed', String(on));
    if (on) circle(); else userInput();
  };

  ui.view.appendChild(roam);
  views.forEach((v, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = v.name; ui.view.appendChild(o); });
  ui.view.value = String(reduceMotion ? HOME_VIEW : 0);
  ui.auto.setAttribute('aria-pressed', String(autoOn));
  if (reduceMotion) { cam.yaw = HOME.yaw; cam.pitch = HOME.pitch; }
  ui.view.addEventListener('change', () => { lastInput = now; if (ui.view.value !== '') visit(Number(ui.view.value)); ui.view.blur(); });
  const onClick = (el, fn) => el.addEventListener('click', e => { fn(); if (e.detail) el.blur(); });
  onClick(ui.burst, () => { lastInput = now; toggleBurst(); });
  for (const el of [ui.psize, ui.flow]) el.addEventListener('input', () => { lastInput = now; });
  onClick(ui.auto, () => setAuto(!autoOn));
  const SOFT = .36, BRIEF = 30000;
  let direct = /^data:/.test(music.getAttribute('src') || '');
  let resume = false, tuneOn = false, tuneBack = false, awayAt = 0, stage = null, fader = null, glide = 0, fade = 0;
  const speak = () => {
    if (voice.ended) voice.currentTime = 0;
    const playing = voice.play();
    if (playing && playing.catch) playing.catch(() => {});
  };
  const told = () => !voice.paused && !voice.ended && !voice.error;
  const bed = () => (told() ? SOFT : 1);
  const mixTo = (to, secs, from) => {
    if (fader) {
      const at = stage.currentTime;
      fader.gain.cancelScheduledValues(from === undefined ? at + .005 : at);
      if (from !== undefined) fader.gain.setValueAtTime(from, at);
      fader.gain.setTargetAtTime(to, at + .01, secs / 3);
      return;
    }
    cancelAnimationFrame(glide);
    const base = from === undefined ? music.volume : from, began = performance.now();
    const step = at => {
      const part = clamp((at - began) / (secs * 1000), 0, 1);
      music.volume = clamp(base + (to - base) * part, 0, 1);
      if (part < 1) glide = requestAnimationFrame(step);
    };
    step(began);
  };
  const rouse = () => {
    if (!stage || !tuneOn || stage.state === 'running' || document.visibilityState === 'hidden') return;
    const waking = stage.resume();
    if (waking && waking.catch) waking.catch(() => {});
  };
  const lull = () => {
    if (!stage || stage.state !== 'running') return;
    const resting = stage.suspend();
    if (resting && resting.catch) resting.catch(() => {});
  };
  const wire = () => {
    const Stage = window.AudioContext || window.webkitAudioContext;
    if (stage || direct || !Stage) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (err) {}
    try {
      stage = new Stage();
      const gain = stage.createGain();
      gain.gain.value = 0;
      stage.createMediaElementSource(music).connect(gain);
      gain.connect(stage.destination);
      stage.addEventListener('statechange', () => { if (tuneOn && document.visibilityState !== 'hidden') rouse(); else lull(); });
      fader = gain;
    } catch (err) {
      fader = null;
      try { const shut = stage && stage.close && stage.close(); if (shut && shut.catch) shut.catch(() => {}); } catch (failed) {}
      stage = null;
      direct = true;
    }
  };
  const tuneLamp = () => ui.music.setAttribute('aria-pressed', String(tuneOn));
  const sing = on => {
    tuneOn = on;
    tuneLamp();
    if (!on) {
      if (!fader) { cancelAnimationFrame(glide); music.pause(); return; }
      mixTo(0, .3);
      clearTimeout(fade);
      fade = setTimeout(() => { fade = 0; if (!tuneOn) { music.pause(); lull(); } }, 360);
      return;
    }
    wire();
    rouse();
    mixTo(bed(), 1.6, music.paused ? 0 : undefined);
    const playing = music.play();
    if (playing && playing.catch) playing.catch(() => { if (music.paused) { tuneOn = false; tuneLamp(); lull(); } });
    if (music.paused) { tuneOn = false; tuneLamp(); lull(); }
  };
  onClick(ui.voice, () => { if (voice.paused) speak(); else voice.pause(); });
  onClick(ui.music, () => sing(!tuneOn));
  for (const type of ['play', 'pause', 'ended', 'error']) {
    voice.addEventListener(type, () => {
      const on = told();
      ui.voice.setAttribute('aria-pressed', String(on));
      if (tuneOn) mixTo(on ? SOFT : 1, on ? .9 : 2.4);
    });
  }
  music.addEventListener('pause', () => { if (tuneOn && !tuneBack && music.paused) { tuneOn = false; tuneLamp(); lull(); } });
  const heard = () => { if (!fade && !tuneOn && !music.paused && !ui.music.hidden && document.visibilityState !== 'hidden') sing(true); };
  music.addEventListener('play', heard);
  window.addEventListener('pointerdown', rouse, true);
  const relabel = () => {
    $('enter-voice').hidden = ui.voice.hidden;
    $('enter-music').textContent = ui.voice.hidden ? 'Войти' : ui.music.hidden ? 'Без звука' : 'Только музыка';
  };
  const voiceless = () => { ui.voice.hidden = true; relabel(); };
  const musicless = () => { tuneOn = false; tuneLamp(); ui.music.hidden = true; relabel(); lull(); };
  voice.addEventListener('error', voiceless);
  if (voice.error) voiceless();
  music.addEventListener('error', musicless);
  if (music.error || !music.getAttribute('src')) musicless();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      awayAt = Date.now();
      resume = resume || told();
      voice.pause();
      tuneBack = tuneBack || tuneOn;
      music.pause();
      lull();
      return;
    }
    const brief = Date.now() - awayAt < BRIEF, back = tuneBack;
    tuneBack = false;
    if (resume && brief && !voice.ended) speak();
    resume = false;
    if (back && brief) sing(true);
    else if (back) { tuneOn = false; tuneLamp(); }
    heard();
  });
  if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) ui.full.hidden = true;
  onClick(ui.full, () => {
    const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    if (p && p.catch) p.catch(() => { if (!document.fullscreenElement) ui.full.hidden = true; });
  });
  document.addEventListener('fullscreenchange', () => ui.full.setAttribute('aria-pressed', String(!!document.fullscreenElement)));
  ui.depth.addEventListener('input', () => { userInput(); setDepth(Number(ui.depth.value) / 100, .8, true); });
  ui.zoom.addEventListener('input', () => { userInput(); fadeHint(); cam.glide = [0, 0]; cam.distTo = ZOOM_MAX * Math.pow(Number(ui.zoom.value) / 100, 2); });
  ui.zoom.addEventListener('change', () => ui.zoom.blur());
  let grip = null;
  const gripTouch = e => grip && Array.from(e.changedTouches).find(t => t.identifier === grip.id);
  const zoomAt = () => 100 * Math.sqrt(clamp(cam.distTo === null ? cam.dist : cam.distTo, 0, ZOOM_MAX) / ZOOM_MAX);
  const zoomTo = v => {
    const was = ui.zoom.value;
    ui.zoom.value = String(clamp(v, 0, 100));
    if (ui.zoom.value !== was) ui.zoom.dispatchEvent(new Event('input'));
  };
  ui.strip.addEventListener('touchstart', e => {
    if (!e.cancelable) return;
    e.preventDefault();
    const t = e.changedTouches[0];
    if (!grip) grip = { id: t.identifier, y: t.clientY, y0: t.clientY, v: zoomAt(), step: Number(t.target.dataset && t.target.dataset.step) || 0 };
  }, { passive: false });
  ui.strip.addEventListener('touchmove', e => {
    const t = gripTouch(e);
    if (!t) return;
    grip.v = clamp(grip.v + (grip.y - t.clientY) / Math.max(ui.zoom.offsetWidth, ui.zoom.offsetHeight) * 100, 0, 100);
    grip.y = t.clientY;
    if (Math.abs(t.clientY - grip.y0) > 6) grip.step = 0;
    zoomTo(grip.v);
  });
  for (const type of ['touchend', 'touchcancel']) ui.strip.addEventListener(type, e => {
    if (!gripTouch(e)) return;
    if (type === 'touchend' && grip.step) zoomTo(zoomAt() + grip.step);
    grip = null;
  });
  ui.count.textContent = cloud.M.toLocaleString('ru-RU');
  const HINT = coarse
    ? 'Палец — осмотреться · два пальца — двигаться по локации · щипок — ближе и дальше'
    : 'Два пальца по тачпаду — двигаться по локации · щипок или ползунок — ближе и дальше · зажать и тянуть — осмотреться';
  ui.hint.textContent = HINT;
  let hintTimer = 0, hintUsed = false, tap = false, bareAt = 0;
  const hintFor = (ms, used = false) => { hintUsed = used; clearTimeout(hintTimer); hintTimer = setTimeout(() => ui.hint.classList.add('is-faded'), ms); };
  const showHint = () => { ui.hint.classList.remove('is-faded'); hintFor(8000); };
  function fadeHint() { if (!hud.classList.contains('is-hidden') && !(coarse && hintUsed)) hintFor(coarse ? 8000 : 2500, true); }
  hintFor(22000);
  function reveal() { if (tap && performance.now() - bareAt > 600) bare(false); }
  const bare = (on, quiet) => {
    hud.classList.toggle('is-hidden', on);
    hud.classList.toggle('is-quiet', on && !!quiet);
    canvas[on && !quiet ? 'addEventListener' : 'removeEventListener']('click', reveal);
    ui.hint.textContent = !on || quiet ? HINT : 'Коснитесь картины, чтобы вернуть кнопки';
    if (quiet) return;
    ui.hint.classList.remove('is-faded');
    hintFor(on ? 3200 : 8000);
  };
  const flipHud = quiet => bare(!hud.classList.contains('is-hidden'), quiet);
  onClick(ui.hide, () => { bareAt = performance.now(); flipHud(); });

  const keys = new Set();
  const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
  window.addEventListener('keydown', e => {
    if (!entered || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest('select,input,button,summary')) return;
    if (MOVE.includes(e.code)) { keys.add(e.code); if (!e.code.startsWith('Shift')) userInput(); e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'KeyR') { lastInput = now; visit(HOME_VIEW); if (burst.target > .5) toggleBurst(); }
    else if (e.code === 'KeyF') setAuto(!autoOn);
    else if (e.code === 'KeyH') flipHud(!coarse);
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  const wakeO = new Float32Array(NW * 3), wakeD = new Float32Array(NW * 3), wakeW = new Float32Array(NW);
  const wakeBorn = new Float64Array(NW).fill(-1e9);
  let wakeI = 0, wakeLast = { t: -1, x: 0, y: 0 };
  const addWake = (x, y, force) => {
    if (!force && (now - wakeLast.t < .075 || Math.hypot(x - wakeLast.x, y - wakeLast.y) < 3)) return;
    wakeLast = { t: now, x, y };
    const s = wakeI++ % NW;
    wakeO.set(seen().p, s * 3); wakeD.set(rayAt(x, y), s * 3); wakeBorn[s] = now;
  };

  const pointers = new Map();
  window.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || pointers.size) return;
    const box = canvas.getBoundingClientRect();
    sway.tx = clamp((e.clientX - box.left) / box.width * 2 - 1, -1, 1);
    sway.ty = clamp(1 - (e.clientY - box.top) / box.height * 2, -1, 1);
  });
  document.documentElement.addEventListener('pointerleave', () => { sway.tx = 0; sway.ty = 0; });
  let press = null, pinch = null, fling = [0, 0], flingAt = 0;
  const gather = (e, x, y, took) => {
    const fade = Math.exp((flingAt - e.timeStamp) / 80), part = 80 / took * (1 - Math.exp(-took / 80));
    fling = [fling[0] * fade + x * part, fling[1] * fade + y * part];
    flingAt = e.timeStamp;
  };
  canvas.addEventListener('pointerdown', e => {
    if (pointers.size === 1 && press && press.moved && press.t && performance.now() - press.t < 250) { cam.yaw = press.yaw; cam.pitch = press.pitch; }
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { press = null; }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    press = pointers.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, slop: e.pointerType === 'mouse' ? 6 : 10, turn: 1 } : null;
    pinch = null;
    fling = [0, 0];
    cam.spin = [0, 0];
    canvas.classList.add('is-dragging');
    fadeHint();
    if (e.pointerType !== 'mouse' && pointers.size === 1) addWake(e.clientX, e.clientY, true);
  });
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') addWake(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y, took = Math.max(1, e.timeStamp - p.t);
    p.x = e.clientX; p.y = e.clientY; p.t = e.timeStamp;
    if (pointers.size === 1) {
      if (press && !press.moved && !(e.timeStamp < press.wait) && Math.hypot(e.clientX - press.x, e.clientY - press.y) > press.slop) {
        press.moved = true; press.turn = turnOf(e); press.yaw = cam.yaw; press.pitch = cam.pitch;
      }
      if (press && press.moved) {
        userInput();
        const k = press.turn * 2 * tanHalf / canvas.clientHeight;
        cam.yaw += dx * k;
        cam.pitch = clamp(cam.pitch + dy * k, -1.5, 1.5);
        gather(e, dx * k, dy * k, took);
      }
      if (e.pointerType !== 'mouse') addWake(e.clientX, e.clientY);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch) {
        userInput(); fadeHint();
        const deep = Math.max(smooth(depth.v), relief.v) > .5;
        pinch.run += Math.hypot(mx - pinch.x, my - pinch.y);
        const wide = Math.abs(d - pinch.d0) > Math.max(10, pinch.run);
        if (wide && pinch.wide) pinch.zoom = true;
        pinch.wide = wide;
        if (pinch.zoom || !deep) magnify(clamp(d / pinch.d, .8, 1.25));
        const right = -(mx - pinch.x) * 2, ahead = pinch.zoom && deep ? 0 : (my - pinch.y) * 2;
        nudge(right, ahead);
        gather(e, right, ahead, took);
        pinch.d = d; pinch.x = mx; pinch.y = my;
      } else pinch = { d, x: mx, y: my, d0: d, run: 0, wide: false, zoom: false };
    }
  });
  const release = e => {
    if (!pointers.delete(e.pointerId)) return;
    const up = e.type === 'pointerup', touch = e.pointerType !== 'mouse';
    const live = up && touch && !reduceMotion && Math.min(depth.v, depth.to) > .5 && e.timeStamp - flingAt < 60;
    if (pointers.size === 1) {
      if (live && pinch && !pinch.zoom && Math.hypot(fling[0], fling[1]) > 24) nudge(fling[0] * 2.5, fling[1] * 2.5);
      const [left] = pointers.values();
      press = { x: left.x, y: left.y, t: 0, moved: false, slop: 24, turn: 1, wait: e.timeStamp + 150 };
      fling = [0, 0];
    }
    if (pointers.size === 0) {
      canvas.classList.remove('is-dragging');
      tap = !!press && !press.moved && up && performance.now() - press.t < 400;
      if (press && press.moved && live && Math.hypot(fling[0], fling[1]) > .08) cam.spin = [fling[0] / .08, fling[1] / .08];
      if (tap && touch && !hud.classList.contains('is-hidden')) showHint();
      if (touch && up && press && press.t && !press.moved && hud.classList.contains('is-hidden') && performance.now() - bareAt > 600) {
        bare(false);
        hud.classList.add('is-waking');
        setTimeout(() => hud.classList.remove('is-waking'), 400);
      }
      press = null;
    }
    pinch = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  let wheelAt = -1e9, wheelMuted = false, gestureAt = -1e9, squeeze = 1;
  const nudge = (right, ahead) => {
    const k = .012 * (1 + cam.dist / 40), cap = 700 * k;
    cam.distTo = null;
    cam.glide = [clamp(cam.glide[0] + right * k, -cap, cap), clamp(cam.glide[1] + ahead * k, -cap, cap)];
  };
  const magnify = s => {
    cam.distTo = null;
    zoomBy((cam.dist + 4 * mix(1, 2.6, depth.v)) * (1 - 1 / s));
  };
  const onWheel = e => {
    if (e.cancelable) e.preventDefault();
    let dx = e.deltaX, dy = e.deltaY;
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? canvas.clientHeight : 1;
    const fresh = e.timeStamp - wheelAt > 180 && !e.momentum;
    wheelAt = e.timeStamp;
    if (fresh) wheelMuted = false; else if (mode !== 'free') wheelMuted = true;
    if (wheelMuted) return;
    userInput(); fadeHint();
    if (e.ctrlKey || e.metaKey) {
      if (e.timeStamp - gestureAt > 300) magnify(Math.exp(-clamp(dy * unit, -10, 10) / 100));
      return;
    }
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    nudge(clamp(dx * unit, -240, 240), -clamp(dy * unit, -240, 240));
  };
  const onGesture = e => {
    e.preventDefault();
    gestureAt = e.timeStamp;
    const s = e.scale > 0 ? e.scale : 1;
    if (e.type === 'gesturechange' && !pointers.size) { userInput(); fadeHint(); magnify(clamp(s / squeeze, .8, 1.25)); }
    squeeze = e.type === 'gestureend' ? 1 : s;
  };
  for (const el of [canvas, hud]) {
    el.addEventListener('wheel', onWheel, { passive: false });
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(type, onGesture);
  }

  const ramp = (o, to, dt) => { const dir = Math.sign(to - o.v); if (dir) o.v = dir > 0 ? Math.min(to, o.v + dt / o.dur) : Math.max(to, o.v - dt / o.dur); };
  const update = dt => {
    if (introLeft > 0) introLeft -= dt;
    const follow = 1 - Math.exp(-dt * 4);
    if (coarse) { sway.tx = .6 * Math.sin(now * .23); sway.ty = .45 * Math.sin(now * .17 + 1.3); }
    sway.x += (sway.tx - sway.x) * follow; sway.y += (sway.ty - sway.y) * follow;
    if (mode === 'free') {
      const B = basis();
      const fw = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const st = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const up = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
      const turn = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
      const sp = mix(2.6, 10, depth.v) * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1);
      const acc = add(add(mul(B.f, fw), mul(B.r, st)), [0, up, 0]), al = len(acc);
      if (al > 0) cam.vel = add(cam.vel, mul(acc, sp * 4 * dt / al));
      const ease = Math.exp(-3 * dt);
      cam.yaw += (turn * 1.2 + cam.spin[0]) * dt;
      cam.pitch = clamp(cam.pitch + cam.spin[1] * dt, -1.5, 1.5);
      cam.spin = Math.hypot(cam.spin[0], cam.spin[1]) < .01 ? [0, 0] : [cam.spin[0] * ease, cam.spin[1] * ease];
      cam.vel = mul(cam.vel, Math.exp(-4 * dt));
      cam.pos = add(cam.pos, mul(cam.vel, dt));
      if (cam.distTo !== null) {
        cam.dist += (cam.distTo - cam.dist) * (1 - Math.exp(-dt * 6));
        if (Math.abs(cam.distTo - cam.dist) < .02) { cam.dist = cam.distTo; cam.distTo = null; }
      }
      const drain = 1 - Math.exp(-12 * dt), open = Math.max(smooth(depth.v), relief.v), lift = smooth(clamp((Math.abs(cam.pitch) - .2) / .35, 0, 1));
      const level = [B.f[0], B.f[1] * lift, B.f[2]], way = add(mul(B.u, 1 - open), mul(level, open / (len(level) || 1)));
      const side = cam.glide[0] * drain, ahead = cam.glide[1] * drain;
      cam.pos = add(cam.pos, mul(B.r, side));
      if (cam.dist > 0 && open > .5) zoomBy(ahead); else cam.pos = add(cam.pos, mul(way, ahead));
      cam.glide = [Math.abs(cam.glide[0]) < 1e-4 ? 0 : cam.glide[0] - side, Math.abs(cam.glide[1]) < 1e-4 ? 0 : cam.glide[1] - ahead];
      if (depth.v < .25) cam.pos[2] = Math.max(cam.pos[2], 1.5 - FLAT_DIST);
      const far = len(cam.pos);
      if (far > 150) cam.pos = mul(cam.pos, 150 / far);
      if (autoOn && now - lastInput > 25 && keys.size === 0 && pointers.size === 0) circle();
    } else if (mode === 'goto') {
      go.t += dt;
      const s = smooth(clamp(go.t / go.d, 0, 1));
      cam.pos = [0, 1, 2].map(i => go.from.pos[i] + (go.to.pos[i] - go.from.pos[i]) * s);
      cam.yaw = go.from.yaw + wrapPi(go.to.yaw - go.from.yaw) * s;
      cam.pitch = go.from.pitch + (go.to.pitch - go.from.pitch) * s;
      cam.dist = go.from.dist + ((go.to.dist || 0) - go.from.dist) * s;
      if (go.t >= go.d) {
        if (go.then === 'orbit') mode = 'orbit'; else { mode = 'free'; lastInput = now; }
      }
    } else if (mode === 'orbit') {
      orbitRate += (2 * Math.PI / 70 - orbitRate) * (1 - Math.exp(-dt * 1.5));
      orbitA += orbitRate * dt;
      const p = orbitPose(orbitA);
      cam.pos = p.pos; cam.yaw = p.yaw; cam.pitch = p.pitch; cam.dist = 0;
    } else if (introLeft <= 0) {
      stepT += dt;
      cam.dist = 0; cam.pos = [0, 0, 0]; cam.yaw = HOME.yaw * smooth(depth.v); cam.pitch = HOME.pitch * smooth(depth.v);
      if (stepT >= STEPS[stepI].d) {
        stepT = 0;
        if (++stepI >= STEPS.length) { stepI = 0; circle(); }
        else if (STEPS[stepI].k === 'depth') setDepth(STEPS[stepI].to, STEPS[stepI].d);
      }
    }
    if (burst.wait > 0) burst.wait -= dt;
    else ramp(burst, burst.target, dt);
    ramp(depth, depth.to, dt);
    ramp(relief, relief.to, dt);
    for (let i = 0; i < NW; i++) {
      const age = now - wakeBorn[i];
      wakeW[i] = age < .12 ? smooth(Math.max(0, age) / .12) : smooth(clamp(1 - (age - .12) / 1.5, 0, 1));
    }
  };

  const draw = () => {
    if (lost) return;
    lens();
    const { B, p } = seen(), open = depth.v;
    view.set([B.r[0], B.u[0], -B.f[0], 0, B.r[1], B.u[1], -B.f[1], 0, B.r[2], B.u[2], -B.f[2], 0,
      -(B.r[0] * p[0] + B.r[1] * p[1] + B.r[2] * p[2]), -(B.u[0] * p[0] + B.u[1] * p[1] + B.u[2] * p[2]), B.f[0] * p[0] + B.f[1] * p[1] + B.f[2] * p[2], 1]);
    const count = Math.max(1, Math.floor(cloud.M * state.drawFrac));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uView, false, view);
    gl.uniformMatrix4fv(U.uProj, false, proj);
    gl.uniform1f(U.uTime, now);
    gl.uniform1f(U.uAspect, ASPECT);
    gl.uniform1f(U.uTp, TP);
    gl.uniform1f(U.uFlatDist, FLAT_DIST);
    gl.uniform1f(U.uDepth, open);
    gl.uniform1f(U.uRelief, relief.v);
    gl.uniform1f(U.uFlowAmp, Number(ui.flow.value) / 100 * mix(1, .45, open));
    gl.uniform1f(U.uFlowSpeed, .14);
    gl.uniform1f(U.uPanoS, PANO_S);
    gl.uniform1f(U.uAzK, AZ_K);
    gl.uniform1f(U.uElK, EL_K);
    gl.uniform1f(U.uElLow, EL_LOW);
    gl.uniform1f(U.uHorizonV, HORIZON_V);
    gl.uniform1f(U.uVBreak, V_BREAK);
    gl.uniform1f(U.uFillShift, FILL_SHIFT);
    gl.uniform1f(U.uUnder, UNDER);
    gl.uniform1f(U.uGridW, cloud.W);
    gl.uniform1f(U.uGridH, cloud.H);
    gl.uniform4fv(U.uCapZ, CAP_Z);
    gl.uniform4fv(U.uCapN, CAP_N);
    gl.uniform1f(U.uBurst, burst.v);
    gl.uniform1f(U.uSpin, .55 * Math.sin((now - burst.t0) * .1));
    gl.uniform3fv(U.uBurstO, burst.o);
    gl.uniform3fv(U.uBurstD, burst.d);
    gl.uniform3f(U.uScatC, 0, mix(.6, 4, open), mix(-7.5, 0, open));
    gl.uniform3f(U.uScatR, mix(10, 58, open), mix(5.5, 34, open), mix(8.5, 58, open));
    gl.uniform1f(U.uFill, mix(.82, 1.2, open) * Number(ui.psize.value) / 100);
    gl.uniform1f(U.uPxPerUnit, pxPerUnit);
    gl.uniform1f(U.uSizeMul, Math.sqrt(cloud.M / count));
    gl.uniform1f(U.uGlyphPx, 4.6 * dpr);
    gl.uniform1f(U.uRoundPx, 2.6 * dpr);
    gl.uniform1f(U.uMaxPx, Math.min(maxPoint, 56 * dpr));
    gl.uniform1f(U.uWakeR, .11);
    gl.uniform1f(U.uDigitFrac, mix(.005, .1, open));
    gl.uniform1f(U.uDigitK, mix(11, 3.2, open));
    gl.uniform3fv(U.uWakeO, wakeO);
    gl.uniform3fv(U.uWakeD, wakeD);
    gl.uniform1fv(U.uWakeW, wakeW);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.uniform1i(U.uAtlas, 0);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.POINTS, 0, count);
  };

  const sign = x => ((x < 0 ? '−' : '+') + Math.abs(x).toFixed(1)).padStart(coarse ? 6 : 0);
  let last = performance.now() / 1000, frames = 0, span = 0, fps = 0, low = 0, high = 0, teleAt = 0, settle = 0, held = 0, calm = 0, cap = 0, framed = window !== window.top;
  const GOAL = 12;
  const levers = [
    { min: .35, pow: 1, room: .8, get: () => state.drawFrac, set: v => { state.drawFrac = v; } },
    { min: .5, pow: 2, room: 1, get: () => resK, set: v => { resK = v; resize(); } },
  ];
  const probe = new Uint8Array(4);
  const cost = () => {
    let ms = 1e9;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      if (i) draw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe);
      if (i) ms = Math.min(ms, performance.now() - t0);
    }
    return ms;
  };
  const fit = (up = false, goal = GOAL, ms = cost()) => {
    if (lost) return false;
    let moved = false;
    for (const l of up ? [levers[1], levers[0]] : levers) {
      const r = goal * (up ? l.room : 1) / Math.max(ms, .5), was = l.get(), to = clamp(was * Math.pow(r, 1 / l.pow), up || coarse ? l.min : Math.max(l.min, was * .8), 1);
      if (to === was || (up ? r < 1.07 : r > .93)) continue;
      l.set(to);
      const then = cost();
      if (!up && then > ms * (.6 + .4 * Math.pow(to / was, l.pow))) { l.set(was); draw(); }
      else { ms = then; moved = true; }
    }
    return moved;
  };
  const tune = rate => {
    if (settle) { settle--; return; }
    if (!state.adapt || lost) return;
    if (cap && rate > cap * 1.2) cap = 0;
    if (held) held = rate < calm * .75 ? 0 : held - 1;
    low = rate < (cap ? cap * .85 : 38) ? low + 1 : 0;
    high = rate > (cap ? cap * .93 : 56) ? high + 1 : Math.min(high, 0);
    const down = low >= 3 && !held && levers.some(l => l.get() > l.min);
    const up = !down && high >= 20 && !pointers.size && levers.some(l => l.get() < 1);
    if (!down && !up) return;
    const ms = cost();
    settle = 1;
    if (down && !cap && ms <= GOAL * 1.08) { cap = rate; low = high = 0; return; }
    const moved = fit(up, cap && !framed ? 600 / cap : coarse ? GOAL : 22, ms);
    if (up) high = moved ? 10 : -40;
    else { low = 0; high = coarse ? -100 : -8; if (!moved) { held = 240; calm = rate; } }
  };
  window.addEventListener('click', () => { framed = false; }, { once: true, capture: true });
  const frame = ms => {
    const t = ms / 1000, raw = t - last;
    if (lost || (coarse && raw < .0105 && !pointers.size)) {
      if (lost) last = t;
      requestAnimationFrame(frame);
      return;
    }
    last = t;
    const dt = clamp(raw, 0, .05);
    now += dt;
    update(dt);
    draw();
    if (raw < 1 && document.visibilityState === 'visible') {
      frames++; span += raw;
      if (span >= .5) { fps = frames / span; frames = 0; span = 0; tune(fps); }
    }
    if (t - teleAt > .25) {
      teleAt = t;
      const at = eye();
      ui.telemetry.textContent = 'x ' + sign(at[0]) + ' · y ' + sign(at[1]) + ' · z ' + sign(at[2]) + ' · ' + String(Math.round(fps)).padStart(coarse ? 3 : 0) + ' кадров/с';
      if (!depth.own || depth.v === depth.to) ui.depth.value = String(Math.round(depth.v * 100));
      if (document.activeElement !== ui.zoom && cam.distTo === null) ui.zoom.value = String(Math.round(100 * Math.sqrt(clamp(cam.dist, 0, ZOOM_MAX) / ZOOM_MAX)));
    }
    requestAnimationFrame(frame);
  };
  const advance = seconds => { for (let left = seconds; left > 0; left -= .04) { now += .04; update(.04); } draw(); };
  window.__starry = { cam, state, views, burst, depth, relief, eye, visit, goTo, setBurst, setDepth, toggleBurst, setAuto, circle, addWake, advance, tune, levers, fit, cost };
  draw();
  if (state.adapt && coarse) fit();
  draw();
  window.__starry.readyMs = Math.round(performance.now());
  await new Promise(resolve => {
    const go = sound => {
      if (entered) return;
      entered = true;
      gate.hidden = true;
      canvas.inert = hud.inert = false;
      try {
        if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
        if (sound) speak();
        if (!ui.music.hidden) sing(true);
      } catch (err) { console.error(err); }
      resolve();
    };
    $('enter-voice').addEventListener('click', () => go(true));
    $('enter-music').addEventListener('click', () => go(false));
    window.__starry.enter = go;
    window.__starry.sing = sing;
    window.__starry.mix = () => ({ on: tuneOn, wired: !!fader, state: stage ? stage.state : '', level: fader ? fader.gain.value : music.volume });
    window.__starry.rig = () => ({ stage, fader });
    if (!lost) say(TITLE);
    gate.hidden = false;
  });
  if (!lost) veil.hidden = true;
  ui.hint.classList.remove('is-faded');
  hintFor(22000);
  last = performance.now() / 1000;
  if (coarse && navigator.wakeLock) {
    let wake = null, asking = false, restAt = 0;
    const awake = () => {
      clearTimeout(restAt);
      restAt = setTimeout(() => { if (wake) wake.release().catch(() => {}); }, 300000);
      if (wake || asking || document.visibilityState !== 'visible') return;
      asking = true;
      Promise.resolve().then(() => navigator.wakeLock.request('screen')).then(w => {
        wake = w;
        w.addEventListener('release', () => { if (wake === w) wake = null; });
      }, () => {}).then(() => { asking = false; });
    };
    document.addEventListener('visibilitychange', awake);
    window.addEventListener('pointerdown', awake, true);
    awake();
  }
  requestAnimationFrame(frame);
}

const img = new Image();
img.decoding = 'async';
img.onload = () => {
  voice.preload = 'auto';
  start(img).catch(err => { console.error(err); say('Не получилось собрать картину. Обновите страницу или откройте её в другом браузере.'); veil.hidden = false; });
};
img.onerror = () => say('Не удалось загрузить репродукцию картины.');
img.src = IMG_SRC;
})();
