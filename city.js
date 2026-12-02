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

function facadeTexture(style, renderer, seed) {
  const s = STYLES[style];
  const rnd = mulberry32(seed);
  return canvasTex(512, 448, (x, w, h) => {
    const bayW = w / 4, flH = h / 4;
    if (s.curtain) {
      for (let f = 0; f < 4; f++) for (let b = 0; b < 8; b++) {
        x.fillStyle = s.glass[(rnd() * s.glass.length) | 0];
        x.fillRect(b * w / 8, f * flH, w / 8, flH);
        const g = x.createLinearGradient(0, f * flH, 0, (f + 1) * flH);
        g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(b * w / 8, f * flH, w / 8, flH);
      }
      x.fillStyle = s.spandrel;
      for (let f = 0; f < 4; f++) x.fillRect(0, f * flH + flH - 16, w, 16);
      x.fillStyle = s.frame;
      for (let b = 0; b <= 8; b++) x.fillRect(b * w / 8 - 2, 0, 4, h);
      for (let f = 0; f <= 4; f++) x.fillRect(0, f * flH - 2, w, 4);
      return;
    }
    // masonry wall with subtle courses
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
        }
        continue;
      }
      for (let b = 0; b < 4; b++) {
        const ww = bayW * s.winW, wh = flH * s.winH;
        const wx = b * bayW + (bayW - ww) / 2, wy = f * flH + (flH - wh) * 0.45;
        x.fillStyle = s.frame; x.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
        x.fillStyle = s.glass[(rnd() * s.glass.length) | 0]; x.fillRect(wx, wy, ww, wh);
        // reflection + blinds variety
        const g = x.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, 'rgba(200,220,255,0.22)'); g.addColorStop(0.5, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
        if (rnd() < 0.3) { x.fillStyle = `rgba(230,220,200,${0.4 + rnd() * 0.4})`; x.fillRect(wx, wy, ww, wh * (0.2 + rnd() * 0.5)); }
        x.fillStyle = s.frame; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillRect(wx, wy + wh / 2 - 2, ww, 4);
        if (s.sill) { x.fillStyle = '#d9d0c0'; x.fillRect(wx - 8, wy + wh + 4, ww + 16, 7); }
      }
    }
  }, renderer);
}

