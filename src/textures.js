import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Small deterministic helpers                                         */
/* ------------------------------------------------------------------ */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function heightToNormal(heightCanvas, strength = 2.2) {
  const size = heightCanvas.width;
  const src = heightCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, size, size).data;
  const out = canvas(size);
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(size, size);
  const at = (x, y) => src[((y + size) % size * size + (x + size) % size) * 4] / 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const d = at(x, y - 1);
      const u = at(x, y + 1);
      let nx = (l - r) * strength;
      let ny = (d - u) * strength;
      let nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function toTexture(cv, { color = true, repeat = 1, filter = THREE.LinearMipmapLinearFilter } = {}) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.minFilter = filter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/* ------------------------------------------------------------------ */
/* Glazed ceramic tiles                                               */
/* ------------------------------------------------------------------ */

function makeTileSet({
  size = 512,
  tiles = 4,
  base = [234, 229, 214],
  spread = 9,
  grout = [155, 148, 130],
  groutPx = 5,
  roughBase = 88,
  roughGrout = 195,
  gloss = 0.16,
  seed = 1,
  stains = 0.5,
}) {
  const rand = mulberry32(seed);
  const colorCv = canvas(size);
  const c = colorCv.getContext('2d');
  const heightCv = canvas(size);
  const h = heightCv.getContext('2d');
  const roughCv = canvas(size);
  const rg = roughCv.getContext('2d');

  const cell = size / tiles;
  c.fillStyle = `rgb(${grout[0]},${grout[1]},${grout[2]})`;
  c.fillRect(0, 0, size, size);
  h.fillStyle = '#3a3a3a';
  h.fillRect(0, 0, size, size);
  rg.fillStyle = `rgb(${roughGrout},${roughGrout},${roughGrout})`;
  rg.fillRect(0, 0, size, size);

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x = tx * cell;
      const y = ty * cell;
      const pad = groutPx;
      const v = Math.round((rand() - 0.5) * spread * 2);
      const warm = (rand() - 0.5) * 3;
      const rr = Math.max(0, Math.min(255, base[0] + v + warm));
      const gg = Math.max(0, Math.min(255, base[1] + v));
      const bb = Math.max(0, Math.min(255, base[2] + v - warm));

      // main glaze
      c.fillStyle = `rgb(${rr},${gg},${bb})`;
      c.fillRect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);

      // soft top-light gradient
      const g = c.createLinearGradient(x, y, x + cell * 0.8, y + cell);
      g.addColorStop(0, `rgba(255,255,255,${gloss})`);
      g.addColorStop(0.45, 'rgba(255,255,255,0.015)');
      g.addColorStop(1, 'rgba(40,30,20,0.07)');
      c.fillStyle = g;
      c.fillRect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);

      // glaze highlight sweep
      c.save();
      c.beginPath();
      c.rect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);
      c.clip();
      const sweep = c.createLinearGradient(x, y + cell * 0.15, x + cell * 0.6, y + cell * 0.55);
      sweep.addColorStop(0, 'rgba(255,255,255,0)');
      sweep.addColorStop(0.5, `rgba(255,255,255,${gloss * 0.65})`);
      sweep.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = sweep;
      c.fillRect(x, y, cell, cell);
      c.restore();

      // ceramic bevel
      c.strokeStyle = 'rgba(255,255,255,0.28)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x + pad + 0.5, y + cell - pad - 1);
      c.lineTo(x + pad + 0.5, y + pad + 0.5);
      c.lineTo(x + cell - pad - 1, y + pad + 0.5);
      c.stroke();
      c.strokeStyle = 'rgba(60,50,35,0.20)';
      c.beginPath();
      c.moveTo(x + cell - pad - 0.5, y + pad + 1);
      c.lineTo(x + cell - pad - 0.5, y + cell - pad - 0.5);
      c.lineTo(x + pad + 1, y + cell - pad - 0.5);
      c.stroke();

      // height: frosted glaze with bevel
      h.fillStyle = '#c8c8c8';
      h.fillRect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);
      const hg = h.createLinearGradient(x + pad, y + pad, x + cell - pad, y + cell - pad);
      hg.addColorStop(0, 'rgba(255,255,255,0.65)');
      hg.addColorStop(1, 'rgba(0,0,0,0.25)');
      h.fillStyle = hg;
      h.fillRect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);

      // roughness variation
      const rough = roughBase + rand() * 28;
      rg.fillStyle = `rgb(${rough},${rough},${rough})`;
      rg.fillRect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);

      // occasional stain / limescale near a corner
      if (rand() < stains) {
        const sx = x + pad + rand() * (cell - pad * 2);
        const sy = y + pad + rand() * (cell - pad * 2);
        const rad = cell * (0.12 + rand() * 0.4);
        const sad = c.createRadialGradient(sx, sy, 0, sx, sy, rad);
        sad.addColorStop(0, `rgba(120,108,80,${0.03 + rand() * 0.05})`);
        sad.addColorStop(1, 'rgba(120,108,80,0)');
        c.fillStyle = sad;
        c.fillRect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);
      }
    }
  }

  // grout dirt
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    c.fillStyle = `rgba(60,52,38,${0.02 + rand() * 0.06})`;
    c.fillRect(x, y, 1 + rand() * 2, 1 + rand() * 2);
  }

  // fine speckle and glaze pitting
  const img = c.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 8;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  c.putImageData(img, 0, 0);

  return {
    map: toTexture(colorCv, { color: true }),
    normalMap: toTexture(heightToNormal(heightCv, 2.6), { color: false }),
    roughnessMap: toTexture(roughCv, { color: false }),
  };
}

