// Procedural Manhattan-style city: avenue/street grid, packed lots, setback towers,
// storefronts, sidewalks, crosswalks, cabs, streetlights, trees and rooftop water tanks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- layout (meters)
const BLOCK_X = 120;        // between avenues (long side)
const BLOCK_Z = 52;         // between streets
const AVE_ROAD = 20;
const ST_ROAD = 11;
const SIDEWALK = 4.5;
const PITCH_X = BLOCK_X + AVE_ROAD + SIDEWALK * 2;
const PITCH_Z = BLOCK_Z + ST_ROAD + SIDEWALK * 2;
const AVES = [-3, 3];       // avenue index range (avenue i centered at x = i * PITCH_X)
const STREETS = [-9, 9];    // street j centered at z = (j + 0.5) * PITCH_Z
const STOREFRONT_H = 4.5;
const FACADE_U = 16, FACADE_V = 14; // meters covered by one facade texture tile

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- textures
function texFrom(c, renderer, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function canvasTex(w, h, draw, renderer, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function noise(x, w, h, amt, rnd) {
  const img = x.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * amt;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  x.putImageData(img, 0, 0);
}

// Facade tile = 4 bays x 4 floors (16m x 14m)
const STYLES = {
  brick:     { wall: '#7a3b2c', alt: '#6c3226', frame: '#e9e2d4', glass: ['#2a3340', '#3a4656', '#1d242e'], winW: 0.42, winH: 0.58, sill: true },
  brown:     { wall: '#5a3f33', alt: '#4f362b', frame: '#2b1f19', glass: ['#252c36', '#323c49', '#1a2029'], winW: 0.4, winH: 0.6, sill: true },
  whitebrick:{ wall: '#cfc8bb', alt: '#c3bcaf', frame: '#3b3f45', glass: ['#2c3644', '#3b4859', '#202833'], winW: 0.46, winH: 0.56, sill: false },
  limestone: { wall: '#c9b99a', alt: '#bfae8e', frame: '#5b5246', glass: ['#28313d', '#36414f', '#1e252e'], winW: 0.38, winH: 0.6, sill: true, bands: true },
  deco:      { wall: '#b8ab95', alt: '#a99c86', frame: '#4b453b', glass: ['#26303b', '#34404d', '#1c232c'], winW: 0.34, winH: 0.66, sill: false, piers: true },
  glass:     { curtain: true, glass: ['#5f7a92', '#4f6a83', '#6f8aa2', '#44607a'], frame: '#2b333b', spandrel: '#39434d' },
  darkglass: { curtain: true, glass: ['#2c3a48', '#263443', '#34424f', '#1f2b37'], frame: '#14181c', spandrel: '#1b2128' },
  modern:    { wall: '#4a4e53', alt: '#43474c', frame: '#1c1f22', glass: ['#3e5368', '#4a6075', '#33475a'], winW: 0.9, winH: 0.5, sill: false, strip: true },
};

const LIT = ['#ffd08a', '#ffe1ac', '#ffc46b', '#fff1d6', '#d9e6ff', '#bcd3ff'];

function facadeTexture(style, renderer, seed) {
  const s = STYLES[style];
  const rnd = mulberry32(seed);
  const w = 512, h = 448;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const e = document.createElement('canvas'); e.width = w; e.height = h;
  const x = c.getContext('2d'), ex = e.getContext('2d');
  ex.fillStyle = '#000'; ex.fillRect(0, 0, w, h);
  const litRate = 0.28 + rnd() * 0.25;
  const lightWin = (wx, wy, ww, wh, cool) => {
    if (rnd() > litRate) return;
    const col = cool ? LIT[4 + ((rnd() * 2) | 0)] : LIT[(rnd() * 4) | 0];
    const g = ex.createLinearGradient(0, wy, 0, wy + wh);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ex.globalAlpha = 0.55 + rnd() * 0.45;
    ex.fillStyle = col; ex.fillRect(wx, wy, ww, wh);
    ex.fillStyle = g; ex.globalAlpha *= 0.5; ex.fillRect(wx, wy, ww, wh);
    ex.globalAlpha = 1;
    if (rnd() < 0.35) { ex.fillStyle = 'rgba(0,0,0,0.6)'; ex.fillRect(wx, wy, ww, wh * (0.2 + rnd() * 0.5)); } // blinds
  };
  const bayW = w / 4, flH = h / 4;
  if (s.curtain) {
    for (let f = 0; f < 4; f++) for (let b = 0; b < 8; b++) {
      x.fillStyle = s.glass[(rnd() * s.glass.length) | 0];
      x.fillRect(b * w / 8, f * flH, w / 8, flH);
      const g = x.createLinearGradient(0, f * flH, 0, (f + 1) * flH);
      g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(b * w / 8, f * flH, w / 8, flH);
      lightWin(b * w / 8, f * flH, w / 8, flH - 16, rnd() < 0.7);
    }
    x.fillStyle = s.spandrel; ex.fillStyle = '#000';
    for (let f = 0; f < 4; f++) { x.fillRect(0, f * flH + flH - 16, w, 16); ex.fillRect(0, f * flH + flH - 16, w, 16); }
    x.fillStyle = s.frame;
    for (let b = 0; b <= 8; b++) { x.fillRect(b * w / 8 - 2, 0, 4, h); ex.fillRect(b * w / 8 - 2, 0, 4, h); }
    for (let f = 0; f <= 4; f++) x.fillRect(0, f * flH - 2, w, 4);
    return { map: texFrom(c, renderer), emissive: texFrom(e, renderer) };
  }
  x.fillStyle = s.wall; x.fillRect(0, 0, w, h);
  x.globalAlpha = 0.35;
  for (let y = 0; y < h; y += 6) { x.fillStyle = (y / 6) % 2 ? s.alt : s.wall; x.fillRect(0, y, w, 3); }
  x.globalAlpha = 1;
  noise(x, w, h, 18, rnd);
  if (s.bands) { x.fillStyle = 'rgba(255,255,255,0.12)'; for (let f = 0; f < 4; f++) x.fillRect(0, f * flH + flH - 8, w, 8); }
  if (s.piers) { x.fillStyle = 'rgba(255,255,255,0.10)'; for (let b = 0; b < 4; b++) x.fillRect(b * bayW - 6, 0, 12, h); }
  for (let f = 0; f < 4; f++) {
    if (s.strip) {
      const wy = f * flH + flH * 0.25, wh = flH * s.winH;
      x.fillStyle = s.frame; x.fillRect(0, wy - 3, w, wh + 6);
      for (let b = 0; b < 8; b++) {
        x.fillStyle = s.glass[(rnd() * s.glass.length) | 0];
        x.fillRect(b * w / 8 + 3, wy, w / 8 - 6, wh);
        lightWin(b * w / 8 + 3, wy, w / 8 - 6, wh, rnd() < 0.6);
      }
      continue;
    }
    for (let b = 0; b < 4; b++) {
      const ww = bayW * s.winW, wh = flH * s.winH;
      const wx = b * bayW + (bayW - ww) / 2, wy = f * flH + (flH - wh) * 0.45;
      x.fillStyle = s.frame; x.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      x.fillStyle = s.glass[(rnd() * s.glass.length) | 0]; x.fillRect(wx, wy, ww, wh);
      const g = x.createLinearGradient(wx, wy, wx + ww, wy + wh);
      g.addColorStop(0, 'rgba(200,220,255,0.22)'); g.addColorStop(0.5, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
      lightWin(wx, wy, ww, wh, rnd() < 0.15);
      x.fillStyle = s.frame; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillRect(wx, wy + wh / 2 - 2, ww, 4);
      ex.fillStyle = '#000'; ex.fillRect(wx + ww / 2 - 2, wy, 4, wh); ex.fillRect(wx, wy + wh / 2 - 2, ww, 4);
      if (s.sill) { x.fillStyle = '#d9d0c0'; x.fillRect(wx - 8, wy + wh + 4, ww + 16, 7); }
    }
  }
  return { map: texFrom(c, renderer), emissive: texFrom(e, renderer) };
}

function storefrontTexture(renderer) {
  const rnd = mulberry32(77);
  const awn = ['#1d5c3a', '#8c1c22', '#1f3d7a', '#222', '#b5651d', '#5b2a6e', '#0f6c74', '#c2a14a'];
  const neon = ['#ff3d6e', '#3dd6ff', '#ffd23d', '#7dff6a', '#ff8a3d', '#c86bff', '#ffffff'];
  const w = 1024, h = 288;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const e = document.createElement('canvas'); e.width = w; e.height = h;
  const x = c.getContext('2d'), ex = e.getContext('2d');
  x.fillStyle = '#2a2a2c'; x.fillRect(0, 0, w, h);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, w, h);
  let px = 0;
  while (px < w) {
    const sw = 150 + rnd() * 170;
    const col = awn[(rnd() * awn.length) | 0];
    const open = rnd() < 0.75;
    x.fillStyle = col; x.fillRect(px, 0, sw, 56);
    // sign letters (glowing at night)
    const nc = neon[(rnd() * neon.length) | 0];
    const letters = 4 + ((rnd() * 5) | 0);
    for (let i = 0; i < letters; i++) {
      x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillRect(px + 16 + i * 18, 22, 12, 14);
      ex.fillStyle = nc; ex.fillRect(px + 14 + i * 18, 20, 16, 18);
    }
    const g = x.createLinearGradient(0, 70, 0, h);
    g.addColorStop(0, '#5a6a78'); g.addColorStop(0.5, '#2b3540'); g.addColorStop(1, '#1d242b');
    x.fillStyle = g; x.fillRect(px + 8, 70, sw - 16, h - 90);
    x.fillStyle = 'rgba(255,240,210,0.25)'; x.fillRect(px + 8, 150, sw - 16, h - 170);
    if (open) {
      const eg = ex.createLinearGradient(0, 70, 0, h);
      const warm = rnd() < 0.7;
      eg.addColorStop(0, warm ? '#ffe2b0' : '#e8f0ff'); eg.addColorStop(1, warm ? '#c98a40' : '#8aa0c0');
      ex.fillStyle = eg; ex.globalAlpha = 0.75 + rnd() * 0.25; ex.fillRect(px + 8, 70, sw - 16, h - 90); ex.globalAlpha = 1;
      // shelves / people silhouettes
      ex.fillStyle = 'rgba(0,0,0,0.45)';
      for (let k = 0; k < 3; k++) ex.fillRect(px + 20 + rnd() * (sw - 60), 140 + rnd() * 60, 10 + rnd() * 30, 40 + rnd() * 60);
    }
    x.fillStyle = '#151515'; x.fillRect(px + sw - 60, 90, 40, h - 110);
    x.fillStyle = '#111'; ex.fillStyle = '#000';
    for (let m = px + 8; m < px + sw - 8; m += 48) { x.fillRect(m, 70, 3, h - 90); ex.fillRect(m, 70, 3, h - 90); }
    x.fillStyle = '#4a4a4a'; x.fillRect(px, h - 20, sw, 20);
    px += sw;
  }
  return { map: texFrom(c, renderer), emissive: texFrom(e, renderer) };
}

function plainTexture(renderer, base, amt, seed, size = 256, extra) {
  const rnd = mulberry32(seed);
  return canvasTex(size, size, (x, w, h) => {
    x.fillStyle = base; x.fillRect(0, 0, w, h);
    noise(x, w, h, amt, rnd);
    extra?.(x, w, h, rnd);
  }, renderer);
}

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 1024;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 1024);
  g.addColorStop(0, '#01020a'); g.addColorStop(0.3, '#060b1f'); g.addColorStop(0.44, '#1a1a38');
  g.addColorStop(0.49, '#4a3346'); g.addColorStop(0.5, '#3a2a36'); g.addColorStop(1, '#0c0c10');
  x.fillStyle = g; x.fillRect(0, 0, 2048, 1024);
  const rnd = mulberry32(9);
  // stars (fewer near the glowing horizon)
  for (let i = 0; i < 1400; i++) {
    const y = Math.pow(rnd(), 1.6) * 470;
    x.fillStyle = `rgba(255,255,255,${(0.2 + rnd() * 0.6) * (1 - y / 520)})`;
    const r = rnd() < 0.05 ? 1.6 : 0.8;
    x.fillRect(rnd() * 2048, y, r, r);
  }
  // thin clouds lit by the city from below
  for (let i = 0; i < 50; i++) {
    const cx = rnd() * 2048, cy = 250 + rnd() * 220, r = 40 + rnd() * 140;
    const cg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    cg.addColorStop(0, 'rgba(120,90,110,0.18)'); cg.addColorStop(1, 'rgba(120,90,110,0)');
    x.fillStyle = cg; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // moon
  const mx = 1300, my = 210;
  const mg = x.createRadialGradient(mx, my, 0, mx, my, 120);
  mg.addColorStop(0, 'rgba(200,215,255,0.35)'); mg.addColorStop(1, 'rgba(200,215,255,0)');
  x.fillStyle = mg; x.fillRect(mx - 120, my - 120, 240, 240);
  x.fillStyle = '#eef2ff'; x.beginPath(); x.arc(mx, my, 16, 0, Math.PI * 2); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

function radialTex(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner); g.addColorStop(0.35, inner.replace(/[\d.]+\)$/, (m) => parseFloat(m) * 0.5 + ')')); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function leafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const rnd = mulberry32(31);
  const greens = ['#3f6b2a', '#4d7d31', '#5a8a38', '#355d24', '#6a9a42', '#2e5220'];
  // twigs
  x.strokeStyle = '#3b2c1e'; x.lineWidth = 3;
  for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(128, 128); x.lineTo(128 + (rnd() - 0.5) * 220, 128 + (rnd() - 0.5) * 220); x.stroke(); }
  for (let i = 0; i < 170; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 112;
    const lx = 128 + Math.cos(a) * d, ly = 128 + Math.sin(a) * d;
    const L = 10 + rnd() * 9, W = L * 0.45;
    x.save(); x.translate(lx, ly); x.rotate(rnd() * Math.PI * 2);
    x.fillStyle = greens[(rnd() * greens.length) | 0];
    x.beginPath(); x.moveTo(-L, 0); x.quadraticCurveTo(0, -W, L, 0); x.quadraticCurveTo(0, W, -L, 0); x.fill();
    x.strokeStyle = 'rgba(20,40,10,0.6)'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(-L, 0); x.lineTo(L, 0); x.stroke();
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- geometry helpers
class Batch {
  constructor() { this.p = []; this.n = []; this.uv = []; }
  quad(a, b, c, d, nrm, uvs) {
    for (const [v, t] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [a, uvs[0]], [c, uvs[2]], [d, uvs[3]]]) {
      this.p.push(v[0], v[1], v[2]); this.n.push(nrm[0], nrm[1], nrm[2]); this.uv.push(t[0], t[1]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

// four walls of an axis-aligned box from y0 to y1, UVs in texture tiles
function walls(batch, x0, z0, x1, z1, y0, y1, uS, vS, uOff = 0, vOff = 0) {
  const edges = [[x0, z1, x1, z1], [x1, z1, x1, z0], [x1, z0, x0, z0], [x0, z0, x0, z1]];
  let u = uOff;
  for (const [ax, az, bx, bz] of edges) {
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const v0 = vOff + y0 / vS, v1 = vOff + y1 / vS, u1 = u + len / uS;
    batch.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [-dz, 0, dx],
      [[u, v0], [u1, v0], [u1, v1], [u, v1]]);
    u = u1;
  }
}

function roof(batch, x0, z0, x1, z1, y) {
  batch.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0],
    [[x0 / 8, z1 / 8], [x1 / 8, z1 / 8], [x1 / 8, z0 / 8], [x0 / 8, z0 / 8]]);
}

// ---------- the city
export function buildCity(renderer) {
  const rnd = mulberry32(1609);
  const group = new THREE.Group();
  group.name = 'nyc';

  const styleNames = Object.keys(STYLES);
  const facadeBatches = Object.fromEntries(styleNames.map((s) => [s, new Batch()]));
  const storeBatch = new Batch();
  const roofBatch = new Batch();
  const waterTowers = [];
  const hvac = [];

  const pickStyle = (h) => {
    const r = rnd();
    if (h < 30) return r < 0.4 ? 'brick' : r < 0.7 ? 'brown' : r < 0.9 ? 'whitebrick' : 'limestone';
    if (h < 90) return r < 0.3 ? 'limestone' : r < 0.55 ? 'brick' : r < 0.7 ? 'whitebrick' : r < 0.85 ? 'modern' : 'deco';
    return r < 0.35 ? 'glass' : r < 0.55 ? 'darkglass' : r < 0.8 ? 'deco' : r < 0.9 ? 'limestone' : 'modern';
  };
  const pickHeight = (density) => {
    const r = rnd();
    let h = r < 0.35 ? 14 + rnd() * 18 : r < 0.75 ? 32 + rnd() * 50 : r < 0.94 ? 85 + rnd() * 100 : 190 + rnd() * 170;
    return Math.max(12, h * density);
  };

  function building(cx, cz, w, d, h, style) {
    style = style || pickStyle(h);
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const fb = facadeBatches[style];
    const uOff = rnd() * 4, vOff = (rnd() * 4) | 0;
    walls(storeBatch, x0, z0, x1, z1, 0, STOREFRONT_H, FACADE_U, STOREFRONT_H, rnd() * 4, 0);

    // setbacks for tall buildings (wedding-cake towers)
    const tiers = h > 110 ? [[0.55, 0], [0.8, 0.12], [1, 0.24]] : h > 70 && rnd() < 0.5 ? [[0.75, 0], [1, 0.1]] : [[1, 0]];
    let yPrev = STOREFRONT_H, ix0 = x0, ix1 = x1, iz0 = z0, iz1 = z1;
    for (const [frac, inset] of tiers) {
      const y = h * frac;
      const mx = w * inset, mz = d * inset;
      const nx0 = x0 + mx, nx1 = x1 - mx, nz0 = z0 + mz, nz1 = z1 - mz;
      if (yPrev > STOREFRONT_H) {
        // ledge roof between previous tier and this narrower one
        roof(roofBatch, ix0, iz0, ix1, iz1, yPrev);
      }
      walls(fb, nx0, nz0, nx1, nz1, yPrev, y, FACADE_U, FACADE_V, uOff, vOff);
      ix0 = nx0; ix1 = nx1; iz0 = nz0; iz1 = nz1; yPrev = y;
    }
    roof(roofBatch, ix0, iz0, ix1, iz1, h);

    const rw = ix1 - ix0, rd = iz1 - iz0;
    if (h < 90 && ['brick', 'brown', 'limestone', 'whitebrick'].includes(style) && rnd() < 0.28 && rw > 6 && rd > 6) {
      waterTowers.push([ix0 + 3 + rnd() * (rw - 6), h, iz0 + 3 + rnd() * (rd - 6), 0.8 + rnd() * 0.5]);
    }
    if (rw > 8 && rd > 8) {
      const n = 1 + ((rnd() * 3) | 0);
      for (let i = 0; i < n; i++) {
        hvac.push([ix0 + 2 + rnd() * (rw - 4), h, iz0 + 2 + rnd() * (rd - 4), 2 + rnd() * 5, 1.5 + rnd() * 2.5, 2 + rnd() * 4]);
      }
    }
  }

  // landmark: art-deco spire far down the avenue
  const LM = { i: 0, j: -7 };
  function landmark(cx, cz) {
    const tiers = [[58, 42, 86], [46, 32, 200], [32, 24, 318], [18, 18, 372]];
    let prev = 0;
    walls(storeBatch, cx - 29, cz - 21, cx + 29, cz + 21, 0, STOREFRONT_H, FACADE_U, STOREFRONT_H);
    prev = STOREFRONT_H;
    let last = null;
    for (const [w, d, h] of tiers) {
      if (last) roof(roofBatch, cx - last[0] / 2, cz - last[1] / 2, cx + last[0] / 2, cz + last[1] / 2, prev);
      walls(facadeBatches.deco, cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, prev, h, FACADE_U, FACADE_V);
      prev = h; last = [w, d];
    }
    roof(roofBatch, cx - 9, cz - 9, cx + 9, cz + 9, 372);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 3, 70, 12), new THREE.MeshStandardMaterial({ color: 0xb9b3a6, metalness: 0.6, roughness: 0.35 }));
    spire.position.set(cx, 372 + 35, cz);
    spire.castShadow = true;
    group.add(spire);
  }

  // fill every block with packed lots along both street faces
  for (let i = AVES[0]; i < AVES[1]; i++) {
    for (let j = STREETS[0]; j < STREETS[1]; j++) {
      const bx = (i + 0.5) * PITCH_X, bz = (j + 1) * PITCH_Z; // block center
      if (i === LM.i && j === LM.j) { landmark(bx, bz); continue; }
      const dist = Math.hypot(bx, bz * 0.6);
      const density = 0.7 + 0.8 * Math.exp(-dist / 450);

      // occasionally a full-block tower
      if (rnd() < 0.08) {
        const h = 150 + rnd() * 220 * density;
        building(bx + (rnd() - 0.5) * 10, bz, BLOCK_X * (0.5 + rnd() * 0.35), BLOCK_Z * 0.9, h);
        // low podium fill around it
        building(bx - BLOCK_X * 0.4, bz, BLOCK_X * 0.2, BLOCK_Z, 20 + rnd() * 25);
        building(bx + BLOCK_X * 0.4, bz, BLOCK_X * 0.2, BLOCK_Z, 20 + rnd() * 25);
        continue;
      }
      for (const side of [-1, 1]) {
        let x = bx - BLOCK_X / 2;
        const end = bx + BLOCK_X / 2;
        while (x < end - 4) {
          let lw = 7 + rnd() * 22;
          if (end - x - lw < 7) lw = end - x;
          const depth = BLOCK_Z / 2 - rnd() * 6;
          const cz = bz + side * (BLOCK_Z / 2 - depth / 2);
          building(x + lw / 2, cz, lw, depth, pickHeight(density));
          x += lw;
        }
      }
    }
  }

  // ---- materials
  const facadeMats = {};
  styleNames.forEach((s, k) => {
    const curtain = STYLES[s].curtain;
    const t = facadeTexture(s, renderer, 100 + k);
    facadeMats[s] = new THREE.MeshStandardMaterial({
      map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 1.8,
      roughness: curtain ? 0.18 : 0.85,
      metalness: curtain ? 0.65 : 0.05,
      envMapIntensity: curtain ? 1.2 : 0.5,
    });
  });
  const st = storefrontTexture(renderer);
  const storeMat = new THREE.MeshStandardMaterial({ map: st.map, emissiveMap: st.emissive, emissive: 0xffffff, emissiveIntensity: 2.4, roughness: 0.45, metalness: 0.15 });
  const roofMat = new THREE.MeshStandardMaterial({ map: plainTexture(renderer, '#4b4a48', 30, 5), roughness: 0.95 });

  const addMesh = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  for (const s of styleNames) if (facadeBatches[s].p.length) addMesh(facadeBatches[s].geometry(), facadeMats[s]);
  addMesh(storeBatch.geometry(), storeMat);
  addMesh(roofBatch.geometry(), roofMat);

  // ---- ground: asphalt + sidewalks
  const extX = (AVES[1] - AVES[0] + 1) * PITCH_X, extZ = (STREETS[1] - STREETS[0] + 2) * PITCH_Z;
  const asphaltTex = plainTexture(renderer, '#3a3b3d', 26, 11, 256, (x, w, h, r) => {
    for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.15})`; x.fillRect(r() * w, r() * h, 4 + r() * 30, 2 + r() * 10); }
  });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(extX * 3, extZ * 3), new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.62, metalness: 0.1 }));
  asphaltTex.repeat.set(extX * 3 / 12, extZ * 3 / 12);
  road.rotation.x = -Math.PI / 2;
  road.receiveShadow = true;
  group.add(road);

  const walkTex = plainTexture(renderer, '#a9a6a0', 22, 12, 256, (x, w, h) => {
    x.strokeStyle = 'rgba(0,0,0,0.22)'; x.lineWidth = 2;
    for (let p = 0; p <= w; p += 64) { x.beginPath(); x.moveTo(p, 0); x.lineTo(p, h); x.moveTo(0, p); x.lineTo(w, p); x.stroke(); }
  });
  const walkMat = new THREE.MeshStandardMaterial({ map: walkTex, roughness: 0.9 });
  const walkGeos = [];
  for (let i = AVES[0]; i < AVES[1]; i++) for (let j = STREETS[0]; j < STREETS[1]; j++) {
    const g = new THREE.BoxGeometry(BLOCK_X + SIDEWALK * 2, 0.16, BLOCK_Z + SIDEWALK * 2);
    // world-space UVs so the slab pattern stays 1.5m
    const pos = g.attributes.position, uv = g.attributes.uv;
    const bx = (i + 0.5) * PITCH_X, bz = (j + 1) * PITCH_Z;
    g.translate(bx, 0.08, bz);
    for (let k = 0; k < pos.count; k++) uv.setXY(k, pos.getX(k) / 6, pos.getZ(k) / 6);
    walkGeos.push(g);
  }
  const walks = new THREE.Mesh(mergeGeometries(walkGeos), walkMat);
  walks.receiveShadow = true;
  group.add(walks);

  // ---- road markings (instanced)
  const paint = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.7 });
  const stripeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const marks = [];
  const zMin = (STREETS[0] + 0.5) * PITCH_Z, zMax = (STREETS[1] + 0.5) * PITCH_Z;
  for (let i = AVES[0]; i <= AVES[1]; i++) {
    const ax = i * PITCH_X;
    // lane dashes
    for (const lx of [-6, -2, 2, 6]) for (let z = zMin; z < zMax; z += 9) {
      const sz = Math.abs(((z / PITCH_Z) - Math.round(z / PITCH_Z - 0.5) - 0.5) * PITCH_Z);
      if (sz < ST_ROAD / 2 + 4) continue; // no dashes inside intersections
      marks.push([ax + lx, z, 0.15, 3]);
    }
    // crosswalks across the avenue at each street
    for (let j = STREETS[0]; j <= STREETS[1]; j++) {
      const sz = (j + 0.5) * PITCH_Z;
      for (const s of [-1, 1]) for (let x = -AVE_ROAD / 2 + 1; x < AVE_ROAD / 2; x += 1.25) marks.push([ax + x, sz + s * (ST_ROAD / 2 + 2), 0.6, 3.2]);
    }
  }
  // crosswalks across each street at each avenue
  for (let j = STREETS[0]; j <= STREETS[1]; j++) {
    const sz = (j + 0.5) * PITCH_Z;
    for (let i = AVES[0]; i <= AVES[1]; i++) for (const s of [-1, 1]) {
      const x = i * PITCH_X + s * (AVE_ROAD / 2 + 2);
      for (let z = -ST_ROAD / 2 + 1; z < ST_ROAD / 2; z += 1.25) marks.push([x, sz + z, 3.2, 0.6]);
    }
  }
  const markMesh = new THREE.InstancedMesh(stripeGeo, paint, marks.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  marks.forEach(([x, z, w, d], k) => markMesh.setMatrixAt(k, m4.compose(v.set(x, 0.02, z), q.identity(), sc.set(w, 1, d))));
  markMesh.receiveShadow = true;
  group.add(markMesh);

  // ---- water towers
  if (waterTowers.length) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.9 });
    const tankGeo = mergeGeometries([
      new THREE.CylinderGeometry(1.7, 1.7, 3.6, 14).translate(0, 4.6, 0),
      new THREE.ConeGeometry(1.9, 1.4, 14).translate(0, 7.1, 0),
      new THREE.CylinderGeometry(0.15, 0.15, 2.8, 5).translate(1.1, 1.4, 1.1),
      new THREE.CylinderGeometry(0.15, 0.15, 2.8, 5).translate(-1.1, 1.4, 1.1),
      new THREE.CylinderGeometry(0.15, 0.15, 2.8, 5).translate(1.1, 1.4, -1.1),
      new THREE.CylinderGeometry(0.15, 0.15, 2.8, 5).translate(-1.1, 1.4, -1.1),
    ].map((g) => g.toNonIndexed()));
    const wt = new THREE.InstancedMesh(tankGeo, wood, waterTowers.length);
    waterTowers.forEach(([x, y, z, s], k) => wt.setMatrixAt(k, m4.compose(v.set(x, y, z), q.identity(), sc.set(s, s, s))));
    wt.castShadow = true;
    group.add(wt);
  }
  if (hvac.length) {
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const hm = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0x8e9194, roughness: 0.6, metalness: 0.3 }), hvac.length);
    hvac.forEach(([x, y, z, w, h, d], k) => hm.setMatrixAt(k, m4.compose(v.set(x, y, z), q.identity(), sc.set(w, h, d))));
    hm.castShadow = true;
    group.add(hm);
  }

  // ---- streetlights along avenue sidewalks (glowing heads + light pools)
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.1, 0.14, 8, 8).translate(0, 4, 0),
    new THREE.CylinderGeometry(0.22, 0.26, 0.6, 8).translate(0, 0.3, 0),
    new THREE.BoxGeometry(2.4, 0.12, 0.12).translate(1.2, 7.9, 0),
    new THREE.BoxGeometry(0.75, 0.2, 0.4).translate(2.35, 7.85, 0),
  ].map((g) => g.toNonIndexed()));
  const headGeo = new THREE.BoxGeometry(0.6, 0.06, 0.3).translate(2.35, 7.73, 0);
  const lights = [];
  for (let i = AVES[0]; i <= AVES[1]; i++) for (const s of [-1, 1]) {
    for (let z = zMin + 12; z < zMax; z += 32) lights.push([i * PITCH_X + s * (AVE_ROAD / 2 + 0.8), z, s < 0 ? 0 : Math.PI]);
  }
  const lm = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x2f3a33, roughness: 0.5, metalness: 0.5 }), lights.length);
  const headMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  headMat.color.setRGB(6, 5.2, 4.2);
  const heads = new THREE.InstancedMesh(headGeo, headMat, lights.length);
  const poolMat = new THREE.MeshBasicMaterial({
    map: radialTex('rgba(255,214,160,0.9)', 'rgba(255,214,160,0)'),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
  });
  poolMat.color.setRGB(0.75, 0.62, 0.45);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, lights.length);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const lampPositions = [];
  const head = new THREE.Vector3();
  lights.forEach(([x, z, r], k) => {
    q.setFromAxisAngle(yAxis, r);
    lm.setMatrixAt(k, m4.compose(v.set(x, 0, z), q, sc.set(1, 1, 1)));
    heads.setMatrixAt(k, m4);
    head.set(2.35, 7.6, 0).applyQuaternion(q).add(v.set(x, 0, z));
    lampPositions.push(head.clone());
    pools.setMatrixAt(k, m4.compose(v.set(head.x, 0.2, head.z), q.identity(), sc.set(17, 1, 17)));
  });
  lm.castShadow = true;
  pools.renderOrder = 2;
  group.add(lm, heads, pools);

  // ---- street trees on the cross streets
  const trees = [];
  for (let i = AVES[0]; i < AVES[1]; i++) for (let j = STREETS[0]; j <= STREETS[1]; j++) {
    const sz = (j + 0.5) * PITCH_Z;
    for (const s of [-1, 1]) for (let x = i * PITCH_X + 25; x < (i + 1) * PITCH_X - 25; x += 11 + rnd() * 8) {
      if (rnd() < 0.55) trees.push([x, sz + s * (ST_ROAD / 2 + 1.4), 0.8 + rnd() * 0.5]);
    }
  }
  if (trees.length) {
    const bark = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95 });
    const wood = mergeGeometries([
      new THREE.CylinderGeometry(0.1, 0.18, 3.4, 7).translate(0, 1.7, 0),
      new THREE.CylinderGeometry(0.05, 0.09, 2.2, 5).rotateZ(0.6).translate(0.55, 3.9, 0),
      new THREE.CylinderGeometry(0.05, 0.09, 2.2, 5).rotateZ(-0.55).rotateY(2.1).translate(-0.3, 3.9, 0.45),
      new THREE.CylinderGeometry(0.05, 0.09, 2.2, 5).rotateZ(0.5).rotateY(4.2).translate(-0.3, 3.9, -0.45),
    ].map((g) => g.toNonIndexed()));
    // crown made of crossed leaf cards around an ellipsoid
    const rr = mulberry32(55);
    const cards = [];
    for (let k = 0; k < 22; k++) {
      const a = rr() * Math.PI * 2, el = (rr() - 0.35) * 1.4;
      const px = Math.cos(a) * Math.cos(el) * 1.7, py = 4.7 + Math.sin(el) * 1.4, pz = Math.sin(a) * Math.cos(el) * 1.7;
      const g = new THREE.PlaneGeometry(2.2, 2.2);
      g.rotateX((rr() - 0.5) * 1.6); g.rotateY(rr() * Math.PI); g.rotateZ((rr() - 0.5) * 0.8);
      g.translate(px, py, pz);
      cards.push(g);
    }
    const leafMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 });
    const trunk = new THREE.InstancedMesh(wood, bark, trees.length);
    const crown = new THREE.InstancedMesh(mergeGeometries(cards), leafMat, trees.length);
    trees.forEach(([x, z, s], k) => {
      m4.compose(v.set(x, 0.16, z), q.setFromAxisAngle(yAxis, rr() * 6.28), sc.set(s, s, s));
      trunk.setMatrixAt(k, m4); crown.setMatrixAt(k, m4);
    });
    crown.castShadow = trunk.castShadow = true;
    group.add(trunk, crown);
  }

  // ---- traffic: San Andreas-style low-poly sedans, cabs and SUVs
  const cars = [];
  for (let i = AVES[0]; i <= AVES[1]; i++) {
    const dir = i % 2 === 0 ? -1 : 1; // one-way avenues alternate
    for (const lx of [-8, -4, 0, 4, 8]) {
      for (let z = zMin; z < zMax; z += 6.5 + rnd() * 30) {
        if (i === 0 && Math.abs(lx) < 6 && Math.abs(z) < 25) continue; // keep your spot clear
        const sz = Math.abs(((z / PITCH_Z) - Math.round(z / PITCH_Z - 0.5) - 0.5) * PITCH_Z);
        if (sz < ST_ROAD / 2 + 4) continue;
        if (rnd() < 0.55) {
          const r = rnd();
          cars.push({ x: i * PITCH_X + lx + (rnd() - 0.5) * 0.4, z, dir, type: r < 0.4 ? 'cab' : r < 0.75 ? 'sedan' : 'suv' });
        }
      }
    }
  }
  const types = makeCarTypes();
  const carPaint = [0x1c1c1c, 0xdedede, 0x5a5f66, 0x2a3f66, 0x7a1a1a, 0x9a9da1, 0x234a2e, 0x6b5a3c];
  const col = new THREE.Color();
  for (const [name, t] of Object.entries(types)) {
    const list = cars.filter((c) => (name === 'sedan' ? c.type !== 'suv' : c.type === 'suv'));
    if (!list.length) continue;
    const body = new THREE.InstancedMesh(t.body, new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.55, envMapIntensity: 1.4 }), list.length);
    const glass = new THREE.InstancedMesh(t.glass, new THREE.MeshStandardMaterial({ color: 0x0d1218, roughness: 0.08, metalness: 0.9, envMapIntensity: 1.6 }), list.length);
    const detail = new THREE.InstancedMesh(t.detail, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }), list.length);
    const lamps = new THREE.InstancedMesh(t.lamps, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), list.length);
    const cabs = list.filter((c) => c.type === 'cab');
    const signs = cabs.length ? new THREE.InstancedMesh(t.sign, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 1.4), toneMapped: false }), cabs.length) : null;
    let si = 0;
    list.forEach((c, k) => {
      m4.compose(v.set(c.x, 0, c.z), q.setFromAxisAngle(yAxis, c.dir > 0 ? -Math.PI / 2 : Math.PI / 2), sc.set(1, 1, 1));
      body.setMatrixAt(k, m4); glass.setMatrixAt(k, m4); detail.setMatrixAt(k, m4); lamps.setMatrixAt(k, m4);
      body.setColorAt(k, col.setHex(c.type === 'cab' ? 0xf2b705 : carPaint[(rnd() * carPaint.length) | 0]));
      if (c.type === 'cab') signs.setMatrixAt(si++, m4);
    });
    body.castShadow = detail.castShadow = true;
    group.add(body, glass, detail, lamps);
    if (signs) group.add(signs);
  }

  // ---- sky, reflections, haze
  const sky = skyTexture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(sky).texture;
  pmrem.dispose();

  return {
    group,
    background: sky,
    environment: env,
    fog: new THREE.Fog(0x221d2b, 110, 950),
    spawn: { x: 0, z: 0 },
    lampPositions,
  };
}

// ---------- car models (front of the car points along +x)
function colored(geo, hex) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

function extrudeProfile(pts, width, bevel = 0.05) {
  const shape = new THREE.Shape(pts.map(([px, py]) => new THREE.Vector2(px, py)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -width / 2);
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

function wheelSet(xs, halfTrack, r = 0.36) {
  const parts = [];
  for (const wx of xs) for (const s of [-1, 1]) {
    parts.push(colored(new THREE.CylinderGeometry(r, r, 0.28, 18).rotateX(Math.PI / 2).translate(wx, r, s * halfTrack), 0x101010));
    parts.push(colored(new THREE.CylinderGeometry(r * 0.58, r * 0.58, 0.3, 12).rotateX(Math.PI / 2).translate(wx, r, s * halfTrack), 0xb9bcc0));
    parts.push(colored(new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.32, 8).rotateX(Math.PI / 2).translate(wx, r, s * halfTrack), 0x55585c));
    // dark wheel arch behind the tyre
    parts.push(colored(new THREE.CylinderGeometry(r * 1.18, r * 1.18, 0.02, 18, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(wx, r + 0.02, s * (halfTrack + 0.12)), 0x050505));
  }
  return parts;
}

function makeCarTypes() {
  // ---- sedan / cab (Crown-Vic-ish)
  const sedanBody = extrudeProfile([
    [-2.45, 0.38], [2.45, 0.38], [2.52, 0.62], [2.4, 0.86], [0.9, 0.98], [0.2, 1.4], [-1.05, 1.42], [-1.75, 1.02], [-2.42, 0.96], [-2.52, 0.62],
  ], 1.78);
  const sedanGlass = extrudeProfile([[0.97, 0.99], [0.27, 1.36], [-1.12, 1.36], [-1.84, 1.0]], 1.82, 0.06);
  const sedanDetail = mergeGeometries([
    ...wheelSet([1.5, -1.5], 0.86),
    colored(new THREE.BoxGeometry(0.16, 0.24, 1.84).translate(2.56, 0.5, 0), 0x2a2a2c),     // front bumper
    colored(new THREE.BoxGeometry(0.16, 0.24, 1.84).translate(-2.56, 0.5, 0), 0x2a2a2c),    // rear bumper
    colored(new THREE.BoxGeometry(0.05, 0.18, 0.9).translate(2.53, 0.74, 0), 0x0b0b0b),     // grille
    colored(new THREE.BoxGeometry(4.6, 0.08, 1.88).translate(0, 0.42, 0), 0x1a1a1a),        // rocker trim
    colored(new THREE.BoxGeometry(0.08, 0.42, 0.06).translate(-0.4, 1.17, 0.985), 0x111111),   // B-pillars
    colored(new THREE.BoxGeometry(0.08, 0.42, 0.06).translate(-0.4, 1.17, -0.985), 0x111111),
    colored(new THREE.BoxGeometry(0.12, 0.08, 0.16).translate(0.75, 1.02, 1.0), 0x111111), // mirrors
    colored(new THREE.BoxGeometry(0.12, 0.08, 0.16).translate(0.75, 1.02, -1.0), 0x111111),
  ]);
  const sedanLamps = mergeGeometries([
    colored(new THREE.BoxGeometry(0.06, 0.13, 0.36).translate(2.52, 0.76, 0.66), 0xffffff),
    colored(new THREE.BoxGeometry(0.06, 0.13, 0.36).translate(2.52, 0.76, -0.66), 0xffffff),
    colored(new THREE.BoxGeometry(0.06, 0.15, 0.4).translate(-2.53, 0.78, 0.64), 0xff1a10),
    colored(new THREE.BoxGeometry(0.06, 0.15, 0.4).translate(-2.53, 0.78, -0.64), 0xff1a10),
  ]);
  // HDR boost so they bloom
  for (const g of [sedanLamps]) { const c = g.attributes.color.array; for (let i = 0; i < c.length; i++) c[i] *= 4; }
  const sign = new THREE.BoxGeometry(0.32, 0.26, 0.9).translate(-0.4, 1.6, 0);

  // ---- SUV
  const suvBody = extrudeProfile([
    [-2.42, 0.5], [2.42, 0.5], [2.5, 0.78], [2.35, 1.08], [1.2, 1.18], [0.6, 1.82], [-2.3, 1.84], [-2.45, 1.25],
  ], 1.86);
  const suvGlass = extrudeProfile([[1.27, 1.17], [0.66, 1.78], [-2.32, 1.78], [-2.47, 1.22]], 1.92, 0.06);
  const suvDetail = mergeGeometries([
    ...wheelSet([1.55, -1.5], 0.9, 0.42),
    colored(new THREE.BoxGeometry(0.18, 0.3, 1.94).translate(2.55, 0.62, 0), 0x202022),
    colored(new THREE.BoxGeometry(0.18, 0.3, 1.94).translate(-2.5, 0.62, 0), 0x202022),
    colored(new THREE.BoxGeometry(0.05, 0.26, 1.1).translate(2.53, 0.92, 0), 0x0b0b0b),
    colored(new THREE.BoxGeometry(4.7, 0.12, 1.98).translate(0, 0.56, 0), 0x18181a),
    colored(new THREE.BoxGeometry(3.0, 0.06, 0.06).translate(-0.8, 1.92, 0.75), 0x222222),  // roof rails
    colored(new THREE.BoxGeometry(3.0, 0.06, 0.06).translate(-0.8, 1.92, -0.75), 0x222222),
    colored(new THREE.BoxGeometry(0.08, 0.6, 0.06).translate(-0.7, 1.47, 1.035), 0x111111),
    colored(new THREE.BoxGeometry(0.08, 0.6, 0.06).translate(-0.7, 1.47, -1.035), 0x111111),
  ]);
  const suvLamps = mergeGeometries([
    colored(new THREE.BoxGeometry(0.06, 0.16, 0.42).translate(2.5, 0.98, 0.68), 0xffffff),
    colored(new THREE.BoxGeometry(0.06, 0.16, 0.42).translate(2.5, 0.98, -0.68), 0xffffff),
    colored(new THREE.BoxGeometry(0.06, 0.4, 0.16).translate(-2.47, 1.1, 0.82), 0xff1a10),
    colored(new THREE.BoxGeometry(0.06, 0.4, 0.16).translate(-2.47, 1.1, -0.82), 0xff1a10),
  ]);
  { const c = suvLamps.attributes.color.array; for (let i = 0; i < c.length; i++) c[i] *= 4; }

  return {
    sedan: { body: sedanBody, glass: sedanGlass, detail: sedanDetail, lamps: sedanLamps, sign },
    suv: { body: suvBody, glass: suvGlass, detail: suvDetail, lamps: suvLamps, sign },
  };
}