function storefrontTexture(renderer) {
  const rnd = mulberry32(77);
  const awn = ['#1d5c3a', '#8c1c22', '#1f3d7a', '#222', '#b5651d', '#5b2a6e', '#0f6c74', '#c2a14a'];
  return canvasTex(1024, 288, (x, w, h) => {
    x.fillStyle = '#2a2a2c'; x.fillRect(0, 0, w, h);
    let px = 0;
    while (px < w) {
      const sw = 150 + rnd() * 170;
      const col = awn[(rnd() * awn.length) | 0];
      // sign band
      x.fillStyle = col; x.fillRect(px, 0, sw, 56);
      x.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 4 + rnd() * 5; i++) x.fillRect(px + 16 + i * 18, 22, 12, 14);
      // glass
      const g = x.createLinearGradient(0, 70, 0, h);
      g.addColorStop(0, '#5a6a78'); g.addColorStop(0.5, '#2b3540'); g.addColorStop(1, '#1d242b');
      x.fillStyle = g; x.fillRect(px + 8, 70, sw - 16, h - 90);
      x.fillStyle = 'rgba(255,240,210,0.25)'; x.fillRect(px + 8, 150, sw - 16, h - 170);
      // door + mullions
      x.fillStyle = '#151515'; x.fillRect(px + sw - 60, 90, 40, h - 110);
      x.fillStyle = '#111'; for (let m = px + 8; m < px + sw - 8; m += 48) x.fillRect(m, 70, 3, h - 90);
      x.fillStyle = '#4a4a4a'; x.fillRect(px, h - 20, sw, 20);
      px += sw;
    }
  }, renderer);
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
  c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#3f78c4'); g.addColorStop(0.32, '#7fa9db'); g.addColorStop(0.49, '#d3e0ea');
  g.addColorStop(0.5, '#c9d4dd'); g.addColorStop(1, '#8a8f94');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
  // soft clouds
  const rnd = mulberry32(9);
  for (let i = 0; i < 40; i++) {
    const cx = rnd() * 1024, cy = 60 + rnd() * 150, r = 30 + rnd() * 80;
    const cg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    cg.addColorStop(0, 'rgba(255,255,255,0.35)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = cg; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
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
    facadeMats[s] = new THREE.MeshStandardMaterial({
      map: facadeTexture(s, renderer, 100 + k),
      roughness: curtain ? 0.18 : 0.85,
      metalness: curtain ? 0.65 : 0.05,
      envMapIntensity: curtain ? 1.2 : 0.5,
    });
  });
  const storeMat = new THREE.MeshStandardMaterial({ map: storefrontTexture(renderer), roughness: 0.45, metalness: 0.15 });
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
  const road = new THREE.Mesh(new THREE.PlaneGeometry(extX * 3, extZ * 3), new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92 }));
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

  // ---- streetlights along avenue sidewalks
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.1, 0.14, 8, 8).translate(0, 4, 0),
    new THREE.BoxGeometry(2.4, 0.12, 0.12).translate(1.2, 7.9, 0),
    new THREE.BoxGeometry(0.7, 0.18, 0.35).translate(2.35, 7.8, 0),
  ].map((g) => g.toNonIndexed()));
  const lights = [];
  for (let i = AVES[0]; i <= AVES[1]; i++) for (const s of [-1, 1]) {
    for (let z = zMin + 12; z < zMax; z += 32) lights.push([i * PITCH_X + s * (AVE_ROAD / 2 + 0.8), z, s < 0 ? 0 : Math.PI]);
  }
  const lm = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x2f3a33, roughness: 0.5, metalness: 0.5 }), lights.length);
  const yAxis = new THREE.Vector3(0, 1, 0);
  lights.forEach(([x, z, r], k) => lm.setMatrixAt(k, m4.compose(v.set(x, 0, z), q.setFromAxisAngle(yAxis, r), sc.set(1, 1, 1))));
  lm.castShadow = true;
  group.add(lm);

  // ---- street trees on the cross streets
  const trees = [];
  for (let i = AVES[0]; i < AVES[1]; i++) for (let j = STREETS[0]; j <= STREETS[1]; j++) {
    const sz = (j + 0.5) * PITCH_Z;
    for (const s of [-1, 1]) for (let x = i * PITCH_X + 25; x < (i + 1) * PITCH_X - 25; x += 11 + rnd() * 8) {
      if (rnd() < 0.55) trees.push([x, sz + s * (ST_ROAD / 2 + 1.4), 0.8 + rnd() * 0.5]);
    }
  }
  if (trees.length) {
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 3, 6).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: 0x4a3a2c }), trees.length);
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.2, 1).translate(0, 4.6, 0), new THREE.MeshStandardMaterial({ color: 0x4d6b35, roughness: 0.95, flatShading: true }), trees.length);
    trees.forEach(([x, z, s], k) => { m4.compose(v.set(x, 0.16, z), q.identity(), sc.set(s, s, s)); trunk.setMatrixAt(k, m4); crown.setMatrixAt(k, m4); });
    crown.castShadow = trunk.castShadow = true;
    group.add(trunk, crown);
  }

  // ---- traffic: yellow cabs + cars, parked/queued in avenue lanes
  const cars = [];
  for (let i = AVES[0]; i <= AVES[1]; i++) for (const lx of [-8, -4, 0, 4, 8]) {
    for (let z = zMin; z < zMax; z += 6 + rnd() * 30) {
      if (i === 0 && Math.abs(lx) < 6 && Math.abs(z) < 25) continue; // keep the spot around you clear
      const sz = Math.abs(((z / PITCH_Z) - Math.round(z / PITCH_Z - 0.5) - 0.5) * PITCH_Z);
      if (sz < ST_ROAD / 2 + 4) continue;
      if (rnd() < 0.55) cars.push([i * PITCH_X + lx, z, rnd() < 0.45]);
    }
  }
  const bodyGeo = mergeGeometries([
    new THREE.BoxGeometry(1.9, 0.75, 4.8).translate(0, 0.65, 0),
    new THREE.BoxGeometry(1.7, 0.6, 2.4).translate(0, 1.32, -0.2),
  ].map((g) => g.toNonIndexed()));
  const wheelGeo = new THREE.BoxGeometry(2.0, 0.55, 4.0).translate(0, 0.28, 0);
  const carMesh = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4 }), cars.length);
  const wheelMesh = new THREE.InstancedMesh(wheelGeo, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }), cars.length);
  const palette = [0x1c1c1c, 0xdedede, 0x5a5f66, 0x2a3f66, 0x7a1a1a, 0x9a9da1];
  const col = new THREE.Color();
  cars.forEach(([x, z, cab], k) => {
    m4.compose(v.set(x, 0, z), q.identity(), sc.set(1, 1, 1));
    carMesh.setMatrixAt(k, m4); wheelMesh.setMatrixAt(k, m4);
    carMesh.setColorAt(k, col.setHex(cab ? 0xf2b705 : palette[(rnd() * palette.length) | 0]));
  });
  carMesh.castShadow = true;
  group.add(carMesh, wheelMesh);

  // ---- sky, reflections, haze
  const sky = skyTexture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(sky).texture;
  pmrem.dispose();

  return {
    group,
    background: sky,
    environment: env,
    fog: new THREE.Fog(0xc7d3de, 160, 1100),
    spawn: { x: 0, z: 0 },
  };
}