function makePlaster() {
  const size = 512;
  const rand = mulberry32(77);
  const cv = canvas(size);
  const c = cv.getContext('2d');
  c.fillStyle = '#e6e0d2';
  c.fillRect(0, 0, size, size);

  // large soft tonal blooms
  for (let i = 0; i < 34; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 40 + rand() * 170;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.5;
    g.addColorStop(0, dark ? `rgba(150,142,120,${0.02 + rand() * 0.04})` : `rgba(255,253,244,${0.03 + rand() * 0.06})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // vertical damp streaks
  for (let i = 0; i < 12; i++) {
    const x = rand() * size;
    const w = 4 + rand() * 22;
    const g = c.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, 'rgba(120,112,92,0)');
    g.addColorStop(0.55, `rgba(120,112,92,${0.015 + rand() * 0.03})`);
    g.addColorStop(1, 'rgba(120,112,92,0)');
    c.fillStyle = g;
    c.fillRect(x, 0, w, size);
  }

  // hairline cracks
  c.strokeStyle = 'rgba(90,82,66,0.10)';
  for (let i = 0; i < 7; i++) {
    c.lineWidth = 0.6 + rand();
    c.beginPath();
    let x = rand() * size;
    let y = rand() * size;
    c.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (rand() - 0.5) * 40;
      y += rand() * 26;
      c.lineTo(x, y);
    }
    c.stroke();
  }

  const img = c.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 12;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n * 0.9;
  }
  c.putImageData(img, 0, 0);

  return toTexture(cv, { color: true });
}

/* ------------------------------------------------------------------ */
/* Water normal map                                                   */
/* ------------------------------------------------------------------ */

function makeWaterNormal() {
  const size = 256;
  const rand = mulberry32(4242);
  const lattice = 16;
  const grid = [];
  for (let y = 0; y < lattice; y++) {
    grid[y] = [];
    for (let x = 0; x < lattice; x++) grid[y][x] = rand();
  }
  const smooth = (t) => t * t * (3 - 2 * t);
  const sample = (x, y) => {
    const gx = x * lattice;
    const gy = y * lattice;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = smooth(gx - x0), fy = smooth(gy - y0);
    const a = grid[(y0 + lattice) % lattice][(x0 + lattice) % lattice];
    const b = grid[(y0 + lattice) % lattice][(x0 + 1 + lattice) % lattice];
    const cc = grid[(y0 + 1 + lattice) % lattice][(x0 + lattice) % lattice];
    const d = grid[(y0 + 1 + lattice) % lattice][(x0 + 1 + lattice) % lattice];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
  };
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      height[y * size + x] =
        sample(u, v) * 0.55 +
        sample(u * 2, v * 2) * 0.27 +
        sample(u * 4, v * 4) * 0.13 +
        sample(u * 8, v * 8) * 0.07;
    }
  }
  const out = canvas(size);
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(size, size);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let nx = (at(x - 1, y) - at(x + 1, y)) * 3.5;
      let ny = (at(x, y - 1) - at(x, y + 1)) * 3.5;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      img.data[i] = (nx * inv * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * inv * 0.5 + 0.5) * 255;
      img.data[i + 2] = (0.5 + 0.5 * inv) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = toTexture(out, { color: false });
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/* ------------------------------------------------------------------ */
/* Sky / window haze                                                  */
/* ------------------------------------------------------------------ */

function makeSky() {
  const size = 512;
  const rand = mulberry32(99);
  const cv = canvas(size);
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, '#bcd9e2');
  g.addColorStop(0.35, '#e4f2f2');
  g.addColorStop(0.68, '#fbf6e8');
  g.addColorStop(1, '#fff4dc');
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);

  // soft cloud/haze blooms
  for (let i = 0; i < 40; i++) {
    const x = rand() * size;
    const y = rand() * size * 0.7;
    const r = 40 + rand() * 150;
    const rg = c.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(255,252,240,${0.05 + rand() * 0.12})`);
    rg.addColorStop(1, 'rgba(255,252,240,0)');
    c.fillStyle = rg;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // sun bloom
  const sun = c.createRadialGradient(size * 0.3, size * 0.34, 0, size * 0.3, size * 0.34, size * 0.65);
  sun.addColorStop(0, 'rgba(255,250,230,0.95)');
  sun.addColorStop(0.14, 'rgba(255,246,215,0.55)');
  sun.addColorStop(1, 'rgba(255,245,215,0)');
  c.fillStyle = sun;
  c.fillRect(0, 0, size, size);

  return toTexture(cv, { color: true });
}

function makeWindowHaze() {
  const size = 256;
  const cv = canvas(size);
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, '#fffdf2');
  g.addColorStop(0.4, '#f2f5e9');
  g.addColorStop(0.7, '#dcece7');
  g.addColorStop(1, '#a9c7bc');
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  // faint suggestion of foliage / far architecture outside
  c.fillStyle = 'rgba(120,150,125,0.12)';
  for (let i = 0; i < 22; i++) {
    const x = Math.random() * size;
    const w = 6 + Math.random() * 34;
    const hh = 20 + Math.random() * 90;
    c.fillRect(x, size - hh, w, hh);
  }
  c.fillStyle = 'rgba(255,250,225,0.55)';
  c.fillRect(0, size * 0.55, size, size * 0.45);
  return toTexture(cv, { color: true });
}

