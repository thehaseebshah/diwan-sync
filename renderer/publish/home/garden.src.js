/**
 * The garden on the Site's Home page: ADR 0025. A walled garden with a canal down its middle,
 * drawn with WebGL2 and nothing else, so it stays one small file the Site serves itself.
 *
 * Every Published Note is a plant. The twelve most recently tended stand in pots along the
 * water, and scrolling walks the canal past them; each one grows as its words come up the
 * page. At the end the view rises over the whole garden, where every folder is a bed.
 *
 * The page's words are never drawn here. They are the HTML the page already has, and this
 * only moves a camera behind them. Without WebGL2, with reduced motion, or with scripts off,
 * the page is whole without it: see home.ts.
 *
 * Built into garden.gen.ts by scripts/build-home.mjs. Edit this file, not that one.
 */
(() => {
  "use strict";
  const doc = document;
  const root = doc.documentElement;
  const mq = (q) => window.matchMedia(q);
  // The page's layout for the garden is switched on in CSS by this same question, so a
  // browser that can't answer it keeps the plain page, and this must not draw behind it.
  if (!mq("(scripting: enabled)").matches) return;
  const dataEl = doc.getElementById("garden");
  const walk = doc.querySelector(".walk");
  if (!dataEl) return;
  const flat = () => root.classList.add("g-flat");
  // Two choices are kept between visits, in the visitor's own browser and nowhere else: night or day, and sound.
  const store = {
    get(key) {
      try {
        return localStorage.getItem(`garden-${key}`);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(`garden-${key}`, value);
      } catch {
        // A browser that won't keep it just forgets, which is fine.
      }
    },
  };
  // Which sky the garden is under. Three things can say, and the first that does is heard:
  // the visitor's own switch, the Site's setting for a default theme, and the visitor's clock.
  // (With no script the page follows the device's theme, as every other page of the Site does.)
  const siteTheme = root.dataset.theme || "";
  let chosen = store.get("hour");
  /** Night or day by the clock, and how far through it: no place is known, so night falls at seven and lifts at half past five. */
  const byClock = () => {
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
    if (h >= 5.5 && h < 19) return { theme: "light", at: h < 9 ? (h - 5.5) / 3.5 : h > 16.5 ? (19 - h) / 2.5 : 1 };
    return { theme: "dark", at: h >= 19 ? Math.max(0, 1 - (h - 19) / 1.5) : h > 3.5 ? (h - 3.5) / 2 : 0 };
  };
  // `at` below zero means no hour is given, and the walk crosses the whole of the night or the day, as it did before.
  const sky = () => (chosen === "night" || chosen === "day" ? { theme: chosen === "night" ? "dark" : "light", at: -1 } : siteTheme ? { theme: siteTheme, at: -1 } : byClock());
  let skyNow = sky();
  root.dataset.theme = skyNow.theme;

  /* ---------- Small maths ---------- */

  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const UP = [0, 1, 0];
  /** A unit vector square to `d`, as near to `want` as it can be. */
  const square = (d, want) => {
    const w = sub(want, mul(d, dot(want, d)));
    return Math.hypot(w[0], w[1], w[2]) < 1e-4 ? norm(cross(d, [0.3, 0.1, 0.9])) : norm(w);
  };
  /** The same garden for the same Notes, on every visit. */
  const seeded = (text) => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    let a = h >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const perspective = (fovy, aspect, near, far, shift) => {
    const f = 1 / Math.tan(fovy / 2);
    const m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[9] = shift;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  };
  const lookAt = (eye, at) => {
    const z = norm(sub(eye, at));
    const x = norm(cross(UP, z));
    const y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  };
  const mat = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  };
  const invert = (m) => {
    const o = new Float32Array(16);
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7], a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d;
    o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d;
    o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d;
    o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d;
    o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d;
    o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d;
    o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d;
    o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d;
    o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
    return o;
  };

  /* ---------- The lie of the land ---------- */

  // A Site with nothing published yet still has its garden, with nothing planted.
  const stationEls = walk ? [...walk.children] : [];
  const STATIONS = Math.min(stationEls.length, 12);
  const Z0 = -6; // the first pot
  const STEP = 7; // from one pot to the next
  const POT_X = 2.75;
  const Z_END = Z0 - Math.max(STATIONS - 1, 0) * STEP - 8; // where the walk opens into the beds
  const HALF = 19; // half the width of the square of beds
  const ZC = Z_END - HALF; // its middle, where the pool is
  const Z_PAV = ZC - HALF - 9; // the pavilion at the far end
  const sideOf = (i) => (i % 2 === 0 ? -1 : 1);

  /** [address, title, folder, day tended, length] for every Note in the garden. */
  let notes = [];
  try {
    notes = JSON.parse(dataEl.textContent || "[]");
  } catch {
    notes = [];
  }
  const folderEls = [...doc.querySelectorAll("aside li")];
  const today = Math.floor(Date.now() / 86400000);
  // The season, by the visitor's date and the northern calendar, which is the Owner's: 0 spring, 1 summer, 2 autumn, 3 winter.
  const SEASON = [3, 3, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3][new Date().getMonth()];
  // What each does: what falls and how much of it, the lawn, how thick the mist lies, the light, and how freely things flower.
  const YEAR = [
    { fall: [1, 0.78, 0.85], much: 1.6, lawn: [0.09, 0.3, 0.07, 0.5], mist: 1, light: [1, 1, 1], flower: 1.25 },
    { fall: [1, 0.95, 0.9], much: 0.4, lawn: [0.07, 0.2, 0.06, 0], mist: 0.8, light: [1.06, 1.02, 0.94], flower: 1 },
    { fall: [0.86, 0.42, 0.1], much: 1.7, lawn: [0.2, 0.22, 0.07, 0.45], mist: 1.25, light: [1.05, 0.98, 0.9], flower: 0.75 },
    { fall: [1, 1, 1], much: 0, lawn: [0.42, 0.5, 0.48, 0.4], mist: 1.9, light: [0.92, 0.97, 1.06], flower: 0.5 },
  ][SEASON];

  /** Where each folder's bed lies: four quarters round the pool, split again as folders need. */
  const beds = [];
  {
    const count = Math.min(folderEls.length, 16);
    const lo = 4.4;
    const hi = HALF - 2.8;
    for (let q = 0; q < 4; q++) {
      const mine = [];
      for (let i = q; i < count; i += 4) mine.push(i);
      if (mine.length === 0) continue;
      const cols = mine.length > 1 ? 2 : 1;
      const rows = Math.ceil(mine.length / cols);
      const sx = q % 2 === 0 ? -1 : 1;
      const sz = q < 2 ? 1 : -1;
      mine.forEach((folder, k) => {
        const cw = (hi - lo) / cols;
        const ch = (hi - lo) / rows;
        const cx = lo + cw * ((k % cols) + 0.5);
        const cz = lo + ch * (Math.floor(k / cols) + 0.5);
        beds[folder] = { x: sx * cx, z: ZC + sz * cz, hx: cw / 2 - 0.7, hz: ch / 2 - 0.7 };
      });
    }
  }

  /* ---------- Plants ---------- */

  const LEAF = 0, STEM = 1, PETAL = 2, TRUNK = 3, DISC = 4, SPINDLE = 5;
  const FLOATS = 17;

  class Blades {
    constructor() {
      this.f = new Float32Array(4096 * FLOATS);
      this.c = new Uint8Array(4096 * 4);
      this.n = 0;
    }
    /** One leaf, stem or petal: where it starts, the way it runs, the way it faces, and when in its plant's growth it comes. */
    add(p, d, n, half, bend, kind, sway, birth, plant, glow, shade, col) {
      if ((this.n + 1) * FLOATS > this.f.length) {
        const f = new Float32Array(this.f.length * 2);
        f.set(this.f);
        this.f = f;
        const c = new Uint8Array(this.c.length * 2);
        c.set(this.c);
        this.c = c;
      }
      const o = this.n * FLOATS;
      const f = this.f;
      f[o] = p[0]; f[o + 1] = p[1]; f[o + 2] = p[2];
      f[o + 3] = d[0]; f[o + 4] = d[1]; f[o + 5] = d[2];
      f[o + 6] = n[0]; f[o + 7] = n[1]; f[o + 8] = n[2];
      f[o + 9] = half; f[o + 10] = bend; f[o + 11] = kind; f[o + 12] = sway;
      f[o + 13] = birth; f[o + 14] = plant; f[o + 15] = glow; f[o + 16] = shade;
      const k = this.n * 4;
      this.c[k] = clamp(col[0], 0, 1) * 255;
      this.c[k + 1] = clamp(col[1], 0, 1) * 255;
      this.c[k + 2] = clamp(col[2], 0, 1) * 255;
      this.c[k + 3] = 255;
      this.n++;
    }
  }

  // His green, #50cd2d, is new growth. Older leaves are deeper.
  const FRESH = [0.31, 0.8, 0.18];
  const DEEP = [0.1, 0.33, 0.12];
  const FLOWERS = [
    [0.99, 0.95, 0.84],
    [0.98, 0.5, 0.36],
    [1, 0.74, 0.3],
    [0.96, 0.5, 0.62],
    [0.62, 0.8, 0.99],
    [0.93, 0.24, 0.17],
  ];
  const FRUIT = [[0.92, 0.3, 0.16], [1, 0.62, 0.16], [0.96, 0.8, 0.3]];
  const tint = (c, r, by) => [c[0] + (r() - 0.5) * by, c[1] + (r() - 0.5) * by, c[2] + (r() - 0.5) * by];

  /** What every species needs: where it stands, how big, how lately tended, and which plant it is. */
  const plantOf = (B, r, at, size, bloom, plant, flower, lush, bud, fresh, turns) => {
    // In autumn the plants that drop their leaves turn first.
    const green = () => tint(lerp3(lerp3(DEEP, FRESH, 0.25 + bloom * 0.6 * r()), [0.78, 0.46, 0.12], SEASON === 2 && turns ? 0.25 + r() * 0.45 : 0), r, 0.06);
    const ring = (axis, a) => {
      const u = square(axis, [1, 0, 0]);
      const v = cross(axis, u);
      return add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
    };
    const leaf = (p, d, len, half, bend, birth, sway, col, glow = 0, kind = LEAF, face = UP) => B.add(p, mul(d, len), square(d, face), half, bend, kind, sway, birth, plant, glow, 0.6 + r() * 0.4, col);
    /** A stem as a few straight pieces. Gives back the joints, to hang leaves and flowers on. */
    const stem = (p, d, len, pieces, half, birth, span, lean, col) => {
      const joints = [p];
      for (let k = 0; k < pieces; k++) {
        d = norm(add(d, add(mul(lean, 1 / pieces), [(r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.16])));
        B.add(p, mul(d, len / pieces), UP, half * (1 - (0.5 * k) / pieces), 0, STEM, 0.25 + (k / pieces) * 0.9, birth + (span * k) / pieces, plant, 0, 0.8, col);
        p = add(p, mul(d, len / pieces));
        joints.push(p);
      }
      joints.dir = d;
      return joints;
    };
    const petals = (p, axis, n, len, half, open, bend, birth, col, glow) => {
      // A Note new to the Site hasn't opened yet: three petals closed over each other. One lately tended glows.
      if (bud) {
        n = 3;
        len *= 0.6;
        open = 0.15;
        bend = 0.12;
      }
      if (fresh) glow = 0.75;
      const start = r() * TAU;
      for (let i = 0; i < n; i++) {
        const out = ring(axis, start + (i / n) * TAU);
        const d = norm(add(mul(axis, 1 - open), mul(out, open)));
        B.add(p, mul(d, len), norm(sub(mul(axis, open), mul(out, 1 - open))), half, bend, PETAL, 1.2, birth + r() * 0.05, plant, glow, 0.85 + r() * 0.15, tint(col, r, 0.08));
      }
    };
    return { B, r, at, s: size, bloom, plant, flower, lush, green, ring, leaf, stem, petals, more: (n) => Math.round(n * lush) };
  };

  const SPECIES = [
    // A lily: long leaves from the ground, and a few tall stems with a flower each.
    (c) => {
      const { r, s, at } = c;
      const n = c.more(9 + Math.floor(r() * 4));
      for (let i = 0; i < n; i++) {
        const out = c.ring(UP, (i / n) * TAU + r());
        c.leaf(at, norm(add(mul(out, 0.75), [0, 0.55 + r() * 0.7, 0])), s * (0.45 + r() * 0.45), s * 0.05, -(0.3 + r() * 0.35), r() * 0.25, 0.5, c.green());
      }
      const stems = c.more(1 + Math.round(c.bloom * 2 + r()));
      for (let j = 0; j < stems; j++) {
        const out = c.ring(UP, r() * TAU);
        const top = c.stem(at, norm(add(UP, mul(out, 0.12))), s * (0.75 + r() * 0.55), 4, s * 0.013, 0.12, 0.5, mul(out, 0.22), c.green());
        c.petals(top[4], top.dir, 6, s * 0.25, s * 0.085, 0.62, -0.45, 0.68 + r() * 0.1, c.flower, 0.22);
        c.petals(top[4], top.dir, 3, s * 0.16, s * 0.05, 0.3, -0.2, 0.78, lerp3(c.flower, [1, 0.85, 0.4], 0.5), 0.3);
        berry(c, top[4], s * 0.026, [1, 0.8, 0.3], 0.5, 0.9);
      }
    },
    // A rose: woody branches, small leaves, flowers at the tips of the newest wood.
    (c) => {
      const { r, s, at } = c;
      const mains = c.more(3 + Math.floor(r() * 2));
      for (let m = 0; m < mains; m++) {
        const out = c.ring(UP, (m / mains) * TAU + r() * 0.6);
        const main = c.stem(at, norm(add(UP, mul(out, 0.45))), s * 0.55, 3, s * 0.022, 0.02, 0.3, mul(out, 0.3), [0.2, 0.22, 0.1]);
        for (let k = 1; k <= 3; k++) {
          const side = c.ring(main.dir, r() * TAU);
          c.leaf(main[k], norm(add(side, [0, 0.3, 0])), s * 0.15, s * 0.045, -0.2, 0.25 + k * 0.05, 0.8, c.green());
        }
        const twigs = 2 + Math.floor(r() * 2);
        for (let t = 0; t < twigs; t++) {
          const way = c.ring(main.dir, (t / twigs) * TAU + r());
          const twig = c.stem(main[3], norm(add(main.dir, mul(way, 0.8))), s * 0.38, 3, s * 0.012, 0.35, 0.25, [0, 0.12, 0], c.green());
          for (let k = 1; k <= 3; k++) {
            for (let e = 0; e < 2; e++) {
              const side = c.ring(twig.dir, r() * TAU);
              c.leaf(twig[k], norm(add(side, mul(twig.dir, 0.4))), s * 0.14, s * 0.045, -0.25, 0.45 + k * 0.05, 1, c.green());
            }
          }
          if (r() < 0.25 + c.bloom * 0.75) {
            c.petals(twig[3], twig.dir, 7, s * 0.13, s * 0.07, 0.8, 0.25, 0.72, c.flower, 0.18);
            c.petals(twig[3], twig.dir, 5, s * 0.1, s * 0.055, 0.45, 0.35, 0.8, c.flower, 0.24);
          }
        }
      }
    },
    // A spire: broad leaves low down, and tall spikes that open from the bottom up.
    (c) => {
      const { r, s, at } = c;
      for (let i = 0; i < 7; i++) {
        const out = c.ring(UP, (i / 7) * TAU + r() * 0.4);
        c.leaf(at, norm(add(out, [0, 0.5 + r() * 0.4, 0])), s * (0.32 + r() * 0.2), s * 0.085, -0.35, r() * 0.2, 0.5, c.green());
      }
      const spikes = c.more(1 + Math.round(c.bloom * 2 + r() * 0.8));
      for (let j = 0; j < spikes; j++) {
        const out = c.ring(UP, r() * TAU);
        const top = c.stem(at, norm(add(UP, mul(out, 0.1))), s * (1 + r() * 0.6), 5, s * 0.014, 0.1, 0.45, mul(out, 0.12), c.green());
        const florets = 9 + Math.round(c.bloom * 9);
        for (let q = 0; q < florets; q++) {
          const h = 0.34 + (0.66 * q) / florets;
          const k = Math.min(Math.floor(h * 5), 4);
          const p = lerp3(top[k], top[k + 1], h * 5 - k);
          const way = c.ring(UP, q * 2.4);
          const small = 1 - (0.55 * q) / florets;
          for (let e = -1; e <= 1; e += 2) {
            const d = norm(add(add(mul(way, 0.9), [0, 0.3, 0]), mul(cross(way, UP), e * 0.35)));
            c.B.add(p, mul(d, s * 0.11 * small), square(d, UP), s * 0.044 * small, 0.3, PETAL, 1 + h, 0.42 + 0.5 * (q / florets), c.plant, 0.2, 0.9, tint(lerp3(c.flower, [1, 1, 1], (q / florets) * 0.45), r, 0.06));
          }
        }
      }
    },
    // A fern: arching fronds, a leaflet on each side all the way along.
    (c) => {
      const { r, s, at } = c;
      const fronds = c.more(7 + Math.floor(r() * 3));
      for (let i = 0; i < fronds; i++) {
        const out = c.ring(UP, (i / fronds) * TAU + r() * 0.5);
        const col = c.green();
        const rib = c.stem(at, norm(add(UP, mul(out, 0.5))), s * (0.9 + r() * 0.5), 6, s * 0.01, r() * 0.12, 0.55, add(mul(out, 0.75), [0, -0.85, 0]), col);
        for (let k = 1; k <= 6; k++) {
          const along = norm(sub(rib[k], rib[k - 1]));
          const across = norm(cross(along, UP));
          const len = s * 0.25 * Math.pow(Math.sin((Math.PI * (k + 0.4)) / 7.2), 0.8);
          for (let e = -1; e <= 1; e += 2) c.B.add(rib[k], mul(norm(add(mul(across, e), mul(along, 0.45))), len), square(along, UP), len * 0.21, -0.2, LEAF, 0.6 + k * 0.2, 0.2 + k * 0.1, c.plant, k === 6 ? c.bloom * 0.5 : 0, 0.7 + r() * 0.3, k === 6 ? lerp3(col, FRESH, c.bloom) : col);
        }
        if (c.bloom > 0.3) berry(c, rib[6], s * 0.018, FRESH, 1.2, 0.95);
      }
    },
    // A small fruit tree: a trunk, a round head of leaves, and fruit when lately tended.
    (c) => {
      const { r, s, at } = c;
      const bark = [0.24, 0.17, 0.12];
      const trunk = c.stem(at, UP, s * 0.75, 3, s * 0.045, 0, 0.3, [(r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2], bark);
      c.B.f[(c.B.n - 3) * FLOATS + 11] = c.B.f[(c.B.n - 2) * FLOATS + 11] = c.B.f[(c.B.n - 1) * FLOATS + 11] = TRUNK;
      const boughs = c.more(5 + Math.floor(r() * 2));
      for (let b = 0; b < boughs; b++) {
        const out = c.ring(UP, (b / boughs) * TAU + r() * 0.5);
        const bough = c.stem(trunk[2 + (b % 2)], norm(add(mul(out, 0.9), [0, 0.5 + r() * 0.5, 0])), s * (0.5 + r() * 0.25), 3, s * 0.016, 0.3, 0.25, [0, 0.25, 0], bark);
        for (let k = 1; k <= 3; k++) {
          for (let e = 0; e < 5; e++) {
            const way = norm([r() - 0.5, r() - 0.2, r() - 0.5]);
            c.leaf(add(bough[k], mul(way, s * 0.05)), way, s * (0.13 + r() * 0.06), s * 0.05, -0.15, 0.5 + k * 0.06 + r() * 0.1, 1, c.green());
          }
          if (r() < c.bloom * 0.6) berry(c, add(bough[k], [0, -s * 0.07, 0]), s * 0.055, tint(FRUIT[c.plant % 3], r, 0.1), 0.25, 0.85);
        }
      }
    },
    // A clump of poppies: wiry stems of every height, each with one open flower.
    (c) => {
      const { r, s, at } = c;
      for (let i = 0; i < 9; i++) {
        const out = c.ring(UP, (i / 9) * TAU + r());
        c.leaf(at, norm(add(out, [0, 0.4 + r() * 0.5, 0])), s * (0.22 + r() * 0.18), s * 0.04, -0.4, r() * 0.2, 0.5, c.green());
      }
      const stems = c.more(3 + Math.round(c.bloom * 4 + r()));
      for (let j = 0; j < stems; j++) {
        const out = c.ring(UP, r() * TAU);
        const top = c.stem(add(at, mul(out, s * 0.05)), norm(add(UP, mul(out, 0.25))), s * (0.45 + r() * 0.7), 4, s * 0.009, 0.1 + r() * 0.1, 0.45, mul(out, 0.3 * (r() - 0.3)), c.green());
        if (r() < 0.3 + c.bloom * 0.7) {
          c.petals(top[4], top.dir, 5, s * 0.15, s * 0.1, 0.86, 0.3, 0.7 + r() * 0.1, c.flower, 0.2);
          berry(c, add(top[4], mul(top.dir, s * 0.015)), s * 0.024, [0.16, 0.13, 0.08], 0, 0.9);
        } else berry(c, top[4], s * 0.026, c.green(), 0, 0.7);
      }
    },
  ];
  function berry(c, p, half, col, glow, birth) {
    c.B.add(p, [0, half, 0], UP, half, 0, DISC, 1, birth, c.plant, glow, 1, col);
  }

  /** A cypress: a dark spindle for the mass of it, and fine sprays standing off it to catch the light. */
  const cypress = (B, x, z, r, sprays) => {
    const h = 8.5 + r() * 2.5;
    const wide = 0.8 + r() * 0.25;
    B.add([x, 0, z], [0, 0.6, 0], UP, 0.11, 0, TRUNK, 0, 0, -1, 0, 0.7, [0.2, 0.15, 0.11]);
    B.add([x, 0.35, z], [0, h, 0], UP, wide * 0.8, 0, SPINDLE, 0.3, 0, -1, 0, 0.42, [0.04, 0.115, 0.07]);
    for (let i = 0; i < sprays; i++) {
      const t = Math.pow(r(), 0.85);
      const a = r() * TAU;
      const out = [Math.cos(a), 0, Math.sin(a)];
      const rad = wide * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.5)), 0.85) * (1 - 0.15 * t) * (0.6 + r() * 0.45);
      const tip = r() < 0.12;
      B.add([x + out[0] * rad, 0.35 + t * h, z + out[2] * rad], mul(norm(add(UP, mul(out, 0.18 + r() * 0.2))), (0.55 + r() * 0.6) * (1 - 0.3 * t)), out, 0.045 + r() * 0.035, -0.12, LEAF, 0.2 + t * 0.7, 0, -1, 0, 0.35 + r() * 0.65, tint(tip ? [0.1, 0.3, 0.13] : [0.05, 0.17, 0.09], r, 0.03));
    }
  };

  /* ---------- Things made of solid faces: pots, lamps, the pavilion ---------- */

  class Solid {
    constructor() {
      this.v = [];
    }
    tri(a, b, c, col, m = 0, ua = [0, 0], ub = [0, 0], uc = [0, 0]) {
      const n = norm(cross(sub(b, a), sub(c, a)));
      this.v.push(...a, ...n, ...col, ...ua, m, ...b, ...n, ...col, ...ub, m, ...c, ...n, ...col, ...uc, m);
    }
    quad(a, b, c, d, col, m = 0) {
      this.tri(a, b, c, col, m, [0, 0], [1, 0], [1, 1]);
      this.tri(a, c, d, col, m, [0, 0], [1, 1], [0, 1]);
    }
    box(x, y, z, sx, sy, sz, col, front = 0) {
      const a = [x - sx, y, z + sz], b = [x + sx, y, z + sz], c = [x + sx, y + sy, z + sz], d = [x - sx, y + sy, z + sz];
      const e = [x - sx, y, z - sz], f = [x + sx, y, z - sz], g = [x + sx, y + sy, z - sz], h = [x - sx, y + sy, z - sz];
      this.quad(a, b, c, d, col, front);
      this.quad(f, e, h, g, col);
      this.quad(b, f, g, c, col);
      this.quad(e, a, d, h, col);
      this.quad(d, c, g, h, col);
    }
    /** A shape turned on a wheel: [radius, height] pairs from the bottom up. */
    lathe(x, y, z, shape, col, around = 14) {
      for (let i = 0; i < around; i++) {
        const a0 = (i / around) * TAU, a1 = ((i + 1) / around) * TAU;
        for (let k = 0; k < shape.length - 1; k++) {
          const [r0, h0] = shape[k], [r1, h1] = shape[k + 1];
          const p = (r, h, a) => [x + Math.cos(a) * r, y + h, z - Math.sin(a) * r];
          const tone = typeof col === "function" ? col(k) : col;
          if (r0 > 0) this.tri(p(r0, h0, a0), p(r0, h0, a1), p(r1, h1, a1), tone);
          if (r1 > 0) this.tri(p(r0, h0, a0), p(r1, h1, a1), p(r1, h1, a0), tone);
        }
      }
    }
  }
  const POT = [[0.27, 0], [0.31, 0.04], [0.42, 0.5], [0.47, 0.55], [0.47, 0.62], [0.4, 0.62], [0.38, 0.56], [0, 0.56]];
  const CLAY = [0.64, 0.34, 0.22];
  const SOIL = [0.13, 0.09, 0.07];
  const MARBLE = [0.8, 0.78, 0.74];
  const pot = (S, x, z, k) => S.lathe(x, 0, z, POT.map(([r, h]) => [r * k, h * k]), (i) => (i >= 6 ? SOIL : CLAY));

  /* ---------- Shaders ---------- */

  const COMMON = /* glsl */ `
    uniform vec3 uCam; uniform float uT;
    uniform vec3 uSun, uSunCol, uAmb, uZen, uHor, uGlow, uFogCol, uDisc;
    uniform vec3 uWater;
    uniform vec3 uMoon;  // cosine of its phase, which side is lit, how much of it is
    uniform vec2 uMist;  // how thick at the ground, how fast it thins with height
    uniform vec3 uOrb;   // where the moon or the sun hangs, which by first light is not where the light comes from
    uniform float uDawn; // how much of the horizon is alight
    uniform float uRain; // how hard it is raining
    uniform float uSnow; // in winter what falls is snow
    uniform vec4 uSeason; // what the season does to a lawn: a colour, and how much of it
    uniform vec4 uEnv;   // fog, stars, night, glow of flowers
    uniform vec4 uLay;   // end of the walk, middle of the beds, their half width, the pavilion
    uniform vec4 uLamp;  // first lamp, step, how many, how bright
    uniform float uGrow[12];
    float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
    float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.; a*=.5; } return s; }
    // Distance dims everything, and a mist lies along the ground: thick to look through, thin to look down on.
    vec4 haze(vec3 wp){
      vec3 d = wp-uCam; float l = length(d);
      float low = exp(-uMist.y*uCam.y);
      float lie = abs(d.y)<.02 ? low : (low-exp(-uMist.y*wp.y))/(uMist.y*d.y);
      // It lies in banks, and the banks drift.
      lie *= .55+.9*vnoise(wp.xz*.06+vec2(uT*.035, uT*.012));
      float f = 1.-exp(-l*(uEnv.x+uMist.x*lie));
      float s = max(dot(normalize(d.xz+1e-5), normalize(uSun.xz)), 0.);
      return vec4(mix(uFogCol, uGlow, pow(s,8.)*.55), f);
    }
    vec3 fogged(vec3 col, vec3 wp){ vec4 h = haze(wp); return mix(col, h.rgb, h.a); }
    // The lamp beside each potted Note, which brightens as its plant grows.
    vec3 lamps(vec3 p){
      float at = clamp(floor((uLamp.x-p.z)/uLamp.y+.5), 0., uLamp.z-1.);
      float s = 0.;
      for(int k=-1;k<=1;k++){
        float j = at+float(k);
        if(j<0. || j>uLamp.z-.5) continue;
        vec3 d = p-vec3((mod(j,2.)<.5?-1.:1.)*2.05, .4, uLamp.x-j*uLamp.y);
        s += uGrow[int(j)]/(1.+dot(d,d)*1.1);
      }
      // Eight more stand round the beds: four by the pool, four at the corners. One sum each, the garden being square.
      vec2 q = abs(vec2(p.x, p.z-uLay.y));
      vec3 near = vec3(q.x-4.7, p.y-1.7, q.y-4.7), far = vec3(q.x-uLay.z+1.5, p.y-1.7, q.y-uLay.z+1.5);
      s += (1./(1.+dot(near,near)*.2) + 1./(1.+dot(far,far)*.2))*.6;
      return vec3(1.,.6,.26)*s*uLamp.w;
    }`;

  const MAP = /* glsl */ `
    uniform vec4 uBeds[16]; uniform int uBedN;
    float sdBox(vec2 p, vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
    // How far into the water a place on the ground is: below zero is water.
    float water(vec2 p){
      vec2 q = vec2(p.x, p.y-uLay.y);
      float canal = max(abs(p.x)-1.2, max(p.y-18., uLay.w+5.-p.y));
      float crossing = max(abs(q.y)-1.2, abs(q.x)-uLay.z+2.6);
      return min(min(canal, crossing), length(q)-3.6);
    }
    // 0 stone, 1 paving, 2 lawn, 3 soil, 4 hedge, 5 meadow. y is how far inside a bed's edge.
    vec2 land(vec2 p, float w){
      vec2 q = vec2(p.x, p.y-uLay.y);
      float ax = abs(p.x);
      if(w<.55) return vec2(0.,1.);
      float sq = max(abs(q.x), abs(q.y));
      if(sq<uLay.z){
        float b = 1e3;
        for(int i=0;i<16;i++){ if(i>=uBedN) break; b = min(b, sdBox(p-uBeds[i].xy, uBeds[i].zw)); }
        if(b<0.) return vec2(b>-.22?0.:3., -b);
        if(w<2.7 || sq>uLay.z-2.) return vec2(1.,1.);
        return vec2(2.,1.);
      }
      if(sq<uLay.z+1.3 && p.y<uLay.y+uLay.z && ax>4.4) return vec2(4.,1.);
      if(p.y>uLay.y){
        if(ax<4.4) return vec2(1.,1.);
        if(ax<12.) return vec2(2.,1.);
        if(ax<13.3) return vec2(4.,1.);
        return vec2(5.,1.);
      }
      if(ax<15. && p.y>uLay.w-5.) return vec2(1.,1.);
      return vec2(5.,1.);
    }`;

  const SKY = /* glsl */ `
    vec3 sky(vec3 rd){
      float h = max(rd.y, 0.);
      vec3 c = mix(uHor, uZen, pow(smoothstep(0., .8, h), .55));
      float sd = max(dot(rd, uSun), 0.);
      c += uGlow*(pow(sd,5.)*.22 + pow(sd,40.)*.3)*(.4+.6*uMoon.z);
      // First light: a band along the horizon, brightest where the sun will come up.
      float toward = max(dot(normalize(rd.xz+1e-5), normalize(uSun.xz)), 0.);
      c += uGlow*uDawn*exp(-h*7.)*(.18+.82*toward*toward);
      float od = max(dot(rd, uOrb), 0.);
      c += uDisc*pow(od, 90.)*.07;
      // Thin cloud, low down, lit from behind.
      float cl = fbm(rd.xz/(h+.12)*vec2(.55,1.4) + vec2(uT*.004, 0.));
      c += (uGlow*.5+uHor)*smoothstep(.5,.85,cl)*(.1+.5*pow(sd,3.))*smoothstep(.0,.12,h)*(1.-smoothstep(.2,.6,h));
      if(uEnv.y>0.){
        vec2 uv = vec2(atan(rd.z, rd.x)*1.6, asin(clamp(rd.y,-1.,1.))*1.6)*40.;
        vec2 id = floor(uv), f = fract(uv)-.5;
        float r = h21(id);
        vec2 off = (vec2(h21(id+3.1), h21(id+7.7))-.5)*.7;
        float tw = .65+.35*sin(uT*(1.+r*3.)+r*40.);
        c += vec3(.85,.95,1.)*smoothstep(.09,0.,length(f-off))*pow(r,7.)*3.*tw*uEnv.y*smoothstep(.02,.2,h);
      }
      float disc = smoothstep(.99936, .99952, od);
      if(disc>0.){
        // The moon over the garden is tonight's moon: a lit limb, and the rest in earthshine.
        vec3 mr = normalize(cross(uOrb, vec3(0.,1.,0.)));
        vec2 m = vec2(dot(rd, mr), dot(rd, cross(mr, uOrb)))/.0335;
        m = vec2(m.x*.64+m.y*.77, m.y*.64-m.x*.77)*vec2(uMoon.y, 1.);
        float lit = smoothstep(-.09, .09, m.x/sqrt(max(1.-m.y*m.y, .0004))-uMoon.x);
        vec3 face = uDisc*(uEnv.z>.5 ? 1.-.16*fbm(rd.xy*90.) : 1.);
        c = mix(c, mix(c+uDisc*.05, face, lit), disc);
      }
      // Now and then, a falling star.
      if(uEnv.y>0.){
        float turn = floor(uT/9.), tt = fract(uT/9.)*9./.9;
        if(tt<1.){
          vec2 from = vec2(h11(turn)*1.6-.8, .34+.3*h11(turn+5.));
          vec2 way = normalize(vec2(h11(turn+9.)-.5, -.35));
          vec2 q = vec2(atan(rd.x, -rd.z), rd.y)-from-way*tt*.3;
          float along = dot(q, way);
          float off = length(q-way*along);
          c += vec3(.9,1.,.95)*smoothstep(.0022, 0., off)*smoothstep(-.11, 0., along)*step(along, 0.)*sin(tt*3.14159)*.9;
        }
      }
      // The trees beyond the wall.
      float az = atan(rd.x, -rd.z);
      float line = .012 + .013*vnoise(vec2(az*13., 1.)) + .006*vnoise(vec2(az*55., 5.));
      c = mix(mix(uFogCol*.7, uFogCol, smoothstep(0., line, rd.y)*.7), c, smoothstep(line-.002, line+.002, rd.y));
      return c;
    }`;

  const WORLD_VS = /* glsl */ `#version 300 es
    layout(location=0) in vec2 aP;
    void main(){ gl_Position = vec4(aP, 0., 1.); }`;

  // The sky, the ground and the water in one pass: each pixel finds where its ray lands.
  const WORLD_FS = /* glsl */ `#version 300 es
    precision highp float;
    ${COMMON}
    ${MAP}
    ${SKY}
    uniform mat4 uIVP, uVP; uniform vec2 uRes; uniform float uPx; uniform sampler2D uRefl; uniform sampler2D uVerse; uniform float uVerseOn;
    uniform vec4 uPtr;
    uniform vec4 uSplash; // where the water was last touched, when, and how hard
    out vec4 o;
    void main(){
      vec2 ndc = gl_FragCoord.xy/uRes*2.-1.;
      vec4 far = uIVP*vec4(ndc, 1., 1.);
      vec3 rd = normalize(far.xyz/far.w-uCam);
      gl_FragDepth = .999999;
      if(rd.y>-.0006){ o = vec4(sky(rd), 1.); return; }
      float t = -uCam.y/rd.y;
      vec3 wp = uCam+rd*t;
      vec2 p = wp.xz;
      vec4 cp = uVP*vec4(wp, 1.);
      gl_FragDepth = clamp(cp.z/cp.w*.5+.5, 0., .999999);
      float fw = t*uPx*1.5+.003;
      float w = water(p);
      vec3 col;
      float wet = 1.-smoothstep(-fw, fw, w);
      if(wet<1.){
        vec2 k = land(p, w);
        float n1 = fbm(p*1.7), n2 = vnoise(p*9.);
        float far1 = smoothstep(70., 20., t);
        vec3 alb; float shine = 0.;
        if(k.x<.5){
          vec2 g = abs(fract(p*vec2(.9,.9))-.5);
          float joint = smoothstep(.5-.02-fw, .5-fw*.5, max(g.x,g.y))*far1;
          alb = vec3(.74,.71,.65)*(.86+.2*n1)*(1.-.4*joint); shine = .5;
        } else if(k.x<1.5){
          vec2 g = abs(fract(p*vec2(.62,.62)+vec2(.5,0.))-.5);
          float joint = smoothstep(.5-.025-fw, .5-fw*.5, max(g.x,g.y))*far1;
          alb = vec3(.55,.31,.23)*(.75+.4*n1)*(1.-.35*joint)*(.94+.12*n2); shine = .25;
        } else if(k.x<2.5){
          alb = mix(vec3(.07,.2,.06), uSeason.rgb, uSeason.a)*(.75+.5*n1);
        } else if(k.x<3.5){
          alb = mix(vec3(.11,.08,.055), vec3(.07,.19,.06), smoothstep(.35,.6,n1)*.8)*(.75+.5*n2)*mix(.6,1.,smoothstep(0.,.5,k.y));
        } else if(k.x<4.5){
          alb = vec3(.04,.13,.06);
        } else {
          alb = vec3(.07,.15,.07)*(.6+.8*n1);
        }
        // The cypress rows keep their own ground dark, and so does each pot.
        float ax = abs(p.x);
        float shade = 1.-.4*exp(-pow((ax-6.6)*.8,2.))*step(uLay.x-4., p.y);
        float at = clamp(floor((uLamp.x-p.y)/uLamp.y+.5), 0., uLamp.z-1.);
        vec2 dp = p-vec2((mod(at,2.)<.5?-1.:1.)*2.75, uLamp.x-at*uLamp.y);
        shade *= 1.-.5*exp(-dot(dp,dp)*2.5);
        vec3 lit = uAmb*1.5 + uSunCol*(max(uSun.y,0.)*1.4+.08);
        float sp = pow(max(dot(reflect(rd, vec3(0.,1.,0.)), uSun), 0.), 26.)*shine;
        // Rain darkens stone and makes it shine.
        col = alb*(1.-.22*uRain)*(lit*shade + lamps(wp)*.75) + (uSunCol*sp*.5 + (uAmb+lamps(wp))*uRain*shine*.22)*shade;
      }
      if(wet>0.){
        float calm = 1./(1.+t*.05);
        vec2 q = p*vec2(1.,.55);
        vec2 n = vec2(0.);
        n += vec2(.6,.8)*cos(dot(q,vec2(3.1,2.3))+uT*1.3);
        n += vec2(-.7,.5)*cos(dot(q,vec2(-2.2,4.1))+uT*1.7);
        n += vec2(.3,-.9)*cos(dot(q,vec2(5.3,-3.7))-uT*2.1);
        n += (vec2(vnoise(p*3.5+uT*.2), vnoise(p*3.5+31.-uT*.17))-.5)*1.6;
        // Rings spread from wherever the pointer touches the water.
        // A touch on the water sends one ring out from it, and the ring dies away.
        float since = uT-uSplash.z, from = length(p-uSplash.xy);
        n += normalize(p-uSplash.xy+1e-4)*sin(from*8.-since*10.)*exp(-abs(from-since*2.2)*1.3)*exp(-since*.8)*step(0., since)*uSplash.w*9.;
        float pd = length(p-uPtr.xy);
        n += normalize(p-uPtr.xy+1e-4)*sin(pd*9.-uT*7.)*exp(-pd*1.1)*uPtr.w*6.;
        // Each drop of rain leaves a ring.
        if(uRain>uSnow*2.){
          vec2 g = p*1.9, cell = floor(g), f = fract(g)-.5;
          float ph = fract(uT*.9+h21(cell));
          vec2 off = f-(vec2(h21(cell+1.7), h21(cell+4.3))-.5)*.5;
          float d = length(off);
          n += normalize(off+1e-4)*sin(d*42.-ph*15.)*exp(-d*7.)*(1.-ph)*uRain*5.;
        }
        n *= .022*calm;
        vec3 nn = normalize(vec3(n.x, 1., n.y));
        vec3 rr = reflect(rd, nn); rr.y = abs(rr.y);
        vec3 refl = sky(rr);
        vec4 pr = texture(uRefl, gl_FragCoord.xy/uRes + n*vec2(.9,1.6));
        refl = mix(refl, pr.rgb, pr.a);
        float fres = mix(.42, 1., pow(1.-max(-rd.y,0.), 3.));
        vec3 wc = mix(uWater, refl, fres)*mix(.55, 1., smoothstep(0., .3, -w));
        // The Owner's line of verse, in light on the water of the cross canal: the first half to the right, as Urdu is read.
        if(uVerseOn>0. && abs(p.y-uLay.y)<1. && abs(p.x)>4.4 && abs(p.x)<15.8){
          vec2 uv = vec2((p.x>0. ? p.x-4.4 : p.x+15.8)/11.4, ((p.x>0. ? 0. : 1.)+.5+(p.y-uLay.y)*.5)*.5)+n*.5;
          wc += mix(vec3(1.), vec3(1.,.8,.45), uEnv.z)*texture(uVerse, uv).a*uVerseOn*(.55+.2*sin(uT*.8+p.x));
        }
        // Fish under the surface, seen where the water is looked down into. They turn from the pointer.
        for(int i=0;i<5;i++){
          float fi = float(i), span = 8.-uLay.x;
          float way = mod(fi,2.)<.5 ? 1. : -1.;
          float z = 8.-mod(fi*span*.2+way*uT*(.3+.1*h11(fi))+h11(fi+3.)*30., span);
          vec2 at = vec2(sin(z*.6+fi*2.1)*.65, z);
          at.x += clamp((at.x-uPtr.x)*4., -1., 1.)*exp(-dot(at-uPtr.xy, at-uPtr.xy)*.8)*.35;
          vec2 d = p-at;
          d.x += sin(d.y*7.*way+uT*6.)*.035*smoothstep(-.1, .4, -d.y*way);
          float body = smoothstep(1., .55, length(d*vec2(6.5, 2.1)));
          vec3 koi = mod(fi,3.)<.5 ? vec3(1.,.93,.85) : mod(fi,3.)<1.5 ? vec3(1.,.42,.1) : vec3(.95,.6,.15);
          wc = mix(wc, koi*(uAmb*1.6+uSunCol*.45), body*(1.-fres*.72)*.85);
        }
        wc += lamps(wp)*.06;
        col = mix(col, wc, wet);
      }
      o = vec4(fogged(col, wp), 1.);
    }`;

  // A blade of grass has no place of its own. It is dealt one from a square that follows the view.
  const GRASS_HEAD = /* glsl */ `
      vec2 cell = iSeed.xy*uTile.z;
      vec2 xz = uTile.xy + mod(cell-uTile.xy+.5*uTile.z, uTile.z)-.5*uTile.z;
      vec2 away = abs(xz-uTile.xy)/uTile.z;
      float keep = 1.-smoothstep(.36,.5,max(away.x,away.y));
      float gk = land(xz, water(xz)).x;
      bool hedge = gk>3.5 && gk<4.5;
      float high = gk<1.5 ? 0. : gk<2.5 ? .1+.17*iSeed.z : gk<3.5 ? .07+.1*iSeed.z : hedge ? 1.+.5*iSeed.z : .3+.55*iSeed.w*iSeed.z;
      vec3 base = gk<2.5 ? mix(vec3(.075,.23,.065), uSeason.rgb*1.1, uSeason.a) : gk<3.5 ? vec3(.08,.2,.07) : hedge ? vec3(.04,.13,.06) : vec3(.08,.17,.065);
      base *= .75+.5*iSeed.w;
      float a = iSeed.w*6.283;
      vec3 iPos = vec3(xz.x, 0., xz.y);
      vec3 lean = vec3(cos(a), 0., sin(a));
      vec3 iDir = normalize(vec3(lean.x*.25, 1., lean.z*.25))*high*keep;
      vec3 iNrm = lean;
      vec4 iShape = vec4(hedge ? .14 : .011+.012*iSeed.z, .35, 1., hedge ? .25 : 1.);
      vec4 iLife = vec4(0., -1., 0., 1.);
      vec4 iCol = vec4(base, 1.);`;

  // Every leaf, stem and petal in the garden is this one strip, bent and placed by the shader.
  const bladeVS = (grass) => /* glsl */ `#version 300 es
    precision highp float;
    ${COMMON}
    ${grass ? MAP : ""}
    layout(location=0) in vec2 aUV;
    ${grass ? "layout(location=1) in vec4 iSeed; uniform vec3 uTile;" : "layout(location=1) in vec3 iPos; layout(location=2) in vec3 iDir; layout(location=3) in vec3 iNrm; layout(location=4) in vec4 iShape; layout(location=5) in vec4 iLife; layout(location=6) in vec4 iCol;"}
    uniform mat4 uVP; uniform float uMirror; uniform vec4 uOver; uniform vec2 uHot; uniform vec3 uBed; uniform vec4 uPtr; uniform vec3 uWind; uniform sampler2D uFound; uniform float uSeek;
    out vec3 vCol; out vec3 vUV; out vec4 vFog;
    void main(){
      float v = aUV.y, u = aUV.x;
      ${grass ? GRASS_HEAD : ""}
      float len = max(length(iDir), 1e-5);
      vec3 ax = iDir/len;
      float kind = iShape.z;
      float plant = iLife.y;
      float g = 1.;
      if(plant>-.5 && plant<12.5) g = uGrow[int(plant+.5)];
      else if(plant>99.5){ g = clamp(uOver.x*2.6-length(iPos.xz-vec2(0.,uLay.y))/uLay.z*1.3, 0., 1.); }
      float s = smoothstep(iLife.x, iLife.x+.3, g*1.3);
      float hot = abs(plant-uHot.x)<.5 ? uHot.y : 0.;
      // A whole bed answers when its folder's name is pointed at.
      if(plant>=uBed.x && plant<=uBed.y) hot = max(hot, uBed.z*.6);
      // What a search finds is lit, and every other Note's plant stands back.
      float seen = 1.;
      if(uSeek>0. && plant>-.5){
        float hit = texelFetch(uFound, ivec2(int((plant<99.5 ? plant : plant-88.)+.5), 0), 0).r;
        hot = max(hot, hit*uSeek);
        seen = 1.-.6*uSeek*(1.-hit);
      }
      float wd;
      if(kind<.5) wd = pow(max(sin(3.14159*pow(v,.75)), 0.), .8);
      else if(kind<1.5) wd = 1.-v*v*.92;
      else if(kind<2.5) wd = sin(3.14159*(.12+.8*v));
      else if(kind<3.5) wd = mix(1., .62, v);
      else if(kind<4.5) wd = 1.;
      else wd = pow(max(sin(3.14159*pow(v,.5)), 0.), .9)*(1.-.12*v);
      vec3 toCam = normalize(uCam-iPos);
      bool turn = (kind>.5&&kind<1.5) || (kind>2.5&&kind<3.5) || kind>4.5;
      vec3 side = normalize(cross(ax, turn ? toCam : iNrm)+1e-6);
      vec3 nrm = turn ? normalize(cross(side, ax)) : iNrm;
      vec3 p;
      if(kind>3.5&&kind<4.5){
        vec3 r = normalize(cross(vec3(0.,1.,0.), toCam));
        p = iPos + (r*u + cross(toCam, r)*(v*2.-1.))*iShape.x*s*(1.+hot*.3);
      } else {
        p = iPos + (ax*v*len + nrm*iShape.y*len*v*v)*s + side*u*wd*iShape.x*mix(.35,1.,s)*step(.001,s);
      }
      // Wind, and whatever the pointer brushes past.
      float ph = iPos.x*.31+iPos.z*.23;
      float gust = sin(uT*.9+ph)*.6 + sin(uT*2.3+ph*1.9)*.3 + (sin(uT*.31+iPos.z*.09)+1.)*.5;
      float sw = iShape.w*(.3+v)*s;
      p.xz += uWind.xy*gust*sw*uWind.z*(1.+hot*2.);
      vec2 dp = p.xz-uPtr.xy;
      p.xz += normalize(dp+1e-4)*exp(-dot(dp,dp)/(uPtr.z*uPtr.z))*uPtr.w*sw*.9;
      p.y *= uMirror;
      gl_Position = uVP*vec4(p, 1.);
      vec3 V = normalize(uCam-p*vec3(1.,uMirror,1.));
      vec3 n = kind>3.5&&kind<4.5 ? V : normalize(nrm - ax*iShape.y*1.6*v + side*u*.3);
      if(dot(n,V)<0.) n = -n;
      float ndl = dot(n, uSun);
      float thin = kind<2.5 ? 1. : .15;
      float through = pow(max(dot(-V, uSun), 0.), 3.)*thin;
      vec3 lit = uAmb*(.7+.5*n.y) + uSunCol*(max(ndl,0.)*.75 + max(-ndl,0.)*.5*thin + through*1.1);
      float ao = iLife.w*mix(.5, 1., kind>4.5 ? 1. : v);
      vCol = (iCol.rgb*(lit*ao + lamps(p*vec3(1.,uMirror,1.))*.7) + iCol.rgb*iLife.z*uEnv.w*(1.+hot*1.5)*(iLife.z>.7 ? 1.25+.35*sin(uT*1.7+plant) : 1.) + iCol.rgb*hot*.2)*seen;
      vUV = vec3(u, v, kind);
      vFog = haze(p*vec3(1.,uMirror,1.));
    }`;
  const BLADE_FS = /* glsl */ `#version 300 es
    precision highp float;
    in vec3 vCol; in vec3 vUV; in vec4 vFog;
    out vec4 o;
    void main(){
      vec3 c = vCol;
      if(vUV.z>3.5 && vUV.z<4.5){
        vec2 d = vec2(vUV.x, vUV.y*2.-1.);
        float r = dot(d,d);
        if(r>1.) discard;
        c *= .55+.6*sqrt(1.-r);
      } else if(vUV.z<.5) c *= .82+.22*smoothstep(0.,.18,abs(vUV.x));
      else if(vUV.z>1.5 && vUV.z<2.5) c *= mix(.5, 1.08, vUV.y)*(.86+.14*abs(vUV.x));
      o = vec4(mix(c, vFog.rgb, vFog.a), 1.);
    }`;

  const SOLID_VS = /* glsl */ `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec3 aUV;
    uniform mat4 uVP; uniform float uMirror;
    out vec3 vP; out vec3 vN; out vec3 vC; out vec3 vUV;
    void main(){ vP = aPos; vN = aNrm; vC = aCol; vUV = aUV; gl_Position = uVP*vec4(aPos.x, aPos.y*uMirror, aPos.z, 1.); }`;
  const SOLID_FS = /* glsl */ `#version 300 es
    precision highp float;
    ${COMMON}
    uniform vec3 uArch;
    in vec3 vP; in vec3 vN; in vec3 vC; in vec3 vUV;
    out vec4 o;
    void main(){
      vec3 n = normalize(vN);
      vec3 V = normalize(uCam-vP);
      vec3 c = vC*(uAmb*(.8+.4*n.y) + uSunCol*max(dot(n,uSun),0.) + lamps(vP)*.65);
      c += uSunCol*pow(1.-max(dot(n,V),0.), 3.)*.12;
      if(vUV.z>.5){
        // The pavilion's front: five pointed arches, lit from inside at night.
        vec2 b = vec2(fract(vUV.x*5.)-.5, vUV.y*1.5);
        float ax = abs(b.x);
        float arch = max(ax-.3, b.y-.62);
        arch = min(arch, max(length(vec2(ax+.16, b.y-.62))-.46, .62-b.y));
        float inside = smoothstep(.012, -.012, arch);
        float frame = smoothstep(.07, .05, arch)*(1.-inside);
        c *= 1.-.25*frame;
        // Each arch is filled with a jali, a pierced stone screen, and the light inside comes through it.
        vec2 g = vec2(vUV.x*5., vUV.y*1.5)*11.;
        vec2 q = abs(fract(vec2(g.x+g.y, g.x-g.y)*.5)-.5);
        float fine = fwidth(g.x);
        float open = smoothstep(.1, .1+fine*1.5+.02, min(q.x,q.y))*smoothstep(.46, .3, length(fract(g*.5+.25)-.5)*.9);
        open = mix(.42, open, smoothstep(.45, .12, fine));
        // The middle arch is the way in.
        if(inside>.5 && abs(vUV.x-.5)<.1) discard;
        c = mix(c, mix(vC*uAmb*.5, uArch*(1.2-b.y*.7), open), inside);
      }
      // Inside the pavilion the light is its own: lamplight by night, and by day what comes in at the door.
      vec3 hall = abs(vP-vec3(0., 4., uLay.w));
      if(hall.x<10.9 && hall.z<2.9){
        if(hall.y<3.05) c += vC*(uArch*.55+uAmb*.25);
        // Its floor is laid in two stones, set on the diagonal.
        else if(vP.y<1.){
          vec2 t = floor(vec2(vP.x+vP.z, vP.x-vP.z)*1.3);
          c = c*mix(.34, .62, mod(t.x+t.y, 2.))+vC*uArch*.16;
        }
      }
      o = vec4(fogged(c, vP), 1.);
    }`;

  // Fireflies, every lamp's flame, the lamps afloat, and the fountain's drops. All are placed by their number alone.
  const GLOW_VS = /* glsl */ `#version 300 es
    precision highp float;
    ${COMMON}
    layout(location=0) in vec2 aP;
    uniform mat4 uVP; uniform float uMirror; uniform int uMode; uniform vec3 uRight, uUp; uniform vec4 uFly; uniform float uSurge; uniform vec3 uAfloat[6]; uniform vec3 uAloft[6]; uniform vec3 uGuide;
    out vec2 vQ; out vec4 vC;
    void main(){
      float id = float(gl_InstanceID);
      vec3 c; float size; vec4 col;
      if(uMode==0){
        vec3 h = vec3(h11(id*1.37), h11(id*2.71+3.), h11(id*4.13+7.));
        vec3 vol = vec3(26., 2.6, 34.);
        vec3 b = h*vol;
        b.xz += vec2(sin(uT*.21*(.5+h.x)+id), cos(uT*.17*(.5+h.z)+id*1.3))*1.7;
        c.xz = uFly.xy + mod(b.xz-uFly.xy+vol.xz*.5, vol.xz)-vol.xz*.5;
        c.y = .3+b.y+sin(uT*.4+id)*.3;
        float blink = mix(pow(max(sin(uT*(.7+h.y*1.3)+id*2.1), 0.), 3.), .5, 1.-uEnv.z);
        col = vec4(mix(vec3(1.,.97,.85), vec3(.55,1.,.25), uEnv.z), blink*uFly.z);
        size = mix(.03, .075, uEnv.z)*(1.+uFly.w*1.6);
      } else if(uMode==2){
        float a = id*2.4+uT*.02*(.6+h11(id));
        float rr = 1.6+1.7*h11(id*3.3+1.);
        c = vec3(cos(a)*rr, .07+.01*sin(uT*1.3+id), uLay.y+sin(a)*rr);
        col = vec4(1., .66, .3, uLamp.w*(.45+.07*sin(uT*11.+id*5.)));
        size = .16;
      } else if(uMode==4){
        // Lamps set afloat at the far end, drifting down the canal toward the gate.
        float span = 8.-uLay.x;
        c = vec3((h11(id*7.3)-.5)*1.5, .06+.012*sin(uT*1.7+id), 8.-mod(-id*span/14.-uT*.11-h11(id)*4., span));
        col = vec4(1., .66, .3, uLamp.w*(.5+.06*sin(uT*12.+id*5.)));
        size = .13;
      } else if(uMode==5){
        // The fountain: each drop goes up, out and down, over and over.
        float t = fract(uT*.42+h11(id*1.7));
        float a = id*2.399;
        float wide = (.25+.9*h11(id*3.1))*t*1.3;
        c = vec3(cos(a)*wide, 1.25+(3.4*t-4.1*t*t)*(1.+uSurge*1.4), uLay.y+sin(a)*wide);
        col = vec4(mix(vec3(1.), vec3(.62,.82,.92), uEnv.z), (.3+.3*(1.-uEnv.z))*(1.-t*.5));
        size = .05;
      } else if(uMode==8){
        vec3 h = vec3(h11(id*1.37), h11(id*2.71+3.), h11(id*4.13+7.));
        vec3 vol = vec3(18., 10., 18.);
        c.xz = uFly.xy+mod(h.xz*vol.xz+vec2(uT*.5, 0.)-uFly.xy+vol.xz*.5, vol.xz)-vol.xz*.5;
        c.y = mod(h.y*vol.y-uT*mix(10.+4.*h.x, .9+.5*h.x, uSnow), vol.y);
        c.xz += vec2(sin(uT*.7+id), cos(uT*.5+id*1.7))*.35*uSnow;
        col = vec4(mix(vec3(.7,.78,.86), vec3(1.), uSnow), mix(.13, .5, uSnow)*uRain);
        size = 1.;
      } else if(uMode==7){
        // Lanterns let go into the night sky: up, and away on the wind, until they are stars.
        vec3 f = uAloft[gl_InstanceID];
        float age = uT-f.z;
        c = vec3(f.x+age*.12+sin(uT*.4+id)*.3, 1.2+age*.34, f.y-age*.08);
        col = vec4(1., .62, .28, uLamp.w*.9*smoothstep(0., 1., age)*smoothstep(170., 130., age)*step(0., f.z));
        size = .5;
      } else if(uMode==6){
        // Lamps the visitor has set afloat, each drifting from where it was put down.
        vec3 f = uAfloat[gl_InstanceID];
        float age = uT-f.z;
        c = vec3(f.x, .06+.012*sin(uT*1.7+id), f.y+age*.11);
        col = vec4(1., .7, .34, uLamp.w*.6*smoothstep(0., 1.2, age)*smoothstep(150., 130., age)*step(0., f.z));
        size = .15;
      } else if(uMode==9){
        // The guide: a gold light that keeps a little ahead of the visitor on the way to the newest Note.
        c = uGuide;
        col = vec4(1., .82, .3, .75+.2*sin(uT*5.));
        size = .16;
      } else if(uMode==3){
        float r = id<3.5 ? 4.7 : uLay.z-1.5;
        c = vec3((mod(id,2.)<.5 ? -r : r), 1.72, uLay.y+(mod(floor(id*.5),2.)<.5 ? -r : r));
        // One lamp, in the far corner, burns green: it opens a Note at random.
        col = vec4(id>3.5 && id<4.5 ? vec3(.3,1.,.2) : vec3(1.,.68,.32), uLamp.w*(.6+.05*sin(uT*10.+id*3.)));
        size = .3;
      } else {
        float sd = mod(id,2.)<.5 ? -1. : 1.;
        c = vec3(sd*2.05, .2+.012*sin(uT*9.+id*4.), uLamp.x-id*uLamp.y);
        col = vec4(1., .66, .3, uGrow[gl_InstanceID]*uLamp.w*(.5+.08*sin(uT*13.+id*7.)));
        size = .13;
      }
      c.y *= uMirror;
      vQ = aP; vC = col;
      // A raindrop is a streak: narrow, and long the way it falls.
      gl_Position = uVP*vec4(c+(uMode==8 && uSnow<.5 ? uRight*aP.x*.011+vec3(.05,1.,.02)*aP.y*.32 : (uRight*aP.x+uUp*aP.y)*(uMode==8 ? .035 : size)), 1.);
    }`;
  const GLOW_FS = /* glsl */ `#version 300 es
    precision highp float;
    in vec2 vQ; in vec4 vC; out vec4 o;
    void main(){ float r = dot(vQ,vQ); o = vec4(vC.rgb*vC.a*(exp(-r*5.)*.9 + exp(-r*40.)*1.6), 0.); }`;

  // Things with wings, and things that fall: butterflies by the potted plants, a skein of birds over the
  // garden, and petals coming down through it. Each is a square or two, turned and placed by its number.
  const WING_VS = /* glsl */ `#version 300 es
    precision highp float;
    ${COMMON}
    layout(location=0) in vec2 aP;
    uniform mat4 uVP; uniform int uKind; uniform vec4 uPtr; uniform vec4 uFly; uniform vec3 uAfloat[6]; uniform vec3 uAloft[6]; uniform vec3 uGuide;
    out vec4 vW;
    void main(){
      float id = float(gl_InstanceID);
      float b = floor(id*.5), sgn = mod(id,2.)<.5 ? -1. : 1.;
      vec3 c, ahead; float flap, span, len;
      if(uKind==0){
        float at = mod(b*5.+2., uLamp.z);
        float t = uT*.8+b*9.;
        c = vec3((mod(at,2.)<.5 ? -2.75 : 2.75)+sin(t*.7)*.8, 1.75+sin(t*1.1)*.35, uLamp.x-at*uLamp.y+cos(t*.53)*.8);
        // They scatter from the pointer.
        vec2 off = c.xz-uPtr.xy;
        c.xz += normalize(off+1e-4)*exp(-dot(off,off)*.25)*uPtr.w*2.2;
        ahead = normalize(vec3(cos(t*.7)*.56, 0., -sin(t*.53)*.42)+1e-5);
        flap = sin(uT*15.+b*2.)*.95+.3; span = .15; len = .085;
      } else if(uKind==5){
        // Bats, at night: the same wings as a bird's, quicker, and never in a straight line for long.
        float t = uT*.7+b*5.;
        c = vec3(uFly.x+sin(t*1.3+b*2.1)*9.+sin(t*3.7)*1.5, 4.5+sin(t*2.1+b)*1.8, uFly.y+cos(t*.9+b*1.7)*9.+cos(t*2.9)*1.5);
        ahead = normalize(vec3(cos(t*1.3+b*2.1)*11.7+cos(t*3.7)*5.5, 0., -sin(t*.9+b*1.7)*8.1-sin(t*2.9)*4.3));
        flap = sin(uT*19.+b*3.)*.8+.1; span = .26; len = .1;
      } else if(uKind==6){
        // Dragonflies over the water by day: they hang, dart, and hang again.
        float t = floor(uT*.6+b*.37)+smoothstep(.55, 1., fract(uT*.6+b*.37));
        c = vec3(sin(t*2.3+b*3.)*1.6, .45+.25*sin(t*1.7+b), b<2.5 ? uLay.y+cos(t*1.9+b*2.)*2.6 : uFly.y-6.+cos(t*1.9+b*2.)*7.);
        ahead = normalize(vec3(cos(t*2.3+b*3.), 0., -sin(t*1.9+b*2.))+1e-4);
        flap = sin(uT*46.+b)*.35; span = .11; len = .035;
      } else if(uKind==1){
        float rank = ceil(b*.5), wingside = mod(b,2.)<.5 ? -1. : 1.;
        float ang = uT*.09-rank*.03;
        vec2 reach = vec2(26., (8.-uLay.w)*.42);
        vec3 on = vec3(cos(ang)*reach.x, 0., (8.+uLay.w)*.5+sin(ang)*reach.y);
        ahead = normalize(vec3(-sin(ang)*reach.x, 0., cos(ang)*reach.y));
        c = on+cross(ahead, vec3(0.,1.,0.))*wingside*rank*1.3+vec3(0., 15.+sin(uT*.3+b)*.5, 0.);
        flap = sin(uT*6.5+b*1.7)*.55+.12; span = .7; len = .3;
      } else if(uKind==3){
        // A kite: let out from where it was launched, then riding the wind above the garden.
        vec3 f = uAloft[int(b)];
        float age = uT-f.z, up = smoothstep(0., 8., age);
        c = vec3(f.x, 1.2+(8.5+3.*h11(b+1.))*up, f.y)+vec3(sin(uT*.9+b*2.)*1.6, sin(uT*1.3+b)*.7, cos(uT*.7+b)*.9)*up;
        c.y += max(age-150., 0.)*.6-step(f.z, -.5)*90.;
        ahead = normalize(vec3(.25*sin(uT*.8+b), 1., .15));
        flap = sin(uT*9.+b)*.1; span = .8; len = 1.;
      } else if(uKind==4){
        // A paper boat, set down on the canal and carried along it.
        b = id; sgn = 1.;
        vec3 f = uAfloat[gl_InstanceID];
        float age = uT-f.z;
        c = vec3(f.x+sin(uT*.6+id)*.05, .01+.012*sin(uT*1.9+id)-step(f.z, -.5)*9., f.y+age*.11);
        ahead = vec3(0., 1., 0.); flap = 0.; span = .17; len = .11;
      } else if(uKind==7){
        // By day the guide has wings.
        c = uGuide;
        ahead = normalize(vec3(sin(uT*.6), 0., cos(uT*.6)));
        flap = sin(uT*17.)*.9+.25; span = .17; len = .09;
      } else {
        b = id; sgn = 1.;
        vec3 h = vec3(h11(id*1.37), h11(id*2.71+3.), h11(id*4.13+7.));
        vec3 vol = vec3(18., 5., 22.);
        c.xz = uFly.xy+mod(h.xz*vol.xz+vec2(sin(uT*.5+id)*.5+uT*.25, uT*.12)-uFly.xy+vol.xz*.5, vol.xz)-vol.xz*.5;
        c.y = mod(h.y*vol.y-uT*(.3+.25*h.x), vol.y)+.05;
        ahead = vec3(cos(id), 0., sin(id));
        flap = uT*(1.5+h.z*3.)+id*3.; span = .05; len = .032;
      }
      // Kites and boats face whoever is looking. Wings lie flat and beat.
      vec3 side = uKind>2 && uKind<5 ? normalize(cross(ahead, uCam-c)) : cross(ahead, vec3(0.,1.,0.));
      vec3 wing = side*cos(flap)*sgn+vec3(0.,1.,0.)*sin(flap);
      float u = aP.x*.5+.5;
      vW = vec4(u, aP.y, b, float(uKind==5 ? 1 : uKind));
      vec3 p = uKind==4 ? c+side*aP.x*span+ahead*(aP.y+1.)*len : c+ahead*aP.y*len+wing*u*span;
      gl_Position = uVP*vec4(p, 1.);
    }`;
  const WING_FS = /* glsl */ `#version 300 es
    precision highp float;
    ${COMMON}
    in vec4 vW; out vec4 o;
    uniform vec3 uFall;
    void main(){
      vec3 c;
      if(vW.w<.5){
        float r = length(vec2((vW.x-.5)*1.5, vW.y*(.75+.35*vW.x)));
        if(r>.74) discard;
        c = mod(vW.z,3.)<.5 ? vec3(.98,.95,.86) : mod(vW.z,3.)<1.5 ? vec3(1.,.56,.12) : vec3(.95,.8,.25);
        c = mix(c, vec3(.08,.06,.05), smoothstep(.5,.7,r));
      } else if(vW.w<1.5){
        // A bird's wing: broad at the body, a point at the tip.
        if(abs(vW.y)>1.-vW.x*.9) discard;
        c = vec3(.07,.07,.08);
      } else if(vW.w>2.5 && vW.w<3.5){
        // A kite is a diamond, in one of four colours, with a spine.
        if(abs(vW.y)>1.-vW.x) discard;
        float k = mod(vW.z, 4.);
        c = k<.5 ? vec3(.92,.2,.15) : k<1.5 ? vec3(1.,.78,.15) : k<2.5 ? vec3(.31,.8,.18) : vec3(.2,.55,.9);
        c *= vW.x<.07 ? .6 : 1.;
      } else if(vW.w>6.5){
        if(length(vec2((vW.x-.5)*1.6, vW.y))>.8) discard;
        c = vec3(1.,.8,.2);
      } else if(vW.w>5.5){
        if(length(vec2((vW.x-.5)*2., vW.y))>1.) discard;
        c = vec3(.72,.9,.95);
      } else if(vW.w>3.5){
        // A paper boat from the side: a hull wider at the top, and a sail folded up out of it.
        vec2 q = vec2(abs(vW.x*2.-1.), vW.y*.5+.5);
        if(q.y<.42 ? q.x>.5+q.y : q.x>(1.-q.y)*.62) discard;
        c = vec3(.97,.96,.93)*(vW.x<.5 ? .86 : 1.)*(q.y<.42 ? .92 : 1.);
      } else {
        if(length(vec2((vW.x-.5)*2., vW.y))>1.) discard;
        // What falls is the season's: blossom in spring, leaves in autumn.
        c = uFall*(.75+.5*h11(vW.z));
      }
      // A kite is far off against a bright sky, and keeps its colour only if it isn't lit as brightly as a wing nearby.
      o = vec4(c*(uAmb*1.2+uSunCol*.7)*(vW.w>2.5 && vW.w<3.5 ? .62 : 1.), 1.);
    }`;

  const POST_VS = /* glsl */ `#version 300 es
    layout(location=0) in vec2 aP; out vec2 vUV;
    void main(){ vUV = aP*.5+.5; gl_Position = vec4(aP, 0., 1.); }`;
  const DOWN_FS = /* glsl */ `#version 300 es
    precision highp float;
    uniform sampler2D uTex; uniform vec2 uTexel; uniform float uCut;
    in vec2 vUV; out vec4 o;
    void main(){
      vec3 c = texture(uTex, vUV+uTexel*vec2(-1.,-1.)).rgb + texture(uTex, vUV+uTexel*vec2(1.,-1.)).rgb + texture(uTex, vUV+uTexel*vec2(-1.,1.)).rgb + texture(uTex, vUV+uTexel*vec2(1.,1.)).rgb;
      c *= .25;
      if(uCut>0.){ float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uCut, uCut+.25, l); }
      o = vec4(c, 1.);
    }`;
  const UP_FS = /* glsl */ `#version 300 es
    precision highp float;
    uniform sampler2D uTex; uniform vec2 uTexel;
    in vec2 vUV; out vec4 o;
    void main(){
      vec3 c = texture(uTex, vUV+uTexel*vec2(-1.,-1.)).rgb + texture(uTex, vUV+uTexel*vec2(1.,-1.)).rgb + texture(uTex, vUV+uTexel*vec2(-1.,1.)).rgb + texture(uTex, vUV+uTexel*vec2(1.,1.)).rgb;
      o = vec4(c*.25, 1.);
    }`;
  // Constellations: a star for each Note that links to another, and a line for each link, far off in the night sky.
  const SKY_VS = /* glsl */ `#version 300 es
    precision highp float;
    layout(location=0) in vec3 aDir;
    uniform mat4 uVP; uniform vec3 uCam; uniform float uDot;
    void main(){ gl_Position = uVP*vec4(uCam+aDir*500., 1.); gl_PointSize = uDot; }`;
  const SKY_FS = /* glsl */ `#version 300 es
    precision highp float;
    uniform vec4 uInk; uniform float uDot;
    out vec4 o;
    void main(){
      float a = 1.;
      if(uDot>0.){ vec2 d = gl_PointCoord*2.-1.; a = exp(-dot(d,d)*4.); }
      o = vec4(uInk.rgb*uInk.a*a, 0.);
    }`;

  // Shafts of light: whatever is bright is smeared away from the sun or the moon, so trees cut it into beams.
  const RAYS_FS = /* glsl */ `#version 300 es
    precision highp float;
    uniform sampler2D uTex; uniform vec3 uRay;
    in vec2 vUV; out vec4 o;
    void main(){
      vec2 d = (uRay.xy-vUV)*.75/18.;
      vec2 p = vUV;
      vec3 s = vec3(0.); float w = 1.;
      for(int i=0;i<18;i++){ s += texture(uTex, p).rgb*w; p += d; w *= .9; }
      o = vec4(s*uRay.z*.085, 1.);
    }`;
  const LAST_FS = /* glsl */ `#version 300 es
    precision highp float;
    uniform sampler2D uTex, uBloom, uRays; uniform vec4 uLook; uniform float uT, uExp;
    in vec2 vUV; out vec4 o;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec3 c = texture(uTex, vUV).rgb + texture(uBloom, vUV).rgb*uLook.x + texture(uRays, vUV).rgb;
      vec2 d = vUV-.5;
      c *= 1.-dot(d,d)*uLook.y;
      // Bright things roll off toward white and keep their colour, where a hard stop would bleach them.
      c = 1.-exp(-c*uExp);
      c = mix(c, c*c*(3.-2.*c), uLook.z);
      // A little grain hides the steps a dark sky would otherwise show.
      c += (h(gl_FragCoord.xy+fract(uT)*61.)-.5)*uLook.w;
      o = vec4(c, 1.);
    }`;

  /* ---------- The light, by day and by night ---------- */

  const dir = (az, el) => norm([Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)]);
  // Each theme is a stretch of time, and the walk crosses it. On a dark device it sets out at night and
  // comes to the beds at first light. On a light one it sets out at dawn and arrives in full morning.
  const MOON = dir(0.16, 0.2);
  const LOOKS = {
    dark: [
      {
        sun: MOON, orb: MOON, sunCol: [0.66, 0.78, 0.94], amb: [0.11, 0.17, 0.18], zen: [0.008, 0.028, 0.045], hor: [0.05, 0.14, 0.15], glow: [0.5, 0.7, 0.66], fog: [0.05, 0.115, 0.12],
        env: [0.0075, 1, 1, 1], lamp: 1, arch: [1, 0.62, 0.28], fly: 1, look: [0.8, 0.9, 0.35, 0.02], disc: [1.25, 1.2, 1.05], water: [0.012, 0.03, 0.035], exp: 1.6, mist: [0.016, 0.45], dawn: 0, rays: 0.5, wings: 0,
      },
      {
        sun: dir(-0.3, 0.05), orb: MOON, sunCol: [0.95, 0.62, 0.45], amb: [0.13, 0.17, 0.27], zen: [0.015, 0.055, 0.13], hor: [0.12, 0.19, 0.25], glow: [0.8, 0.46, 0.28], fog: [0.085, 0.135, 0.185],
        env: [0.0075, 0.22, 1, 0.75], lamp: 0.7, arch: [1, 0.62, 0.28], fly: 0.35, look: [0.8, 0.8, 0.35, 0.02], disc: [0.9, 0.88, 0.85], water: [0.02, 0.035, 0.05], exp: 1.6, mist: [0.02, 0.4], dawn: 0.7, rays: 0.8, wings: 0.4,
      },
    ],
    light: [
      {
        sun: dir(0.16, 0.1), orb: dir(0.16, 0.1), sunCol: [1, 0.72, 0.5], amb: [0.4, 0.42, 0.5], zen: [0.2, 0.36, 0.66], hor: [0.9, 0.76, 0.6], glow: [0.45, 0.27, 0.12], fog: [0.82, 0.76, 0.7],
        env: [0.006, 0, 0, 0.22], lamp: 0, arch: [0.2, 0.15, 0.13], fly: 0.4, look: [0.5, 0.5, 0.3, 0.012], disc: [1.6, 1.3, 0.9], water: [0.12, 0.2, 0.24], exp: 1.6, mist: [0.014, 0.45], dawn: 0.35, rays: 0.5, wings: 0.7,
      },
      {
        sun: dir(0.16, 0.3), orb: dir(0.16, 0.3), sunCol: [1, 0.9, 0.74], amb: [0.46, 0.53, 0.58], zen: [0.14, 0.38, 0.78], hor: [0.8, 0.79, 0.72], glow: [0.5, 0.38, 0.2], fog: [0.74, 0.8, 0.8],
        env: [0.005, 0, 0, 0.22], lamp: 0, arch: [0.16, 0.13, 0.12], fly: 0.5, look: [0.5, 0.45, 0.3, 0.012], disc: [1.6, 1.5, 1.2], water: [0.1, 0.24, 0.27], exp: 1.75, mist: [0.008, 0.5], dawn: 0, rays: 0.35, wings: 1,
      },
    ],
  };
  {
    // 29.53 days from one new moon to the next, counted from the one on 6 January 2000.
    const age = (((Date.now() / 86400000 - 10962.76) % 29.530589) + 29.530589) % 29.530589;
    const phase = (age / 29.530589) * TAU;
    // It is never quite new here: the thinnest it gets is a three-day crescent, so there is always a moon to see.
    const shown = Math.min(Math.cos(phase), 0.78);
    const moon = [shown, phase < Math.PI ? 1 : -1, (1 - shown) / 2];
    LOOKS.dark[0].moon = LOOKS.dark[1].moon = moon;
    LOOKS.light[0].moon = LOOKS.light[1].moon = [-1, 1, 1];
    // A thin moon lights less, but never so little that the garden is lost.
    LOOKS.dark[0].sunCol = LOOKS.dark[0].sunCol.map((c) => c * (0.72 + 0.28 * moon[2]));
  }
  /** The light part of the way from one end of a theme's stretch to the other. */
  const lookAtHour = (pair, k) => {
    const out = {};
    for (const key in pair[0]) {
      const a = pair[0][key], b = pair[1][key];
      out[key] = typeof a === "number" ? mix(a, b, k) : a.map((v, i) => mix(v, b[i], k));
    }
    out.sun = norm(out.sun);
    out.orb = norm(out.orb);
    return out;
  };
  const scheme = mq("(prefers-color-scheme: dark)");
  const lookName = () => root.dataset.theme || (scheme.matches ? "dark" : "light");

  /* ---------- Setting up ---------- */

  const still = mq("(prefers-reduced-motion: reduce)").matches;
  // A phone or a tablet, which gets a lighter garden. Not judged by its count of processors: Brave gives a made-up count.
  const small = mq("(pointer: coarse)").matches;
  const canvas = doc.createElement("canvas");
  canvas.className = "garden";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "default" });
  if (!gl) return flat();

  let G = null; // everything the context holds, made again if the context is lost

  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link");
    const u = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, "");
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  };

  const target = (w, h, depth, samples) => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const made = [tex, fb];
    let draw = fb;
    if (depth) {
      const store = (format, attach, to) => {
        const rb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        if (samples) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
        else gl.renderbufferStorage(gl.RENDERBUFFER, format, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, to);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attach, gl.RENDERBUFFER, rb);
        made.push(rb);
      };
      if (samples) {
        draw = gl.createFramebuffer();
        made.push(draw);
        store(gl.RGBA8, gl.COLOR_ATTACHMENT0, draw);
      }
      store(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT, draw);
    }
    return { tex, fb, draw, w, h, free: () => made.forEach((x) => (x instanceof WebGLTexture ? gl.deleteTexture(x) : x instanceof WebGLFramebuffer ? gl.deleteFramebuffer(x) : gl.deleteRenderbuffer(x))) };
  };

  /** What can be clicked: each plant that is a Note, and where it stands. */
  const spots = [];
  /** For each folder with a bed, the first and last of its plants. */
  const runs = [];
  /** For each folder, where its bay of shelves is in the pavilion. */
  const bays = [];

  const build = () => {
    const P = {
      world: program(WORLD_VS, WORLD_FS),
      blade: program(bladeVS(false), BLADE_FS),
      grass: program(bladeVS(true), BLADE_FS),
      solid: program(SOLID_VS, SOLID_FS),
      glow: program(GLOW_VS, GLOW_FS),
      wing: program(WING_VS, WING_FS),
      down: program(POST_VS, DOWN_FS),
      up: program(POST_VS, UP_FS),
      rays: program(POST_VS, RAYS_FS),
      last: program(POST_VS, LAST_FS),
      sky: program(SKY_VS, SKY_FS),
    };

    // One triangle that covers the screen, and one square for anything that glows.
    const buffer = (data, usage = gl.STATIC_DRAW) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      return b;
    };
    const vao = (setup) => {
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      setup();
      gl.bindVertexArray(null);
      return v;
    };
    const attr = (loc, size, stride, offset, per = 0, type = gl.FLOAT, normal = false) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, normal, stride, offset);
      gl.vertexAttribDivisor(loc, per);
    };
    const screen = vao(() => {
      buffer(new Float32Array([-1, -1, 3, -1, -1, 3]));
      attr(0, 2, 0, 0);
    });
    const square2 = vao(() => {
      buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
      attr(0, 2, 0, 0);
    });
    const ROWS = 5;
    const strip = new Float32Array(ROWS * 4);
    for (let i = 0; i < ROWS; i++) strip.set([-1, i / (ROWS - 1), 1, i / (ROWS - 1)], i * 4);

    /* The planting. */
    spots.length = 0;
    const B = new Blades();
    const S = new Solid();
    const rc = seeded("cypress");
    const sprays = small ? 320 : 760;
    for (let z = 4.5; z > Z_END + 7; z -= STEP) for (const sx of [-1, 1]) cypress(B, sx * 6.6, z - STEP / 2, rc, sprays);
    for (const sx of [-1, 1]) for (const [x, z] of [[13.6, 2], [16.2, -1.5]]) cypress(B, sx * x, Z_PAV + z, rc, sprays);
    const mirrored = { to: 0 };

    const byAddress = new Map(notes.map((n, i) => [n[0], i]));
    const speciesOf = (folder) => (folder < 0 ? 3 : [1, 5, 2, 0, 4, 3][folder % 6]);
    const placed = new Map();
    const bloomOf = (day) => clamp(1 - (today - day) / 260, 0, 1);
    const sizeOf = (chars) => clamp(0.75 + Math.log2(Math.max(chars, 200) / 200) * 0.14, 0.75, 1.35);
    const grow = (note, at, plant, size, bloom, lush) => {
      // Both are judged against the visitor's own clock, so a bud opens and a glow fades with no Publish between.
      const bud = note[5] > 0 && today - note[5] <= 21;
      const fresh = today - note[3] <= 14;
      if (bud) size *= 0.62;
      const r = seeded(note[0]);
      const folder = note[2];
      const kind = speciesOf(folder);
      const c = plantOf(B, r, at, size, bud ? 1 : clamp(bloom * YEAR.flower, 0, 1), plant, FLOWERS[(folder < 0 ? 0 : folder) % FLOWERS.length], lush, bud, fresh, kind === 1 || kind === 4 || kind === 5);
      if (!placed.has(note)) placed.set(note, plant);
      SPECIES[speciesOf(folder)](c);
    };
    stationEls.slice(0, STATIONS).forEach((el, i) => {
      const link = el.querySelector("a");
      const at = byAddress.get(link ? link.getAttribute("href") : "");
      const note = at === undefined ? ["", "", -1, today, 800] : notes[at];
      const x = sideOf(i) * POT_X;
      const z = Z0 - i * STEP;
      pot(S, x, z, 1.15);
      S.lathe(sideOf(i) * 2.05, 0, z, [[0.05, 0], [0.11, 0.07], [0.12, 0.1], [0, 0.085]], CLAY, 8);
      grow(note, [x, 0.64, z], i, sizeOf(note[4]) * 1.5, 1, 1.6);
      spots.push({ at: [x, 1.4, z], reach: 1.1, plant: i, note, el });
    });
    mirrored.to = B.n;

    // Lilies on the water: a few pads each, and a flower on some.
    {
      const r = seeded("lilies");
      const lily = (x, z) => {
        const pads = 3 + Math.floor(r() * 3);
        for (let k = 0; k < pads; k++) {
          const a = r() * TAU;
          const d = [Math.cos(a), 0, Math.sin(a)];
          B.add([x + d[0] * 0.04, 0.015, z + d[2] * 0.04], mul(d, 0.2 + r() * 0.14), UP, 0.1 + r() * 0.05, 0, LEAF, 0.12, 0, -1, 0, 0.8 + r() * 0.2, tint([0.09, 0.3, 0.12], r, 0.04));
        }
        if (r() < 0.5) {
          const col = r() < 0.5 ? [1, 0.8, 0.86] : [1, 0.97, 0.9];
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU;
            const out = [Math.cos(a), 0, Math.sin(a)];
            B.add([x, 0.03, z], mul(norm(add(mul(out, 0.9), [0, 0.5, 0])), 0.11), norm(sub([0, 0.9, 0], mul(out, 0.5))), 0.035, 0.3, PETAL, 0.1, 0, -1, 0.18, 0.95, tint(col, r, 0.05));
          }
          B.add([x, 0.07, z], [0, 0.02, 0], UP, 0.022, 0, DISC, 0, 0, -1, 0.3, 1, [1, 0.8, 0.3]);
        }
      };
      const span = 6 - Z_END;
      for (let i = 0; i < 26; i++) lily((r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.6), 6 - (i + r()) * (span / 26));
      for (let i = 0; i < 9; i++) {
        const a = r() * TAU, rad = 1.5 + r() * 1.7;
        lily(Math.cos(a) * rad, ZC + Math.sin(a) * rad);
      }
    }

    // The beds: each folder's Notes, set out in rows, the lately tended in flower.
    const inBed = new Map();
    const loose = [];
    notes.forEach((n) => (beds[n[2]] ? (inBed.get(n[2]) || inBed.set(n[2], []).get(n[2])).push(n) : loose.push(n)));
    let plant = 100;
    runs.length = 0;
    // However many Notes there are, the beds get about the same number of leaves in all: a phone a third of a
    // desk's. So a garden of four hundred Notes is four hundred smaller, simpler plants, and still one each.
    const crowd = clamp((small ? 24000 : 72000) / (Math.max(notes.length, 1) * 270), 0.3, 1.2);
    for (const [folder, list] of inBed) {
      const bed = beds[folder];
      const cols = Math.max(1, Math.round(Math.sqrt((list.length * bed.hx) / bed.hz)));
      const rows = Math.ceil(list.length / cols);
      const cell = Math.min((bed.hx * 2) / cols, (bed.hz * 2) / rows);
      const r = seeded(`bed${folder}`);
      list.forEach((note, k) => {
        const x = bed.x - bed.hx + ((k % cols) + 0.5) * ((bed.hx * 2) / cols) + (r() - 0.5) * cell * 0.3;
        const z = bed.z - bed.hz + (Math.floor(k / cols) + 0.5) * ((bed.hz * 2) / rows) + (r() - 0.5) * cell * 0.3;
        const size = sizeOf(note[4]) * clamp(cell / 1.25, 0.45, 2.1);
        grow(note, [x, 0, z], plant, size, bloomOf(note[3]), crowd);
        spots.push({ at: [x, 0.7 * size, z], reach: 0.8, plant, note, bed: folder });
        plant++;
      });
      runs[folder] = [plant - list.length, plant - 1];
    }
    // Notes in no folder stand in pots round the pool.
    loose.slice(0, 24).forEach((note, k, all) => {
      const a = ((k + 0.5) / all.length) * TAU + 0.4;
      const x = Math.cos(a) * 5.1;
      const z = ZC + Math.sin(a) * 5.1;
      pot(S, x, z, 0.9);
      grow(note, [x, 0.5, z], plant, sizeOf(note[4]) * 1.1, bloomOf(note[3]), Math.min(1.3, crowd * 1.1));
      spots.push({ at: [x, 1.1, z], reach: 0.8, plant, note });
      plant++;
    });

    // The wall round it all: this is a garden with an inside.
    {
      const stone = [0.5, 0.3, 0.24];
      const edge = HALF + 2.2, back = Z_PAV - 7, mouth = ZC + edge;
      for (const sx of [-1, 1]) {
        S.box(sx * 14.4, 0, (22 + mouth) / 2, 0.22, 2.1, (22 - mouth) / 2, stone);
        S.box(sx * (14.4 + edge) / 2, 0, mouth, (edge - 14.4) / 2 + 0.22, 2.1, 0.22, stone);
        S.box(sx * edge, 0, (mouth + back) / 2, 0.22, 2.1, (mouth - back) / 2, stone);
      }
      S.box(0, 0, back, edge + 0.22, 2.1, 0.22, stone);
    }

    // The fountain in the middle of the pool: a bowl on a stem. Its water is drawn with the things that glow.
    S.lathe(0, 0, ZC, [[0.5, 0], [0.56, 0.1], [0.22, 0.2], [0.16, 0.85], [0.5, 0.95], [1.05, 1.14], [1.1, 1.22], [1, 1.22], [0.3, 1.05], [0, 1.05]], MARBLE, 16);

    // Lamps on posts: four by the pool, four at the corners of the beds.
    for (const r of [4.7, HALF - 1.5]) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          S.box(sx * r, 0, ZC + sz * r, 0.045, 1.6, 0.045, [0.1, 0.1, 0.09]);
          S.box(sx * r, 1.6, ZC + sz * r, 0.075, 0.24, 0.075, [0.9, 0.82, 0.6]);
          S.box(sx * r, 1.84, ZC + sz * r, 0.11, 0.05, 0.11, [0.1, 0.1, 0.09]);
        }
      }
    }

    // The pavilion at the far end of the water. Its middle arch is a door. Inside is a hall with the Notes on
    // shelves, a bay for each folder, and at its right end a stair goes up to the roof and the view back.
    {
      const z = Z_PAV, wide = 11, high = 6.4, deep = 3;
      S.box(0, 0, z, wide + 2.5, 0.9, 5, MARBLE);
      const a = [-wide, 0.9, z + deep], b = [wide, 0.9, z + deep], c = [wide, 0.9 + high, z + deep], d = [-wide, 0.9 + high, z + deep];
      S.quad(a, b, c, d, MARBLE, 1);
      S.box(0, 0.9, z - deep, wide, high, 0.12, MARBLE);
      for (const sx of [-1, 1]) S.box(sx * wide, 0.9, z, 0.12, high, deep, MARBLE);
      S.box(0, 0.9 + high, z, wide + 0.7, 0.4, 3.7, MARBLE);
      S.box(0, 1.3 + high, z, wide + 0.2, 0.5, 3.2, MARBLE);
      for (let k = 0; k < 12; k++) S.box(12.4, 0, z + 3.3 - k * 0.6, 1, 0.9 + (k + 1) * 0.61, 0.3, MARBLE);
      const dome = (x, y, k) => S.lathe(x, y, z, [[1, 0], [1, 0.35], [1.16, 0.7], [1.12, 1.05], [0.9, 1.4], [0.55, 1.68], [0.2, 1.85], [0.05, 2], [0.05, 2.35], [0, 2.4]].map(([r, h]) => [r * k, h * k]), MARBLE, 18);
      dome(0, 1.8 + high, 2.6);
      for (const sx of [-1, 1]) {
        for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) S.box(sx * (wide - 1.6) + px * 0.75, 1.8 + high, z + pz * 0.75, 0.09, 1.5, 0.09, MARBLE);
        S.box(sx * (wide - 1.6), 3.3 + high, z, 1.05, 0.14, 1.05, MARBLE);
        dome(sx * (wide - 1.6), 3.44 + high, 0.85);
      }
      // The shelves: every Note a book, its spine the colour of its folder's flowers.
      const cases = [...inBed.entries()].map(([folder, list]) => ({ folder, list }));
      if (loose.length) cases.push({ folder: -1, list: loose.slice(0, 24) });
      const bay = (wide * 2 - 1) / Math.max(cases.length, 1);
      const r = seeded("shelves");
      bays.length = 0;
      cases.forEach(({ folder, list }, n) => {
        const left = -wide + 0.5 + n * bay, room = Math.max(1, Math.floor((bay - 0.5) / 0.13));
        if (folder >= 0) bays[folder] = [left + bay / 2, 1.72, z - deep + 0.4];
        for (let row = 0; row < 3; row++) S.box(left + bay / 2, 2.1 + row * 1.05, z - deep + 0.32, bay / 2 - 0.2, 0.05, 0.2, [0.3, 0.2, 0.13]);
        // The books are shared out over the three shelves, and the lowest, at the height of the eye, has the newest.
        const kept = list.slice(0, room * 3), per = Math.max(1, Math.ceil(kept.length / 3));
        kept.forEach((note, k) => {
          const x = left + 0.3 + (k % per) * 0.13, y = 2.15 + Math.floor(k / per) * 1.05, tall = 0.5 + r() * 0.3;
          S.box(x, y, z - deep + 0.32, 0.05, tall, 0.14, tint(mul(FLOWERS[(folder < 0 ? 0 : folder) % FLOWERS.length], 0.7), r, 0.12));
          spots.push({ at: [x, y + tall / 2, z - deep + 0.45], reach: 0.22, plant: placed.has(note) ? placed.get(note) : -9, note, book: true });
        });
      });
    }

    const leaves = vao(() => {
      buffer(strip);
      attr(0, 2, 0, 0);
      buffer(B.f.subarray(0, B.n * FLOATS));
      const st = FLOATS * 4;
      attr(1, 3, st, 0, 1);
      attr(2, 3, st, 12, 1);
      attr(3, 3, st, 24, 1);
      attr(4, 4, st, 36, 1);
      attr(5, 4, st, 52, 1);
      buffer(B.c.subarray(0, B.n * 4));
      attr(6, 4, 4, 0, 1, gl.UNSIGNED_BYTE, true);
    });
    const GRASS = small ? 26000 : 72000;
    const seeds = new Float32Array(GRASS * 4);
    const rg = seeded("grass");
    for (let i = 0; i < seeds.length; i++) seeds[i] = rg();
    const lawn = vao(() => {
      buffer(strip);
      attr(0, 2, 0, 0);
      buffer(seeds);
      attr(1, 4, 16, 0, 1);
    });
    const solidData = new Float32Array(S.v);
    const solids = vao(() => {
      buffer(solidData);
      attr(0, 3, 48, 0);
      attr(1, 3, 48, 12);
      attr(2, 3, 48, 24);
      attr(3, 3, 48, 36);
    });
    // The sky: Notes that link to each other, laid out so that linked ones lie near and the rest keep apart.
    const sky = { stars: null, lines: null, n: 0, m: 0 };
    {
      const linked = [];
      const pairs = [];
      notes.forEach((note, i) => (note[6] || []).forEach((j) => j !== i && notes[j] && pairs.push([i, j])));
      const at = new Map();
      const r = seeded("sky");
      for (const [i, j] of pairs) for (const k of [i, j]) if (!at.has(k)) at.set(k, [(r() - 0.5) * 2.2, 0.32 + r() * 0.55]);
      const all = [...at.entries()];
      for (let turn = 0; turn < 70; turn++) {
        for (const [i, p] of all) {
          for (const [j, q] of all) {
            if (i === j) continue;
            const dx = p[0] - q[0], dy = p[1] - q[1], d2 = dx * dx + dy * dy + 1e-4;
            p[0] += (dx / d2) * 0.0006;
            p[1] += (dy / d2) * 0.0006;
          }
        }
        for (const [i, j] of pairs) {
          const p = at.get(i), q = at.get(j), dx = q[0] - p[0], dy = q[1] - p[1], far = Math.hypot(dx, dy) || 1, pull = (far - 0.13) * 0.12;
          p[0] += (dx / far) * pull; p[1] += (dy / far) * pull;
          q[0] -= (dx / far) * pull; q[1] -= (dy / far) * pull;
        }
        for (const [, p] of all) {
          p[0] = clamp(p[0], -1.25, 1.25);
          p[1] = clamp(p[1], 0.3, 0.95);
        }
      }
      const toSky = ([az, el]) => [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
      const points = [], strokes = [];
      for (const [i, p] of all) {
        const d = toSky(p);
        points.push(...d);
        const star = { at: [0, -1e4, 0], dir: d, reach: 13, plant: placed.has(notes[i]) ? placed.get(notes[i]) : -9, note: notes[i], star: true };
        linked.push(star);
        spots.push(star);
      }
      for (const [i, j] of pairs) strokes.push(...toSky(at.get(i)), ...toSky(at.get(j)));
      const dirs = (list) => vao(() => {
        buffer(new Float32Array(list));
        attr(0, 3, 0, 0);
      });
      sky.stars = dirs(points);
      sky.lines = dirs(strokes);
      sky.n = points.length / 3;
      sky.m = strokes.length / 3;
      sky.spots = linked;
    }
    {
      const newest = spots.find((spot) => spot.note === notes[0] && spot.bed !== undefined) || spots.find((spot) => spot.note === notes[0] && !spot.star);
      guide.to = newest ? newest.at : null;
      if (newest) spots.push({ at: guide.at, reach: 0.7, plant: newest.plant, note: notes[0] });
      if (notes.length > 1) spots.push({ at: [-(HALF - 1.5), 1.7, ZC - (HALF - 1.5)], reach: 0.8, plant: -9, note: ["", "Any note at all", -1, 0, 0], random: true });
    }
    // What a search has found, one texel for each plant, read by the shader that draws the leaves.
    const found = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, found);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 512, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const bedData = new Float32Array(64);
    let bedN = 0;
    beds.forEach((b) => b && bedData.set([b.x, b.z, b.hx, b.hz], bedN++ * 4));

    return { sky, found, P, screen, square2, leaves, lawn, solids, solidN: solidData.length / 12, blades: B.n, mirrored, GRASS, ROWS, bedData, bedN, flies: small ? 46 : 90, size: null };
  };

  /* ---------- The walk ---------- */

  // vw and vh are the window, for where the page is. cw and ch are the canvas, which on a phone
  // is as tall as the screen with the address bar away, so the bar coming and going redraws nothing.
  let vw = 1, vh = 1, cw = 1, ch = 1, tall = false;
  let keys = [];
  const frameUp = () => {
    vw = window.innerWidth;
    vh = window.innerHeight;
    const box = canvas.getBoundingClientRect();
    cw = box.width || vw;
    ch = box.height || vh;
    tall = cw / ch < 0.9;
    const top = (el) => el.getBoundingClientRect().top + window.scrollY;
    const end = Math.max(doc.documentElement.scrollHeight - vh, 1);
    keys = [{ y: 0, pos: [0, 1.5, 10], at: [0, tall ? 3.2 : 2.6, -60], shift: tall ? 0.1 : 0.16 }];
    for (let i = 0; i < STATIONS; i++) {
      const el = stationEls[i];
      const z = Z0 - i * STEP;
      const s = sideOf(i);
      const plant = [s * POT_X, tall ? 1.55 : 1.5, z];
      const ahead = [0, 1.2, z - 16];
      keys.push({
        y: top(el) + el.offsetHeight / 2 - vh / 2,
        pos: tall ? [-s * 0.5, 1.75, z + 5.6] : [-s * 0.55, 1.55, z + 4.7],
        at: lerp3(ahead, plant, tall ? 0.93 : 0.5),
        shift: tall ? -0.42 : 0,
      });
    }
    // Far enough back, and high enough, to hold every bed.
    const half = Math.atan(Math.tan(fovy() / 2) * (cw / ch));
    const far = clamp((HALF * 1.7) / Math.tan(half), 38, tall ? 62 : 84);
    const lastY = keys[keys.length - 1].y;
    keys.push({ y: mix(lastY, end, 0.45), pos: [0, 6, Z_END + 9], at: [0, 1, ZC + 4], shift: tall ? -0.2 : -0.05 });
    keys.push({ y: end, pos: [0, far * 0.44, ZC + far * 0.9], at: [0, 0, ZC - (tall ? 4 : 9)], shift: tall ? -0.32 : 0, over: 1 });
    for (let i = 1; i < keys.length; i++) keys[i].y = Math.max(keys[i].y, keys[i - 1].y + 1);
  };
  const fovy = () => (tall ? 1.05 : 0.82);

  /** The view for a place down the page: a smooth line through the keys. */
  const shot = (y) => {
    let i = 0;
    while (i < keys.length - 2 && y > keys[i + 1].y) i++;
    const a = keys[i], b = keys[i + 1];
    const t = clamp((y - a.y) / (b.y - a.y), 0, 1);
    const before = keys[Math.max(i - 1, 0)], after = keys[Math.min(i + 2, keys.length - 1)];
    const spline = (p0, p1, p2, p3) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    const through = (k) => [0, 1, 2].map((c) => spline(before[k][c], a[k][c], b[k][c], after[k][c]));
    return { pos: through("pos"), at: through("at"), shift: mix(a.shift, b.shift, t * t * (3 - 2 * t)), over: (a.over || 0) * (1 - t) + (b.over || 0) * t };
  };

  /* ---------- Each frame ---------- */

  const cam = { pos: [0, 1.5, 10], at: [0, 2.6, -60], shift: 0, over: 0 };
  const growth = new Float32Array(12);
  const ptr = { x: 0, y: 0, on: 0, gx: 0, gz: 0, lean: [0, 0], seen: false };
  let hot = { plant: -9, amount: 0, spot: null };
  let scale = small ? 0.85 : 1;
  /* ---------- Sound ---------- */

  // No music and no recordings: water, wind, birds or crickets, and someone humming to themselves, all made
  // here from noise and a few oscillators. Silent until asked for, and silent again whenever the page is hidden.
  const sound = (() => {
    let ctx = null, master, life, water, fount, wind, voice, hum, noiseData, timer = 0, isNight = 0, degree = 2;
    const next = { bird: 0, cricket: 0, hum: 0, koel: 6, owl: 9, frog: 3, gust: 5 };
    let rainGain, waterSide, fountSide, wet = 0, pool = 0;
    /** A short sound made of noise: what kind of filter, where, how loud, and how long it takes to come and go. */
    const burst = (type, at, q, loud, rise, fall, when = 0, to = 0) => {
      const now = ctx.currentTime + when, n = noise(), f = filter(type, at, q), g = gain(0);
      chain(n, f, g, master);
      if (to) f.frequency.exponentialRampToValueAtTime(to, now + rise + fall);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(loud, now + rise);
      g.gain.exponentialRampToValueAtTime(0.0001, now + rise + fall);
      n.stop(now + rise + fall + 0.05);
    };
    const gain = (v) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const filter = (type, at, q) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = at;
      f.Q.value = q;
      return f;
    };
    const noise = () => {
      const n = ctx.createBufferSource();
      n.buffer = noiseData;
      n.loop = true;
      n.start();
      return n;
    };
    const chain = (...nodes) => nodes.reduce((a, b) => (a.connect(b), b));
    const make = () => {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      noiseData = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseData.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      master = gain(0);
      master.connect(ctx.destination);
      life = chain(gain(1), master);
      water = gain(0);
      const side = () => (ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1));
      waterSide = side();
      fountSide = side();
      chain(noise(), filter("bandpass", 900, 0.7), water, waterSide, master);
      fount = gain(0);
      chain(noise(), filter("highpass", 2600, 0.7), fount, fountSide, master);
      wind = gain(0);
      const air = filter("lowpass", 320, 0.5);
      chain(noise(), air, wind, master);
      rainGain = gain(0);
      chain(noise(), filter("highpass", 1700, 0.5), filter("lowpass", 9000, 0.5), rainGain, master);
      const gust = ctx.createOscillator();
      gust.frequency.value = 0.09;
      chain(gust, gain(150), air.frequency);
      gust.start();
      // The hum: a buzz like the voice's, through the two resonances of a closed mouth, with a little waver.
      voice = ctx.createOscillator();
      voice.type = "sawtooth";
      voice.frequency.value = 196;
      const waver = ctx.createOscillator();
      waver.frequency.value = 5.1;
      chain(waver, gain(1.2), voice.frequency);
      waver.start();
      hum = gain(0);
      const mouth = chain(voice, filter("lowpass", 1100, 0.7));
      chain(mouth, filter("bandpass", 310, 5), hum);
      chain(mouth, filter("bandpass", 880, 7), gain(0.35), hum);
      hum.connect(master);
      voice.start();
    };
    const chirp = (at, from, to, long, loud, side) => {
      const o = ctx.createOscillator(), g = gain(0);
      o.frequency.setValueAtTime(from, at);
      o.frequency.exponentialRampToValueAtTime(to, at + long * 0.6);
      o.frequency.exponentialRampToValueAtTime(from * 0.9, at + long);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(loud, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + long);
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
      if (pan.pan) pan.pan.value = side;
      chain(o, g, pan, life);
      o.start(at);
      o.stop(at + long + 0.03);
    };
    // Five notes and their octave, so that whatever is hummed sits easily. It wanders by a step at a time.
    const NOTES = [0, 2, 4, 7, 9, 12, 14];
    /** A little of what comes next is laid out ahead of time, a few times a second. */
    const plan = () => {
      const now = ctx.currentTime;
      if (next.bird < now + 0.4) {
        if (next.bird < now) next.bird = now + 0.4;
        if (isNight < 0.8) {
          const pitch = 2400 + Math.random() * 2200, side = Math.random() * 1.6 - 0.8, many = 2 + Math.floor(Math.random() * 4);
          for (let k = 0; k < many; k++) chirp(next.bird + k * (0.09 + Math.random() * 0.05), pitch * (1 + 0.06 * k), pitch * (1.25 + Math.random() * 0.3), 0.07 + Math.random() * 0.05, 0.11 * (1 - isNight), side);
        }
        next.bird += 1.2 + Math.random() * 4.5;
      }
      if (next.cricket < now + 0.4) {
        if (next.cricket < now) next.cricket = now + 0.1;
        if (isNight > 0.2) for (let k = 0; k < 3; k++) chirp(next.cricket + k * 0.036, 4300, 4360, 0.022, 0.045 * isNight, Math.random() < 0.5 ? -0.6 : 0.5);
        next.cricket += 0.5 + Math.random() * 0.08;
      }
      if (now > next.hum) {
        let at = now + 0.2;
        const many = 3 + Math.floor(Math.random() * 4);
        for (let k = 0; k < many; k++) {
          degree = clamp(degree + Math.floor(Math.random() * 3) - 1, 0, NOTES.length - 1);
          voice.frequency.setTargetAtTime(196 * Math.pow(2, NOTES[degree] / 12), at, 0.07);
          hum.gain.setTargetAtTime(0.24, at, 0.25);
          at += 1.1 + Math.random() * 1.5;
        }
        hum.gain.setTargetAtTime(0, at, 0.5);
        next.hum = at + 4 + Math.random() * 7;
      }
      // A koel by day: the same rising call, a little higher each time, as it does.
      if (now > next.koel) {
        if (isNight < 0.3 && wet < 0.5) {
          const side = Math.random() * 1.6 - 0.8, many = 4 + Math.floor(Math.random() * 3);
          for (let k = 0; k < many; k++) chirp(now + 0.2 + k * 0.52, 880 * Math.pow(1.045, k), 1420 * Math.pow(1.045, k), 0.36, 0.05, side);
        }
        next.koel = now + 14 + Math.random() * 22;
      }
      // An owl at night: one hoot, then two close together.
      if (now > next.owl) {
        if (isNight > 0.6 && wet < 0.5) {
          const side = Math.random() * 1.6 - 0.8;
          [0, 0.62, 0.86].forEach((at, k) => chirp(now + 0.3 + at, 345, 350, k === 1 ? 0.16 : 0.34, 0.07, side));
        }
        next.owl = now + 13 + Math.random() * 20;
      }
      // Frogs by the pool at night, and louder in the rain.
      if (now > next.frog) {
        const loud = isNight * Math.max(pool, wet * 0.6);
        if (loud > 0.12) {
          const pitch = 430 + Math.random() * 180, side = Math.random() * 1.4 - 0.7, many = 4 + Math.floor(Math.random() * 5);
          for (let k = 0; k < many; k++) chirp(now + 0.1 + k * 0.05, pitch, pitch * 1.12, 0.035, 0.05 * loud, side);
        }
        next.frog = now + 1.2 + Math.random() * 3.5;
      }
      // Now and then the wind gets up and the leaves say so.
      if (now > next.gust) {
        burst("bandpass", 3200 + Math.random() * 1500, 0.8, 0.045, 1.1, 1.8);
        next.gust = now + 7 + Math.random() * 12;
      }
    };
    const api = {
      on: false,
      set(on) {
        api.on = on;
        store.set("sound", on ? "on" : "off");
        if (on) {
          if (!ctx) make();
          ctx.resume();
          master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.6);
          if (!timer) timer = setInterval(plan, 200);
        } else if (ctx) {
          master.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
          clearInterval(timer);
          timer = 0;
          setTimeout(() => !api.on && ctx.suspend(), 800);
        }
      },
      /** How the garden sounds from where the visitor stands, at this hour. */
      mix(nightNow, hourNow, byFountain, rainNow, fountAt, waterAt, byWater) {
        if (!ctx || !api.on) return;
        isNight = nightNow * (1 - hourNow * 0.6);
        wet = rainNow;
        pool = byFountain;
        const now = ctx.currentTime;
        rainGain.gain.setTargetAtTime((SEASON === 3 ? 0.03 : 0.16) * rainNow, now, 0.6);
        // The fountain and the canal are heard from where they are: nearer is louder, and to one side is to one side.
        if (fountSide.pan) fountSide.pan.setTargetAtTime(fountAt, now, 0.2);
        if (waterSide.pan) waterSide.pan.setTargetAtTime(waterAt, now, 0.2);
        water.gain.setTargetAtTime(0.02 + 0.07 * byWater, now, 0.5);
        fount.gain.setTargetAtTime(0.012 + 0.14 * byFountain, now, 0.4);
        wind.gain.setTargetAtTime(0.1, now, 1);
      },
      hidden(is) {
        if (ctx && api.on) is ? ctx.suspend() : ctx.resume();
      },
      splash() {
        if (ctx && api.on) burst("bandpass", 1500, 1.2, 0.4, 0.01, 0.5);
      },
      /** A foot coming down, while wandering. */
      step() {
        if (ctx && api.on) burst("lowpass", 420 + Math.random() * 160, 0.7, 0.16, 0.01, 0.11);
      },
      /** Something let go into the air: a rush that climbs. */
      whoosh() {
        if (ctx && api.on) burst("bandpass", 380, 1.4, 0.16, 0.25, 0.7, 0, 1900);
      },
      /** Thunder: a crack, then a long way of rolling off. */
      thunder(after) {
        if (!ctx || !api.on) return;
        burst("lowpass", 900, 0.5, 0.5, 0.02, 0.35, after);
        burst("lowpass", 130, 0.6, 0.7, 0.25, 4.5, after + 0.05);
        burst("lowpass", 90, 0.6, 0.4, 0.6, 3, after + 1.6);
      },
    };
    return api;
  })();

  let fromTop = true;
  let hour = 0; // how far through its stretch of time the garden is, from 0 to 1
  let skyAt = 0; // when the clock was last looked at
  let night = -1; // 1 for night, 0 for day, and between them while one turns into the other
  let surge = 0; // the fountain, after it has been touched
  let raining = false, rain = 0, flash = 0, strike = 0, strode = 0;
  const trod = [0, 0];
  const roam = { on: false, amount: 0, x: 0, z: 0, yaw: 0, pitch: 0, to: null };
  const held = { up: 0, down: 0, left: 0, right: 0 };
  const gaze = { yaw: 0, pitch: 0, held: false, at: 0 };
  const lastView = { ivp: null, eye: null };
  const bedHot = { on: false, amount: 0, run: [-9, -9] };
  const splash = [0, 0, -99, 0];
  const seek = { on: false, amount: 0 };
  const tour = { on: false, y: 0, leg: 0 };
  // The way the tour goes on foot: by the pool, past the beds, in at the pavilion's door, up its stair, and out onto the roof.
  const TOUR = [[3, ZC + 9], [-8, ZC + 3], [-6, ZC - 9], [0, Z_PAV + 7], [0, Z_PAV + 0.5], [8, Z_PAV + 1], [12.4, Z_PAV + 3.3], [12.4, Z_PAV - 3.2], [6, Z_PAV - 2.6], [3, Z_PAV + 2.6]];
  let wander = () => {};
  let sync = () => {};
  const guide = { at: [0, 2, 0], to: null };
  const afloat = new Float32Array(18).fill(-1);
  const aloft = new Float32Array(18).fill(-1);
  /** The garden has walls, and wandering stops at them. */
  /** How high the ground is underfoot: the garden, the pavilion's floor, its stair, its roof. */
  const floorAt = (x, z, was) => {
    const dz = z - Z_PAV;
    if (x > 11.3 && x < 13.5 && Math.abs(dz) < 3.7) return mix(0.9, 8.2, clamp((3.4 - dz) / 6.6, 0, 1));
    if (Math.abs(x) < 11.9 && Math.abs(dz) < 3.6) return was > 5 ? 8.2 : 0.9;
    return Math.abs(x) < 13.5 && Math.abs(dz) < 5 ? 0.9 : 0;
  };
  const within = (x, z) => {
    z = clamp(z, Z_PAV - 3.3, 11);
    const wide = z > Z_END + 0.5 ? 12.4 : z < Z_PAV + 5 ? 13.3 : HALF + 0.8;
    return [clamp(x, -wide, wide), z];
  };
  let lean = false; // the last resort of a slow device: no reflections in the water, half the grass
  let vp = null;
  let clock = 0;
  let orbit = 0;

  const resize = () => {
    // No more pixels than the eye gets something for: a phone's screen has more than its battery should pay for.
    let dpr = Math.min(window.devicePixelRatio || 1, 2) * scale;
    dpr *= Math.min(1, Math.sqrt((small ? 1.7e6 : 4.6e6) / (cw * ch * dpr * dpr)));
    const w = Math.max(8, Math.round(cw * dpr)), h = Math.max(8, Math.round(ch * dpr));
    if (G.size && G.size.w === w && G.size.h === h) return;
    if (G.size) G.size.free.forEach((t) => t.free());
    canvas.width = w;
    canvas.height = h;
    const samples = Math.min(small ? 2 : 4, gl.getParameter(gl.MAX_SAMPLES));
    const scene = target(w, h, true, samples);
    const part = (n) => [Math.max(1, w >> n), Math.max(1, h >> n)];
    const refl = target(...part(1), true, 0);
    const blooms = [target(...part(1)), target(...part(2)), target(...part(3))];
    const rays = target(...part(2));
    G.size = { w, h, scene, refl, blooms, rays, free: [scene, refl, rays, ...blooms] };
  };

  const draw = (dt) => {
    resize();
    const { P, size } = G;
    const aspect = size.w / size.h;

    // Where the page is, and so where the walk has got to.
    // The tour walks the page for someone who only wants to watch: down the canal by scrolling it, then on foot
    // round the beds, into the pavilion and up to its roof.
    if (tour.on) {
      const end = doc.documentElement.scrollHeight - vh;
      if (!roam.on && tour.y < end - 1) {
        tour.y = Math.min(end, tour.y + (end / 95) * dt);
        window.scrollTo(0, tour.y);
      } else if (!roam.on) {
        wander(true);
        tour.leg = 0;
      } else if (!roam.to) {
        const next = TOUR[tour.leg++];
        if (next) roam.to = [next[0], next[1]];
        else {
          tour.on = false;
          sync();
        }
      } else {
        // On foot, the tour looks where it is going, and at the last turns to look back over the garden.
        const to = tour.leg >= TOUR.length ? Math.PI : Math.atan2(roam.to[0] - roam.x, -(roam.to[1] - roam.z));
        roam.yaw += Math.atan2(Math.sin(to - roam.yaw), Math.cos(to - roam.yaw)) * (1 - Math.exp(-dt * 1.4));
        roam.pitch *= Math.exp(-dt);
      }
      wake();
    }
    let want = shot(still ? 0 : window.scrollY);
    // A search is answered across all the beds at once, so while there is one the view is the one over the whole garden.
    if (seek.on && !roam.on && !still) want = { ...keys[keys.length - 1] };
    if (roam.on) {
      // Wandering: the view is wherever the visitor has walked to, looking wherever they have turned.
      roam.yaw += (held.right - held.left) * dt * 1.5;
      const step = held.up - held.down;
      if (step) {
        roam.x += Math.sin(roam.yaw) * step * 3.4 * dt;
        roam.z -= Math.cos(roam.yaw) * step * 3.4 * dt;
        roam.to = null;
      } else if (roam.to) {
        const dx = roam.to[0] - roam.x, dz = roam.to[1] - roam.z, far = Math.hypot(dx, dz);
        if (far < 0.25) roam.to = null;
        else {
          const pace = tour.on ? 2.4 : 4.5;
          roam.x += (dx / far) * Math.min(far, pace * dt);
          roam.z += (dz / far) * Math.min(far, pace * dt);
        }
      }
      [roam.x, roam.z] = within(roam.x, roam.z);
      const level = Math.cos(roam.pitch);
      roam.h = floorAt(roam.x, roam.z, roam.h || 0);
      const stand = [roam.x, roam.h + 1.65, roam.z];
      want = { pos: stand, at: add(stand, [Math.sin(roam.yaw) * level * 10, Math.sin(roam.pitch) * 10, -Math.cos(roam.yaw) * level * 10]), shift: 0, over: 0 };
      if (step || roam.to || held.left || held.right) wake();
    }
    roam.amount = mix(roam.amount, roam.on ? 1 : 0, still ? 1 : 1 - Math.exp(-dt * 3));
    // A look to one side, by dragging, lasts a moment after the hand lets go and then comes back to the path.
    if (!gaze.held && performance.now() - gaze.at > 2500) {
      gaze.yaw *= Math.exp(-dt * 1.6);
      gaze.pitch *= Math.exp(-dt * 1.6);
    }
    const ease = still ? 1 : 1 - Math.exp(-dt * (roam.on ? 7 : 4.2));
    cam.pos = lerp3(cam.pos, want.pos, ease);
    cam.at = lerp3(cam.at, want.at, ease);
    cam.shift = mix(cam.shift, want.shift, ease);
    cam.over = mix(cam.over, want.over, ease);
    ptr.lean[0] = mix(ptr.lean[0], ptr.x * ptr.on, 1 - Math.exp(-dt * 3));
    ptr.lean[1] = mix(ptr.lean[1], ptr.y * ptr.on, 1 - Math.exp(-dt * 3));
    orbit += dt * cam.over;
    const swing = Math.sin(orbit * 0.07) * 0.2 * cam.over * (1 - roam.amount);
    // The page opens from above and behind the gate, and comes down to it.
    const arriving = still || !fromTop ? 0 : Math.pow(1 - smooth(0, 3.4, clock), 2);
    const eye = add(cam.pos, [ptr.lean[0] * 0.5 + Math.sin(swing) * (cam.pos[2] - ZC), ptr.lean[1] * -0.22 + Math.sin(clock * 0.23) * 0.03 + arriving * 3.2, (Math.cos(swing) - 1) * (cam.pos[2] - ZC) + arriving * 10]);
    const proj = perspective(fovy(), aspect, 0.2, 700, cam.shift);
    let gazeAt = cam.at;
    if (!roam.on && (Math.abs(gaze.yaw) > 1e-3 || Math.abs(gaze.pitch) > 1e-3)) {
      const d = norm(sub(cam.at, eye));
      const yaw = Math.atan2(d[0], -d[2]) + gaze.yaw, pitch = clamp(Math.asin(d[1]) + gaze.pitch, -1.2, 1.2);
      gazeAt = add(eye, [Math.sin(yaw) * Math.cos(pitch) * 10, Math.sin(pitch) * 10, -Math.cos(yaw) * Math.cos(pitch) * 10]);
    }
    const view = lookAt(eye, gazeAt);
    vp = mat(proj, view);
    const ivp = invert(vp);
    lastView.ivp = ivp;
    lastView.eye = eye;
    const right = [view[0], view[4], view[8]], up = [view[1], view[5], view[9]];

    // How far the walk has come is what hour it is.
    const walked = clamp((6 - cam.pos[2]) / (6 - Z_END), 0, 1);
    // Someone wandering keeps the hour they set out at.
    // By the clock, the garden is at the visitor's hour and the walk only moves it on a little.
    if (clock - skyAt > 20 || skyAt === 0) {
      skyAt = clock || 1e-6;
      skyNow = sky();
      if (root.dataset.theme !== skyNow.theme) root.dataset.theme = skyNow.theme;
    }
    const crossed = still ? 0 : smooth(0.08, 1, Math.max(walked, cam.over) * 0.72 + cam.over * 0.28);
    if (!roam.on) hour = skyNow.at < 0 ? crossed : clamp(skyNow.at + crossed * 0.4, 0, 1);
    // Night and day are the visitor's to choose, and one turns into the other over a few seconds.
    const dark = lookName() === "dark" ? 1 : 0;
    night = still || night < 0 ? dark : mix(night, dark, 1 - Math.exp(-dt * 1.1));
    if (Math.abs(night - dark) < 0.004) night = dark;
    else wake();
    const look = night === 0 || night === 1 ? lookAtHour(LOOKS[night ? "dark" : "light"], hour) : lookAtHour([lookAtHour(LOOKS.light, hour), lookAtHour(LOOKS.dark, hour)], night * night * (3 - 2 * night));
    surge *= Math.exp(-dt * 0.7);
    bedHot.amount = mix(bedHot.amount, bedHot.on ? 1 : 0, 1 - Math.exp(-dt * 6));
    look.mist = [look.mist[0] * YEAR.mist, look.mist[1]];
    look.sunCol = look.sunCol.map((v, i) => v * YEAR.light[i]);
    // Rain comes on over a few seconds and goes the same way. Under it the sky is grey, whatever the hour.
    rain = still ? (raining ? 1 : 0) : mix(rain, raining ? 1 : 0, 1 - Math.exp(-dt * 0.7));
    if (Math.abs(rain - (raining ? 1 : 0)) < 0.004) rain = raining ? 1 : 0;
    else wake();
    if (rain > 0) {
      const dim = look.env[2] > 0.5;
      const grey = dim ? [0.06, 0.085, 0.1] : [0.5, 0.54, 0.58];
      for (const key of ["zen", "hor", "fog"]) look[key] = lerp3(look[key], mul(grey, key === "zen" ? 0.8 : 1), rain * (dim ? 0.6 : 0.78));
      // A wet night would be a black one, so the clouds are let to hold a little light of their own.
      look.sunCol = mul(look.sunCol, 1 - (dim ? 0.25 : 0.5) * rain);
      if (dim) look.amb = look.amb.map((v) => v * (1 + 0.35 * rain));
      look.glow = mul(look.glow, 1 - 0.75 * rain);
      look.disc = mul(look.disc, 1 - 0.85 * rain);
      look.env = [look.env[0] * (1 + rain), look.env[1] * (1 - rain), look.env[2], look.env[3]];
      look.mist = [look.mist[0] * (1 + rain), look.mist[1]];
      look.fly *= 1 - rain;
      look.wings *= 1 - rain;
      look.rays *= 1 - rain;
      look.dawn *= 1 - rain;
      // Lightning, now and then, and its thunder a moment after.
      if (rain > 0.7 && !still && SEASON !== 3 && clock > strike) {
        strike = clock + 8 + Math.random() * 16;
        flash = 1;
        sound.thunder(0.6 + Math.random() * 2.2);
      }
      flash *= Math.exp(-dt * 7);
      if (flash > 0.01) {
        const lit = flash * (0.6 + 0.4 * Math.sin(clock * 60));
        look.amb = look.amb.map((v) => v + lit * 0.9);
        look.zen = look.zen.map((v) => v + lit * 0.35);
        look.hor = look.hor.map((v) => v + lit * 0.5);
        wake();
      }
    }
    // Footsteps, while wandering: one for each stride actually taken.
    if (roam.on) {
      strode += Math.hypot(cam.pos[0] - trod[0], cam.pos[2] - trod[1]);
      if (strode > 1.25) {
        strode = 0;
        sound.step();
      }
    }
    trod[0] = cam.pos[0];
    trod[1] = cam.pos[2];
    {
      const face = norm([cam.at[0] - cam.pos[0], 0, cam.at[2] - cam.pos[2]]);
      const toFount = [-eye[0], ZC - eye[2]], far = Math.hypot(toFount[0], toFount[1]) || 1;
      // How far to the right of where the visitor is looking a thing lies, from -1 to 1.
      const rightOf = (dx, dz) => clamp((-dx * face[2] + dz * face[0]) * 0.85, -1, 1);
      sound.mix(look.env[2], hour, 1 / (1 + (far * far) / 90), rain, rightOf(toFount[0] / far, toFount[1] / far), rightOf(-Math.sign(eye[0]), 0) * Math.min(1, Math.abs(eye[0]) / 0.6), 1 / (1 + Math.abs(eye[0]) / 5));
    }

    for (let i = 0; i < STATIONS; i++) {
      const z = Z0 - i * STEP;
      const g = Math.max(0.16, smooth(z + 17, z + 5.4, cam.pos[2]));
      growth[i] = still ? Math.max(g, 0.5) : g;
    }

    // The pointer, on the ground: leaves lean from it, and the water rings.
    if (ptr.seen) {
      const far = [0, 1, 2].map((c) => (ivp[c] * ptr.x + ivp[4 + c] * -ptr.y + ivp[8 + c] + ivp[12 + c]) / (ivp[3] * ptr.x + ivp[7] * -ptr.y + ivp[11] + ivp[15]));
      const rd = norm(sub(far, eye));
      if (rd[1] < -0.01) {
        const t = -(eye[1] - 0.25) / rd[1];
        ptr.gx = eye[0] + rd[0] * t;
        ptr.gz = eye[2] + rd[2] * t;
      }
    }
    hot.amount = mix(hot.amount, hot.spot ? 1 : 0, 1 - Math.exp(-dt * 8));
    const push = ptr.on * Math.min(ptr.stir || 0, 1);
    ptr.stir = (ptr.stir || 0) * Math.exp(-dt * 1.6);

    const shared = (pr, mirror) => {
      const u = pr.u;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(u.uVP, false, vp);
      gl.uniform1f(u.uMirror, mirror);
      gl.uniform3fv(u.uCam, eye);
      gl.uniform1f(u.uT, clock);
      gl.uniform3fv(u.uSun, look.sun);
      gl.uniform3fv(u.uSunCol, look.sunCol);
      gl.uniform3fv(u.uAmb, look.amb);
      gl.uniform3fv(u.uZen, look.zen);
      gl.uniform3fv(u.uHor, look.hor);
      gl.uniform3fv(u.uGlow, look.glow);
      gl.uniform3fv(u.uFogCol, look.fog);
      gl.uniform3fv(u.uDisc, look.disc);
      gl.uniform3fv(u.uWater, look.water);
      gl.uniform3fv(u.uMoon, look.moon);
      gl.uniform2fv(u.uMist, look.mist);
      gl.uniform3fv(u.uOrb, look.orb);
      gl.uniform1f(u.uDawn, look.dawn);
      gl.uniform1f(u.uRain, rain);
      gl.uniform1f(u.uSnow, SEASON === 3 ? 1 : 0);
      gl.uniform4fv(u.uSeason, YEAR.lawn);
      gl.uniform3fv(u.uGuide, guide.at);
      gl.uniform3fv(u.uFall, YEAR.fall);
      gl.uniform1f(u.uSeek, seek.amount);
      if (u.uFound) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, G.found);
        gl.uniform1i(u.uFound, 3);
      }
      gl.uniform4f(u.uEnv, look.env[0], look.env[1] * (1.5 - 0.5 * look.moon[2]), look.env[2], look.env[3]);
      gl.uniform4f(u.uLay, Z_END, ZC, HALF, Z_PAV);
      gl.uniform4f(u.uLamp, Z0, STEP, Math.max(STATIONS, 1), look.lamp);
      gl.uniform1fv(u.uGrow, growth);
      gl.uniform4f(u.uOver, still ? 1 : Math.max(cam.over, roam.amount), 0, 0, 0);
      gl.uniform3f(u.uBed, bedHot.run[0], bedHot.run[1], bedHot.amount);
      gl.uniform4f(u.uSplash, splash[0], splash[1], splash[2], splash[3]);
      gl.uniform2f(u.uHot, hot.plant, hot.amount);
      gl.uniform4f(u.uPtr, ptr.gx, ptr.gz, 1.5, push);
      gl.uniform3f(u.uWind, 0.8, 0.45, still ? 0 : 0.07);
      gl.uniform4fv(u.uBeds, G.bedData);
      gl.uniform1i(u.uBedN, G.bedN);
      gl.uniform3fv(u.uArch, look.arch);
      return u;
    };
    const forward = norm([gazeAt[0] - eye[0], 0, gazeAt[2] - eye[2]]);
    const flyAt = [mix(eye[0] + forward[0] * 12, 0, cam.over), mix(eye[2] + forward[2] * 12, ZC, cam.over)];
    // The guide keeps a few steps ahead of someone wandering, on the way to the newest Note's flower, and waits there.
    if (guide.to) {
      let goal = add(guide.to, [0, 0.9, 0]);
      if (roam.on) {
        const way = sub(guide.to, cam.pos), far = Math.hypot(way[0], way[2]);
        if (far > 5) goal = [cam.pos[0] + (way[0] / far) * 5, 1.5, cam.pos[2] + (way[2] / far) * 5];
      }
      const drift = [Math.sin(clock * 1.3) * 0.25, Math.sin(clock * 2.1) * 0.12, Math.cos(clock * 1.7) * 0.25];
      const near = lerp3(guide.at, add(goal, drift), still ? 1 : 1 - Math.exp(-dt * 2.2));
      guide.at[0] = near[0]; guide.at[1] = near[1]; guide.at[2] = near[2];
    }
    // The stars are far enough off to stand still as the visitor moves, and can only be pointed at when they are out.
    const starry = look.env[1] * look.env[2] * (1 - rain);
    for (const star of G.sky.spots) {
      star.off = starry < 0.3;
      star.at = add(eye, mul(star.dir, 500));
    }
    seek.amount = mix(seek.amount, seek.on ? 1 : 0, still ? 1 : 1 - Math.exp(-dt * 4));
    const things = (mirror) => {
      shared(P.solid, mirror);
      gl.bindVertexArray(G.solids);
      gl.drawArrays(gl.TRIANGLES, 0, G.solidN);
      shared(P.blade, mirror);
      gl.bindVertexArray(G.leaves);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, G.ROWS * 2, mirror < 0 ? G.mirrored.to : G.blades);
    };
    const glows = (mirror) => {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      const u = shared(P.glow, mirror);
      gl.uniform3fv(u.uRight, right);
      gl.uniform3fv(u.uUp, up);
      gl.bindVertexArray(G.square2);
      gl.uniform4f(u.uFly, flyAt[0], flyAt[1], look.fly, cam.over);
      gl.uniform1f(u.uSurge, surge);
      gl.uniform3fv(u.uAfloat, afloat);
      gl.uniform3fv(u.uAloft, aloft);
      gl.uniform1i(u.uMode, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, G.flies);
      if (look.lamp > 0) {
        gl.uniform1i(u.uMode, 1);
        if (STATIONS > 0) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, STATIONS);
        gl.uniform1i(u.uMode, 2);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 11);
        gl.uniform1i(u.uMode, 3);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 8);
        gl.uniform1i(u.uMode, 4);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 14);
        gl.uniform1i(u.uMode, 6);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 6);
        gl.uniform1i(u.uMode, 7);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 6);
      }
      if (guide.to && mirror > 0) {
        gl.uniform1i(u.uMode, 9);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
      }
      if (rain > 0.02 && mirror > 0) {
        gl.uniform1i(u.uMode, 8);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round((lean ? 90 : small ? 170 : 420) * rain));
      }
      gl.uniform1i(u.uMode, 5);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lean ? 32 : 64);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);

    // What the water shows: the same garden, upside down, at half the size.
    gl.bindFramebuffer(gl.FRAMEBUFFER, size.refl.draw);
    gl.viewport(0, 0, size.refl.w, size.refl.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!lean) {
      things(-1);
      glows(-1);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, size.scene.draw);
    gl.viewport(0, 0, size.w, size.h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.depthFunc(gl.ALWAYS);
    const u = shared(P.world, 1);
    gl.uniformMatrix4fv(u.uIVP, false, ivp);
    gl.uniform2f(u.uRes, size.w, size.h);
    gl.uniform1f(u.uPx, (2 * Math.tan(fovy() / 2)) / size.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, size.refl.tex);
    gl.uniform1i(u.uRefl, 0);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, G.verse || G.found);
    gl.uniform1i(u.uVerse, 4);
    gl.uniform1f(u.uVerseOn, G.verse ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(G.screen);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LEQUAL);
    things(1);
    const ug = shared(P.grass, 1);
    const tile = clamp(26 + eye[1] * 1.6, 26, 60);
    gl.uniform3f(ug.uTile, eye[0] + forward[0] * tile * 0.42, eye[2] + forward[2] * tile * 0.42, tile);
    gl.bindVertexArray(G.lawn);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, G.ROWS * 2, lean ? G.GRASS >> 1 : G.GRASS);
    {
      const uw = shared(P.wing, 1);
      gl.uniform4f(uw.uFly, flyAt[0], flyAt[1], 0, 0);
      gl.bindVertexArray(G.square2);
      if (look.wings > 0.05) {
        gl.uniform1i(uw.uKind, 0);
        if (STATIONS > 0) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(look.wings * 8) * 2);
        gl.uniform1i(uw.uKind, 1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 14);
        gl.uniform1i(uw.uKind, 6);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 12);
      }
      if (night > 0.5 && rain < 0.5) {
        gl.uniform1i(uw.uKind, 5);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, small ? 10 : 16);
      }
      if (night < 0.5) {
        // By day, what was set on the water is a paper boat, and what was sent up is a kite.
        gl.uniform3fv(uw.uAfloat, afloat);
        gl.uniform3fv(uw.uAloft, aloft);
        gl.uniform1i(uw.uKind, 3);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 12);
        gl.uniform1i(uw.uKind, 4);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 6);
      }
      gl.uniform1i(uw.uKind, 2);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round((lean ? 0 : small ? 22 : 44) * YEAR.much));
      if (guide.to && night < 0.5) {
        gl.uniform1i(uw.uKind, 7);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 2);
      }
    }
    glows(1);
    if (starry > 0.05 && G.sky.n) {
      const us = shared(P.sky, 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.uniform4f(us.uInk, 0.55, 0.8, 0.7, starry * 0.55);
      gl.uniform1f(us.uDot, 0);
      gl.bindVertexArray(G.sky.lines);
      gl.drawArrays(gl.LINES, 0, G.sky.m);
      gl.uniform4f(us.uInk, 0.95, 1, 0.9, starry);
      gl.uniform1f(us.uDot, Math.max(7, size.h / 90));
      gl.bindVertexArray(G.sky.stars);
      gl.drawArrays(gl.POINTS, 0, G.sky.n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    if (size.scene.draw !== size.scene.fb) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, size.scene.draw);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, size.scene.fb);
      gl.blitFramebuffer(0, 0, size.w, size.h, 0, 0, size.w, size.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }

    // The glow round anything bright: shrink it, spread it, lay it back over.
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(G.screen);
    const pass = (pr, from, to, cut) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
      gl.viewport(0, 0, to ? to.w : size.w, to ? to.h : size.h);
      gl.useProgram(pr.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform1i(pr.u.uTex, 0);
      gl.uniform2f(pr.u.uTexel, 0.5 / from.w, 0.5 / from.h);
      if (pr.u.uCut) gl.uniform1f(pr.u.uCut, cut);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const [b1, b2, b3] = size.blooms;
    pass(P.down, size.scene, b1, 0.6);
    // The light's place on the screen. Off it, or behind the view, there are no shafts to draw.
    const lit = [0, 1, 2, 3].map((r) => vp[r] * look.sun[0] + vp[4 + r] * look.sun[1] + vp[8 + r] * look.sun[2]);
    const beam = lean || lit[3] <= 0 ? 0 : look.rays * smooth(2.2, 1.2, Math.max(Math.abs(lit[0] / lit[3]), Math.abs(lit[1] / lit[3])));
    gl.bindFramebuffer(gl.FRAMEBUFFER, size.rays.fb);
    gl.viewport(0, 0, size.rays.w, size.rays.h);
    if (beam > 0) {
      gl.useProgram(P.rays.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, b1.tex);
      gl.uniform1i(P.rays.u.uTex, 0);
      gl.uniform3f(P.rays.u.uRay, lit[0] / lit[3] * 0.5 + 0.5, lit[1] / lit[3] * 0.5 + 0.5, beam);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    pass(P.down, b1, b2, 0);
    pass(P.down, b2, b3, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    pass(P.up, b3, b2, 0);
    pass(P.up, b2, b1, 0);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, size.w, size.h);
    gl.useProgram(P.last.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, size.scene.tex);
    gl.uniform1i(P.last.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, b1.tex);
    gl.uniform1i(P.last.u.uBloom, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, size.rays.tex);
    gl.uniform1i(P.last.u.uRays, 2);
    gl.uniform4fv(P.last.u.uLook, look.look);
    gl.uniform1f(P.last.u.uExp, look.exp);
    gl.uniform1f(P.last.u.uT, still ? 0 : clock);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  };

  /* ---------- Names in the garden ---------- */

  const onScreen = (p) => {
    const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    if (w < 0.1) return null;
    return [((vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w * 0.5 + 0.5) * cw, (0.5 - (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w * 0.5) * ch, w];
  };
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const tag = doc.createElement("a");
  tag.className = "tag";
  tag.hidden = true;
  const tagName = doc.createElement("span");
  const tagDate = doc.createElement("time");
  tag.append(tagName, tagDate);

  /** Which Note's plant the pointer is over, if any. Only where no words are in the way. */
  const pick = (x, y, target) => {
    if (!vp || (target && target.closest && target.closest("a, button, .tools, .walk p, h1, h2, nav, footer"))) return null;
    let best = null, bestD = 1e9;
    for (const s of spots) {
      const at = onScreen(s.at);
      if (!at || s.off) continue;
      const reach = clamp((s.reach / at[2]) * ch * 0.9, 16, 150);
      const d = Math.hypot(at[0] - x, at[1] - y);
      if (d < reach && d / reach < bestD) {
        bestD = d / reach;
        best = s;
      }
    }
    return best;
  };
  const point = (spot) => {
    if (hot.spot === spot) return;
    hot.spot = spot;
    root.classList.toggle("g-hot", Boolean(spot));
    if (!spot) {
      tag.hidden = true;
      return;
    }
    hot.plant = spot.plant;
    hot.amount = 0;
    if (spot.el) {
      tag.hidden = true;
      return;
    }
    // The green lamp doesn't know which Note it will open until it is asked.
    if (spot.random) spot.note[0] = notes[Math.floor(Math.random() * notes.length)][0];
    const d = new Date(spot.note[3] * 86400000);
    tag.href = spot.note[0];
    tagName.textContent = spot.note[1];
    tagName.dir = "auto";
    tagDate.textContent = spot.random ? "" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    tag.hidden = false;
  };
  const names = [];
  let named = 0;
  const verseEl = doc.querySelector(".verse"), verseBy = doc.querySelector(".verse-by");
  /** Whether a name w wide and centred on x would lie across this box's words. */
  const across = (box, x, w) => box && Math.abs(x - (box.left + box.right) / 2) < (box.width + w) / 2 - 18;
  /** Folder names stand over their beds on a wide screen, once the view has risen. */
  const labels = () => {
    // Only when every folder has a bed to stand over: with more, they stay a list, so none goes missing.
    const show = (roam.on || (!tall && cw >= 880 && cam.over > 0.6)) && folderEls.length <= 16;
    root.classList.toggle("g-beds", show);
    if (show) {
      const placed = [];
      const vb = verseEl && verseEl.getBoundingClientRect(), bb = verseBy && verseBy.getBoundingClientRect();
      folderEls.forEach((el, i) => {
        const bed = beds[i];
        // Wandering, a bed's name shows once it is near enough to walk to.
        const indoors = roam.on && Math.abs(cam.pos[0]) < 11 && Math.abs(cam.pos[2] - Z_PAV) < 3.2 && cam.pos[1] < 6;
        const at = indoors ? bays[i] && onScreen(bays[i]) : bed && (!roam.on || Math.hypot(bed.x - cam.pos[0], bed.z - cam.pos[2]) < 48) && onScreen([bed.x, 2.4, bed.z]);
        el.hidden = !at;
        if (!at) return;
        // Two beds side by side would run their names together, so the later one steps down a line.
        const w = el.offsetWidth;
        let y = at[1];
        // The verse stands over the garden where the walk ends, and a name that would lie across it stands under it instead.
        if (across(vb, at[0], w) && y > vb.top && y < vb.bottom + 8) y = vb.bottom + 12;
        if (across(bb, at[0], w) && y > bb.top - 12 && y < bb.bottom + 10) y = bb.bottom + 12;
        for (const p of placed) if (Math.abs(p.x - at[0]) < (p.w + w) / 2 + 12 && Math.abs(p.y - y) < 18) y = p.y + 20;
        placed.push({ x: at[0], y, w });
        el.style.transform = `translate(${at[0].toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      });
    } else folderEls.forEach((el) => {
      el.hidden = false;
      el.style.transform = "";
    });
    // Wandering, the plants within a few steps say which Notes they are. A bed of two hundred doesn't speak all at once.
    // The books don't: they stand a hand apart, and their names would lie on top of each other. A book says its name when pointed at.
    if (roam.on ? counted % 12 === 0 || named !== 1 : named === 1) {
      named = roam.on ? 1 : 0;
      const here = !roam.on ? [] : spots.filter((spot) => !spot.el && !spot.book).map((spot) => [Math.hypot(spot.at[0] - cam.pos[0], spot.at[2] - cam.pos[2]), spot]).filter((e) => e[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, small ? 8 : 14);
      while (names.length < here.length) {
        const a = doc.createElement("a");
        a.className = "tag near";
        a.dir = "auto";
        doc.body.append(a);
        names.push(a);
      }
      names.forEach((a, k) => {
        a.spot = k < here.length ? here[k][1] : null;
        if (!a.spot) return (a.hidden = true);
        if (a.textContent !== a.spot.note[1]) a.textContent = a.spot.note[1];
        a.href = a.spot.note[0];
      });
    }
    names.forEach((a) => {
      const at = a.spot ? onScreen(add(a.spot.at, [0, 0.8, 0])) : null;
      a.hidden = !at;
      if (at) a.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -100%)`;
    });
    if (!tag.hidden && hot.spot) {
      const at = onScreen(add(hot.spot.at, [0, 0.9, 0]));
      if (at) tag.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -100%)`;
    }
  };

  /* ---------- Running ---------- */

  let raf = 0, last = 0, busy = 0, slow = 0, counted = 0, spent = 0, steps = 0, lateAt = 0, pacing = true;
  const wake = () => {
    busy = performance.now();
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    // Sixty a second while someone is here, thirty once they've stopped: the garden only sways.
    const idle = now - busy > 6000;
    const gap = idle ? 1000 / 31 : 1000 / 61;
    if (now - last < gap - 1.5) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    clock += dt;
    draw(dt);
    labels();
    // If frames are late, draw fewer pixels rather than drop frames, and after that, fewer things.
    // Late means most of a second's worth, not one stumble: the first frames always stumble, on shaders being made.
    if (!idle && pacing && clock > 2) {
      if (dt > 1 / 45) slow++;
      spent += dt;
      if (++counted === 45) {
        const each = spent / counted;
        if (slow > 22) {
          if (!lateAt) lateAt = each;
          // Two steps down and frames no shorter: it isn't the pixels. A browser saving a low battery holds every
          // page to thirty a second, and the garden can draw all of itself at that pace. So give the pixels back.
          if (steps >= 2 && each > lateAt * 0.88 && !lean) {
            scale = small ? 0.85 : 1;
            pacing = false;
          } else if (scale > 0.5) {
            scale = Math.max(0.5, scale - 0.12);
            steps++;
          } else lean = true;
        }
        slow = counted = spent = 0;
      }
    }
  };
  const run = () => {
    if (raf || still || doc.hidden || !G) return;
    last = performance.now();
    wake();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const once = () => {
    if (!G) return;
    frameUp();
    draw(0);
  };

  /** Draws the verse the page carries, if it carries one, in its own script, and hands it to the water. */
  const inkVerse = () => {
    if (!verseEl || !G) return;
    const lines = verseEl.innerText.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 2);
    const paper = doc.createElement("canvas");
    paper.width = 1024;
    paper.height = 256;
    // The lettering is shaped for the verse's own language and direction, as the page's paragraph is.
    paper.lang = verseEl.lang;
    const pen = paper.getContext("2d");
    if (!pen || !lines.length) return;
    pen.font = '52px "Noto Nastaliq Urdu", Georgia, serif';
    pen.direction = getComputedStyle(verseEl).direction;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillStyle = "#fff";
    lines.forEach((line, row) => pen.fillText(line, 512, 60 + row * 128, 1000));
    G.verse = G.verse || gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, G.verse);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.activeTexture(gl.TEXTURE0);
    still ? once() : wake();
  };
  const begin = () => {
    try {
      G = build();
    } catch (err) {
      console.warn("The garden couldn't be drawn", err);
      G = null;
      canvas.remove();
      root.classList.remove("g-on");
      return flat();
    }
    frameUp();
    fromTop = window.scrollY < 40 && clock === 0;
    const first = shot(still ? 0 : window.scrollY);
    Object.assign(cam, first);
    draw(0);
    root.classList.add("g-on");
    run();
    // The verse is written once its own lettering has come, and again without it if it never does.
    if (verseEl) (doc.fonts && doc.fonts.load ? doc.fonts.load('52px "Noto Nastaliq Urdu"', verseEl.innerText) : Promise.resolve()).then(inkVerse, inkVerse);
  };

  if (still) doc.querySelector(".gate").prepend(canvas);
  else doc.body.prepend(canvas, tag);
  begin();
  if (!G) return;

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    stop();
    G = null;
    root.classList.remove("g-on");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    begin();
  });
  doc.addEventListener("visibilitychange", () => (doc.hidden ? stop() : run()));
  let settle = 0;
  const relaid = () => {
    clearTimeout(settle);
    settle = setTimeout(() => (still ? once() : frameUp()), 120);
  };
  window.addEventListener("resize", relaid);
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(relaid);
  window.addEventListener("load", relaid);
  /* ---------- The visitor's own switches ---------- */

  // One small "Garden" on the page, which opens to everything the visitor can do. A row of buttons would have
  // made a toolbar of a page that is for reading.
  const tools = doc.createElement("details");
  tools.className = "tools";
  const handle = doc.createElement("summary");
  handle.textContent = "Garden";
  const menu = doc.createElement("div");
  menu.className = "menu";
  tools.append(handle, menu);
  const button = (name, label, press) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.dataset.do = name;
    b.addEventListener("click", press);
    menu.append(b);
    return b;
  };
  // Type, and every flower whose Note's name or folder has those letters lights up across the beds.
  const ask = doc.createElement("input");
  ask.type = "search";
  ask.placeholder = "Find a note";
  ask.setAttribute("aria-label", "Find a note in the garden");
  ask.dir = "auto";
  const finds = doc.createElement("ol");
  finds.className = "finds";
  menu.append(ask, finds);
  const folderNames = folderEls.map((el) => (el.querySelector("a") || el).textContent.toLowerCase());
  const seekFor = () => {
    const word = ask.value.trim().toLowerCase();
    const hits = word ? notes.filter((note) => note[1].toLowerCase().includes(word) || (folderNames[note[2]] || "").includes(word)) : [];
    seek.on = hits.length > 0;
    finds.textContent = "";
    hits.slice(0, 8).forEach((note) => {
      const li = doc.createElement("li"), a = doc.createElement("a");
      a.href = note[0];
      a.textContent = note[1];
      a.dir = "auto";
      li.append(a);
      finds.append(li);
    });
    if (word) {
      const more = doc.createElement("li");
      more.textContent = hits.length > 8 ? `and ${hits.length - 8} more` : hits.length ? "" : "Nothing by that name";
      if (more.textContent) finds.append(more);
    }
    if (G) {
      const lit = new Uint8Array(512 * 4), hit = new Set(hits);
      for (const spot of spots) if (hit.has(spot.note) && spot.plant >= 0) lit[(spot.plant < 100 ? spot.plant : Math.min(spot.plant - 88, 511)) * 4] = 255;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, G.found);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 1, gl.RGBA, gl.UNSIGNED_BYTE, lit);
    }
    root.classList.toggle("g-seek", seek.on && !still);
    still ? once() : wake();
    return hits;
  };
  ask.addEventListener("input", seekFor);
  ask.addEventListener("keydown", (e) => {
    const hits = e.key === "Enter" ? seekFor() : [];
    if (hits.length) location.href = hits[0][0];
    if (e.key !== "Escape") e.stopPropagation();
  });
  let wanderButton = null, rainButton = null, tourButton = null;
  sync = () => {
    nightButton.setAttribute("aria-pressed", String(lookName() === "dark"));
    soundButton.setAttribute("aria-pressed", String(sound.on || waiting));
    if (wanderButton) wanderButton.setAttribute("aria-pressed", String(roam.on));
    if (rainButton) rainButton.setAttribute("aria-pressed", String(raining));
    if (tourButton) tourButton.setAttribute("aria-pressed", String(tour.on));
  };
  const themed = () => {
    sync();
    still ? once() : wake();
  };
  const nightButton = button("night", "Night", () => {
    chosen = lookName() === "dark" ? "day" : "night";
    // Choosing what the clock already says is choosing to go by the clock again.
    if (!siteTheme && byClock().theme === (chosen === "night" ? "dark" : "light")) chosen = "";
    store.set("hour", chosen);
    skyNow = sky();
    root.dataset.theme = skyNow.theme;
    themed();
  });
  // A browser won't let a page make sound until its visitor has touched it. So a visitor who had sound on last
  // time gets it back at their first touch or key, not before.
  let waiting = store.get("sound") === "on";
  const soundButton = button("sound", "Sound", () => {
    waiting = false;
    sound.set(!sound.on);
    sync();
  });
  if (waiting) {
    const first = () => {
      window.removeEventListener("pointerdown", first);
      window.removeEventListener("keydown", first);
      if (!waiting) return;
      waiting = false;
      sound.set(true);
      sync();
    };
    window.addEventListener("pointerdown", first);
    window.addEventListener("keydown", first);
  }
  doc.addEventListener("visibilitychange", () => sound.hidden(doc.hidden));
  doc.querySelector(".top").append(tools);
  scheme.addEventListener("change", themed);
  sync();
  if (still) return;

  const hint = doc.createElement("p");
  hint.className = "hint";
  hint.hidden = true;
  hint.setAttribute("role", "status");
  hint.textContent = small ? "Drag to look round. Tap the ground to walk there." : "Drag to look round. Click the ground, or use the arrow keys, to walk.";
  doc.body.append(hint);
  /** Leave the path, or come back to it. The page's words step aside for the first and return for the second. */
  wander = (on) => {
    if (on === roam.on) return;
    if (on) {
      const d = norm(sub(cam.at, cam.pos));
      roam.yaw = Math.atan2(d[0], -d[2]);
      roam.pitch = clamp(Math.asin(d[1]), -0.4, 0.3);
      [roam.x, roam.z] = within(cam.pos[0], cam.pos[2]);
      // From the view over the whole garden, come down just inside the beds.
      if (cam.over > 0.4) {
        roam.x = 0;
        roam.z = ZC + HALF - 3;
        roam.yaw = 0;
        roam.pitch = -0.05;
      }
      gaze.yaw = gaze.pitch = 0;
    }
    roam.to = null;
    roam.on = on;
    held.up = held.down = held.left = held.right = 0;
    root.classList.toggle("g-roam", on);
    hint.hidden = !on;
    sync();
    wake();
  };
  tourButton = button("tour", "Tour", () => {
    tour.on = !tour.on;
    tour.y = window.scrollY;
    if (tour.on && roam.on) wander(false);
    tools.open = false;
    sync();
    wake();
  });
  wanderButton = button("wander", "Wander", () => {
    tour.on = false;
    wander(!roam.on);
  });
  // Whatever the visitor does with their own hands takes the tour's place.
  const mine = (e) => {
    if (!tour.on || (e.target.closest && e.target.closest(".tools"))) return;
    tour.on = false;
    sync();
  };
  for (const kind of ["wheel", "touchstart", "pointerdown", "keydown"]) window.addEventListener(kind, mine, { passive: true });
  // The menu shuts on Escape, and when the garden itself is touched.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !tools.open) return;
    tools.open = false;
    ask.value = "";
    seekFor();
    handle.focus();
  });
  window.addEventListener("pointerdown", (e) => {
    if (tools.open && !(e.target.closest && e.target.closest(".tools"))) tools.open = false;
  });
  // Weather is the visitor's to call, and isn't remembered: every visit starts dry.
  rainButton = button("rain", SEASON === 3 ? "Snow" : "Rain", () => {
    raining = !raining;
    strike = clock + 3;
    sync();
    wake();
  });
  // Something for the sky, let go a little way ahead of wherever the visitor is looking: a kite by day, a lantern by night.
  let sent = 0;
  button("launch", "Launch", () => {
    const e = lastView.eye || cam.pos, d = norm([cam.at[0] - cam.pos[0], 0, cam.at[2] - cam.pos[2]]);
    // Far enough off to be seen against the sky and not lost overhead.
    const off = lookName() === "dark" ? 20 : 32, wide = (Math.random() - 0.5) * (lookName() === "dark" ? 9 : 18);
    const [x, z] = [e[0] + d[0] * off - d[2] * wide, e[2] + d[2] * off + d[0] * wide];
    aloft.set([x, z, clock], (sent++ % 6) * 3);
    sound.whoosh();
    wake();
  });
  sync();

  window.addEventListener("scroll", wake, { passive: true });
  // A phone has no pointer, so tilting it leans the view instead. Where a browser would ask leave for that, it isn't asked.
  if (small && "DeviceOrientationEvent" in window && typeof DeviceOrientationEvent.requestPermission !== "function") {
    let level = null;
    window.addEventListener("deviceorientation", (e) => {
      if (e.gamma === null || e.beta === null) return;
      if (!level) level = [e.gamma, e.beta];
      // However the phone comes to be held, that slowly becomes level.
      level[0] += (e.gamma - level[0]) * 0.003;
      level[1] += (e.beta - level[1]) * 0.003;
      ptr.x = clamp((e.gamma - level[0]) / 18, -1, 1);
      ptr.y = clamp((e.beta - level[1]) / 18, -1, 1);
      ptr.on = 1;
    }, { passive: true });
  }

  /* ---------- Hands on the garden ---------- */

  /** Where a point on the screen lies on the ground, and how far off. */
  const groundAt = (cx, cy) => {
    const m = lastView.ivp, e = lastView.eye;
    if (!m) return null;
    const x = (cx / cw) * 2 - 1, y = 1 - (cy / ch) * 2;
    const w = m[3] * x + m[7] * y + m[11] + m[15];
    const rd = norm(sub([0, 1, 2].map((c) => (m[c] * x + m[4 + c] * y + m[8 + c] + m[12 + c]) / w), e));
    if (rd[1] > -0.01) return null;
    const t = -e[1] / rd[1];
    return [e[0] + rd[0] * t, e[2] + rd[2] * t, t];
  };
  const onWater = (x, z) => Math.min(Math.max(Math.abs(x) - 1.2, z - 18, Z_PAV + 5 - z), Math.max(Math.abs(z - ZC) - 1.2, Math.abs(x) - HALF + 2.6), Math.hypot(x, z - ZC) - 3.6) < 0;
  let slot = 0;
  /** A tap or a click on the garden itself: a plant opens its Note, the fountain leaps, water rings, ground is walked to. */
  const touched = (e) => {
    const spot = pick(e.clientX, e.clientY, e.target);
    if (spot && spot.random) return void (location.href = notes[Math.floor(Math.random() * notes.length)][0]);
    if (spot && spot.note[0]) {
      if (e.pointerType === "touch" && !spot.el && hot.spot !== spot) return point(spot);
      location.href = spot.note[0];
      return;
    }
    const hit = groundAt(e.clientX, e.clientY);
    if (!hit || hit[2] > 90) return;
    const [x, z] = hit;
    if (Math.hypot(x, z - ZC) < 2.3) {
      surge = 1;
      sound.splash();
    } else if (onWater(x, z)) {
      splash[0] = x;
      splash[1] = z;
      splash[2] = clock;
      splash[3] = 1;
      // And sets something afloat there: a paper boat by day, a lamp by night.
      afloat.set([x, z, clock], (slot++ % 6) * 3);
      sound.splash();
    } else if (roam.on) roam.to = within(x, z);
    wake();
  };
  const onGarden = (t) => !(t && t.closest && t.closest("a, button, .tools, .walk p, h1, h2, nav, footer"));
  let press = null;
  window.addEventListener("pointerdown", (e) => {
    if (!onGarden(e.target) || (e.pointerType === "mouse" && e.button !== 0)) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), moved: 0 };
    gaze.held = true;
  }, { passive: true });
  window.addEventListener("pointermove", (e) => {
    wake();
    if (press && press.id === e.pointerId) {
      // Dragging turns the head: the garden follows the hand.
      const dx = e.clientX - press.x, dy = e.clientY - press.y;
      press.moved += Math.abs(dx) + Math.abs(dy);
      press.x = e.clientX;
      press.y = e.clientY;
      if (press.moved > 6) {
        if (roam.on) {
          roam.yaw -= (dx / cw) * 2.4;
          roam.pitch = clamp(roam.pitch + (dy / ch) * 1.6, -0.9, 0.7);
        } else {
          gaze.yaw = clamp(gaze.yaw - (dx / cw) * 2.4, -1.5, 1.5);
          // A finger going up and down is the page being scrolled, so only a mouse tips the view.
          if (e.pointerType !== "touch") gaze.pitch = clamp(gaze.pitch + (dy / ch) * 1.4, -0.5, 0.6);
        }
        gaze.at = performance.now();
        root.classList.add("g-look");
      }
    }
    if (e.pointerType === "touch") return;
    const x = (e.clientX / cw) * 2 - 1, y = (e.clientY / ch) * 2 - 1;
    ptr.stir = (ptr.stir || 0) + Math.hypot(x - ptr.x, y - ptr.y) * 6;
    ptr.x = x;
    ptr.y = y;
    ptr.on = 1;
    ptr.seen = true;
    // Over a Note's words, its own plant answers. Anywhere else, whichever plant is under the pointer.
    const li = e.target.closest ? e.target.closest(".walk li") : null;
    const i = li ? stationEls.indexOf(li) : -1;
    point(i >= 0 && i < STATIONS ? spots[i] : pick(e.clientX, e.clientY, e.target));
  }, { passive: true });
  const letGo = (e, tap) => {
    if (!press || press.id !== e.pointerId) return;
    const wasTap = tap && press.moved <= 6 && performance.now() - press.at < 500;
    press = null;
    gaze.held = false;
    gaze.at = performance.now();
    root.classList.remove("g-look");
    if (wasTap) touched(e);
  };
  window.addEventListener("pointerup", (e) => letGo(e, true));
  window.addEventListener("pointercancel", (e) => letGo(e, false));
  root.addEventListener("pointerleave", () => {
    ptr.on = 0;
    point(null);
  });
  // Walking with the keyboard, while wandering and only then: otherwise the arrow keys scroll the page as they always do.
  const KEYS = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
  window.addEventListener("keydown", (e) => {
    if (!roam.on || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Escape") return wander(false);
    if (!KEYS[e.code]) return;
    held[KEYS[e.code]] = 1;
    e.preventDefault();
    wake();
  });
  window.addEventListener("keyup", (e) => {
    if (KEYS[e.code]) held[KEYS[e.code]] = 0;
  });
  window.addEventListener("blur", () => {
    held.up = held.down = held.left = held.right = 0;
  });
  // The same for someone moving through the page with the keyboard.
  stationEls.slice(0, STATIONS).forEach((el, i) => {
    el.addEventListener("focusin", () => point(spots[i]));
    el.addEventListener("focusout", () => point(null));
  });
  // A folder's name, pointed at or reached by the keyboard, stirs its whole bed.
  folderEls.forEach((el, i) => {
    const stir = () => {
      if (!runs[i]) return;
      bedHot.run = runs[i];
      bedHot.on = true;
      wake();
    };
    const rest = () => {
      bedHot.on = false;
    };
    el.addEventListener("pointerenter", stir);
    el.addEventListener("pointerleave", rest);
    el.addEventListener("focusin", stir);
    el.addEventListener("focusout", rest);
  });
  if ("IntersectionObserver" in window) {
    const seen = new IntersectionObserver((all) => all.forEach((e) => e.target.classList.toggle("seen", e.isIntersecting)), { rootMargin: "-18% 0px -18% 0px" });
    stationEls.forEach((el) => seen.observe(el));
  } else stationEls.forEach((el) => el.classList.add("seen"));
})();