/* ------------------------------------------------------------------ */
/* Small sprites                                                      */
/* ------------------------------------------------------------------ */

function makeGlowSprite() {
  const size = 64;
  const cv = canvas(size);
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,252,235,0.7)');
  g.addColorStop(1, 'rgba(255,250,230,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  return toTexture(cv, { color: true });
}

function makeSign() {
  const w = 512, hh = 256;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = hh;
  const c = cv.getContext('2d');
  c.fillStyle = '#e9e4d5';
  c.fillRect(0, 0, w, hh);
  c.strokeStyle = '#385a5e';
  c.lineWidth = 7;
  c.strokeRect(12, 12, w - 24, hh - 24);
  c.fillStyle = '#2f4f53';
  c.textAlign = 'center';
  c.font = '700 54px Arial, Helvetica, sans-serif';
  c.fillText('NO DIVING', w / 2, 92);
  c.font = '600 28px Arial, Helvetica, sans-serif';
  c.fillText('SHALLOW WATER', w / 2, 139);
  c.font = '500 22px Arial, Helvetica, sans-serif';
  c.fillText('POOL CLOSES AT DUSK', w / 2, 192);
  // weathering
  for (let i = 0; i < 240; i++) {
    c.fillStyle = `rgba(90,80,60,${Math.random() * 0.07})`;
    c.fillRect(Math.random() * w, Math.random() * hh, Math.random() * 4 + 1, Math.random() * 24 + 1);
  }
  const g = c.createLinearGradient(0, 0, 0, hh);
  g.addColorStop(0, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(80,70,50,0.18)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, hh);
  return toTexture(cv, { color: true });
}

/* ------------------------------------------------------------------ */
/* Public factory                                                     */
/* ------------------------------------------------------------------ */

export function createTextures() {
  return {
    wall: makeTileSet({ seed: 3, base: [235, 231, 219], grout: [168, 160, 141], roughBase: 82, seedOffset: 1 }),
    floor: makeTileSet({ seed: 11, base: [225, 217, 198], grout: [140, 132, 115], roughBase: 112, gloss: 0.12 }),
    pool: makeTileSet({
      seed: 21,
      tiles: 8,
      base: [196, 223, 216],
      grout: [138, 173, 167],
      roughBase: 58,
      roughGrout: 150,
      gloss: 0.2,
      groutPx: 3,
    }),
    plaster: makePlaster(),
    waterNormal: makeWaterNormal(),
    sky: makeSky(),
    haze: makeWindowHaze(),
    glow: makeGlowSprite(),
    sign: makeSign(),
  };
}
