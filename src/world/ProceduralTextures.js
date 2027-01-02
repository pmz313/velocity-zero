import {
  BackSide,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  LinearFilter,
  Mesh,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';

/**
 * 100% Local-First Procedural PBR Texture & Environment Reflection Generator.
 * Generates crisp, tileable CanvasTextures (albedo, bump, roughness, emissive)
 * shared across ALL infinite chunks with zero external URLs or runtime memory leaks.
 * Gracefully no-ops in headless Node.js (audit script) when `document` is absent.
 */

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalizeTexture(canvas, { repeatX = 1, repeatY = 1, srgb = true } = {}) {
  if (!canvas) return null;
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Deterministic pseudo-random helper for crisp procedural grain
function hash2(x, y, seed = 1337) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function createAsphaltSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#253042';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, 256, 256);

  // Gritty road aggregate speckles
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(hash2(i, 1, 11) * 256);
    const y = Math.floor(hash2(i, 2, 11) * 256);
    const v = hash2(i, 3, 11);
    const sz = v > 0.85 ? 2 : 1;
    const tone = Math.floor(26 + v * 40);
    ctx.fillStyle = `rgb(${tone}, ${tone + 8}, ${tone + 18})`;
    ctx.fillRect(x, y, sz, sz);
    const bt = Math.floor(70 + v * 120);
    bctx.fillStyle = `rgb(${bt},${bt},${bt})`;
    bctx.fillRect(x, y, sz, sz);
  }

  // Subtle weathered tire tracks & expansion joints
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.fillRect(48, 0, 32, 256);
  ctx.fillRect(176, 0, 32, 256);

  // Crisp solar-cyber dashed lane dividers & reflective road cat's-eye studs
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.fillRect(124, 18, 8, 62);
  ctx.fillRect(124, 146, 8, 62);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.48)';
  ctx.fillRect(125, 102, 6, 8);
  ctx.fillRect(125, 230, 6, 8);

  // Subtle asphalt shoulder edge pinstripes
  ctx.fillStyle = 'rgba(250, 204, 21, 0.36)';
  ctx.fillRect(10, 0, 3, 256);
  ctx.fillRect(243, 0, 3, 256);

  ctx.strokeStyle = 'rgba(10, 15, 28, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  bctx.strokeStyle = '#303030';
  bctx.lineWidth = 2;
  bctx.beginPath();
  bctx.moveTo(0, 128);
  bctx.lineTo(256, 128);
  bctx.stroke();

  return {
    map: finalizeTexture(c, { repeatX: 6, repeatY: 6, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 6, repeatY: 6, srgb: false }),
  };
}

function createSidewalkSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#b4b4b4';
  bctx.fillRect(0, 0, 256, 256);

  const tiles = 4;
  const step = 256 / tiles;
  for (let tx = 0; tx < tiles; tx++) {
    for (let ty = 0; ty < tiles; ty++) {
      const shade = Math.floor((hash2(tx, ty, 29) - 0.5) * 18);
      ctx.fillStyle = `rgb(${203 + shade}, ${213 + shade}, ${225 + shade})`;
      ctx.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.42)';
      ctx.lineWidth = 2;
      ctx.strokeRect(tx * step + 1, ty * step + 1, step - 2, step - 2);

      bctx.strokeStyle = '#404040';
      bctx.lineWidth = 3;
      bctx.strokeRect(tx * step + 1, ty * step + 1, step - 2, step - 2);
    }
  }

  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(hash2(i, 4, 29) * 256);
    const y = Math.floor(hash2(i, 5, 29) * 256);
    const alpha = 0.06 + hash2(i, 6, 29) * 0.08;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(51,65,85,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  return {
    map: finalizeTexture(c, { repeatX: 4, repeatY: 4, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 4, repeatY: 4, srgb: false }),
  };
}

function createConcretePanelSet(baseHex, accentHex, seed = 41) {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#a0a0a0';
  bctx.fillRect(0, 0, 256, 256);

  // Architectural precast panel courses
  const rows = 4;
  const cols = 2;
  const rw = 256 / cols;
  const rh = 256 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (rw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const px = col * rw + offset;
      const py = r * rh;
      const v = (hash2(col + 10, r, seed) - 0.5) * 16;
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${Math.abs(v) / 220})` : `rgba(15,23,42,${Math.abs(v) / 220})`;
      ctx.fillRect(px + 2, py + 2, rw - 4, rh - 4);

      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, rw - 2, rh - 2);

      // Subtle architectural tie-rod pinholes
      ctx.fillStyle = accentHex;
      ctx.fillRect(px + 10, py + 10, 3, 3);
      ctx.fillRect(px + rw - 13, py + 10, 3, 3);
      ctx.fillRect(px + 10, py + rh - 13, 3, 3);
      ctx.fillRect(px + rw - 13, py + rh - 13, 3, 3);

      bctx.strokeStyle = '#3a3a3a';
      bctx.lineWidth = 3;
      bctx.strokeRect(px + 1, py + 1, rw - 2, rh - 2);
    }
  }

  for (let i = 0; i < 1800; i++) {
    const x = Math.floor(hash2(i, 1, seed) * 256);
    const y = Math.floor(hash2(i, 2, seed) * 256);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.05)';
    ctx.fillRect(x, y, 2, 2);
  }

  return {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 3, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 2, repeatY: 3, srgb: false }),
  };
}

function createGlassCurtainSet({ dark = false } = {}) {
  const c = makeCanvas(256, 256);
  const e = makeCanvas(256, 256);
  const r = makeCanvas(256, 256);
  if (!c || !e || !r) return { map: null, emissiveMap: null, roughnessMap: null };
  const ctx = c.getContext('2d');
  const ectx = e.getContext('2d');
  const rctx = r.getContext('2d');

  ctx.fillStyle = dark ? '#0f172a' : '#0284c7';
  ctx.fillRect(0, 0, 256, 256);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 256);
  rctx.fillStyle = '#242424'; // super glossy glass panes
  rctx.fillRect(0, 0, 256, 256);

  const cols = 8;
  const rows = 4;
  const pw = 256 / cols;
  const ph = 256 / rows;

  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      const h = hash2(x, y, dark ? 71 : 83);
      const px = x * pw;
      const py = y * ph;

      // Subtle vertical sky/room gradient inside each curtain pane
      const grad = ctx.createLinearGradient(px, py, px, py + ph);
      if (dark) {
        grad.addColorStop(0, h > 0.65 ? '#38bdf8' : '#1e3a5f');
        grad.addColorStop(0.55, '#0f172a');
        grad.addColorStop(1, '#1e293b');
      } else {
        grad.addColorStop(0, '#bae6fd');
        grad.addColorStop(0.45, '#38bdf8');
        grad.addColorStop(1, '#0369a1');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(px + 2, py + 3, pw - 4, ph - 6);

      // Diagonal sun sheen across pane
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(px + 3, py + ph - 5);
      ctx.lineTo(px + pw - 3, py + 5);
      ctx.lineTo(px + pw - 3, py + 15);
      ctx.lineTo(px + 3, py + ph - 1);
      ctx.closePath();
      ctx.fill();

      // Occasional glowing warm/cyan office window interior
      if (h > 0.62) {
        ectx.fillStyle = h > 0.85 ? '#38bdf8' : '#fde68a';
        ectx.fillRect(px + 4, py + 8, pw - 8, ph - 16);
      } else if (!dark) {
        ectx.fillStyle = '#075985';
        ectx.fillRect(px + 4, py + 8, pw - 8, ph - 16);
      }

      // Metallic mullions (rougher than glass)
      rctx.strokeStyle = '#909090';
      rctx.lineWidth = 4;
      rctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      ctx.strokeStyle = dark ? '#090e1a' : '#0c4a6e';
      ctx.lineWidth = 3;
      ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
    }
  }

  return {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 1, srgb: true }),
    emissiveMap: finalizeTexture(e, { repeatX: 2, repeatY: 1, srgb: true }),
    roughnessMap: finalizeTexture(r, { repeatX: 2, repeatY: 1, srgb: false }),
  };
}

function createGrassSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#22c55e';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 4500; i++) {
    const x = Math.floor(hash2(i, 1, 97) * 256);
    const y = Math.floor(hash2(i, 2, 97) * 256);
    const v = hash2(i, 3, 97);
    ctx.fillStyle = v > 0.65 ? '#4ade80' : v < 0.32 ? '#15803d' : '#16a34a';
    ctx.fillRect(x, y, 2, 4);
    const bv = Math.floor(70 + v * 130);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 4);
  }

  return {
    map: finalizeTexture(c, { repeatX: 4, repeatY: 4, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 4, repeatY: 4, srgb: false }),
  };
}

function createFoliageSet() {
  const c = makeCanvas(128, 128);
  const b = makeCanvas(128, 128);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  // Rich botanical emerald base
  ctx.fillStyle = '#14532d';
  ctx.fillRect(0, 0, 128, 128);
  bctx.fillStyle = '#484848';
  bctx.fillRect(0, 0, 128, 128);

  const leafPalette = ['#15803d', '#16a34a', '#22c55e', '#4ade80', '#059669', '#166534'];
  // Layered overlapping rounded leaf tufts (seamless wrap across edges)
  for (let i = 0; i < 190; i++) {
    const cx = hash2(i, 1, 121) * 128;
    const cy = hash2(i, 2, 121) * 128;
    const r = 4.5 + hash2(i, 3, 121) * 7.5;
    const toneIdx = Math.floor(hash2(i, 4, 121) * leafPalette.length);
    const col = leafPalette[toneIdx];
    const bv = Math.floor(95 + (toneIdx / leafPalette.length) * 140);

    for (const ox of [-128, 0, 128]) {
      for (const oy of [-128, 0, 128]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + r < 0 || px - r > 128 || py + r < 0 || py - r > 128) continue;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * 0.72, hash2(i, 5, 121) * Math.PI, 0, Math.PI * 2);
        ctx.fill();

        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.beginPath();
        bctx.ellipse(px, py, r * 0.9, r * 0.65, hash2(i, 5, 121) * Math.PI, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }

  return {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 2, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 2, repeatY: 2, srgb: false }),
  };
}

function createIndustrialCorrugatedSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#ea580c';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);

  // Corrugated vertical ribs
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x, 0, 5, 256);
    ctx.fillStyle = 'rgba(15,23,42,0.22)';
    ctx.fillRect(x + 8, 0, 6, 256);

    bctx.fillStyle = '#dcdcdc';
    bctx.fillRect(x, 0, 6, 256);
    bctx.fillStyle = '#383838';
    bctx.fillRect(x + 8, 0, 6, 256);
  }

  // Bottom hazard stripe band
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 224, 256, 32);
  ctx.fillStyle = '#facc15';
  for (let x = -32; x < 288; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 256);
    ctx.lineTo(x + 14, 256);
    ctx.lineTo(x + 30, 224);
    ctx.lineTo(x + 16, 224);
    ctx.closePath();
    ctx.fill();
  }

  return {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 2, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 2, repeatY: 2, srgb: false }),
  };
}

function createBridgeSteelSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  // Iconic Solar-Vermilion / International-Orange bridge steel plates
  ctx.fillStyle = '#dc3c22';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#909090';
  bctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      const v = (hash2(x, y, 211) - 0.5) * 14;
      ctx.fillStyle = v > 0 ? 'rgba(255,220,200,0.08)' : 'rgba(60,10,5,0.1)';
      ctx.fillRect(x + 2, y + 2, 60, 60);
      ctx.strokeStyle = 'rgba(69, 10, 10, 0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1, y + 1, 62, 62);

      // Steel rivets
      ctx.fillStyle = 'rgba(255, 200, 180, 0.35)';
      bctx.fillStyle = '#e5e5e5';
      for (let rx = 8; rx <= 56; rx += 16) {
        ctx.fillRect(x + rx, y + 7, 3, 3);
        ctx.fillRect(x + rx, y + 54, 3, 3);
        bctx.fillRect(x + rx, y + 7, 3, 3);
        bctx.fillRect(x + rx, y + 54, 3, 3);
      }
      bctx.strokeStyle = '#303030';
      bctx.lineWidth = 3;
      bctx.strokeRect(x + 1, y + 1, 62, 62);
    }
  }

  return {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 6, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 2, repeatY: 6, srgb: false }),
  };
}

function createBridgeDeckSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(hash2(i, 1, 313) * 256);
    const y = Math.floor(hash2(i, 2, 313) * 256);
    const t = Math.floor(24 + hash2(i, 3, 313) * 32);
    ctx.fillStyle = `rgb(${t},${t + 6},${t + 14})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Twin gold centerlines & crisp white edge stripes
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(10, 0, 8, 256);
  ctx.fillRect(238, 0, 8, 256);

  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(121, 0, 5, 256);
  ctx.fillRect(130, 0, 5, 256);

  // Dashed lane lines
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  for (let y = 16; y < 256; y += 64) {
    ctx.fillRect(66, y, 4, 34);
    ctx.fillRect(186, y, 4, 34);
  }

  // Bridge steel expansion joint seams
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 126, 256, 4);
  bctx.fillStyle = '#202020';
  bctx.fillRect(0, 126, 256, 4);

  return {
    map: finalizeTexture(c, { repeatX: 1, repeatY: 12, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 1, repeatY: 12, srgb: false }),
  };
}

function createRampChevronSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  // Clean dark obsidian traction deck (no dense fine grid -> zero moire shimmer at distance!)
  ctx.fillStyle = '#0d1526';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, 256, 256);

  // Bold electric-blue lateral guide rails
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(8, 0, 12, 256);
  ctx.fillRect(236, 0, 12, 256);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(11, 0, 6, 256);
  ctx.fillRect(239, 0, 6, 256);

  // Crisp high-visibility gold/amber launch chevrons with clean shadow outline
  for (let y = 44; y < 256; y += 84) {
    ctx.fillStyle = '#090f1c';
    ctx.beginPath();
    ctx.moveTo(128, y - 24);
    ctx.lineTo(216, y + 14);
    ctx.lineTo(216, y + 38);
    ctx.lineTo(128, y);
    ctx.lineTo(40, y + 38);
    ctx.lineTo(40, y + 14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(128, y - 20);
    ctx.lineTo(210, y + 14);
    ctx.lineTo(210, y + 32);
    ctx.lineTo(128, y - 2);
    ctx.lineTo(46, y + 32);
    ctx.lineTo(46, y + 14);
    ctx.closePath();
    ctx.fill();

    bctx.fillStyle = '#d4d4d4';
    bctx.beginPath();
    bctx.moveTo(128, y - 20);
    bctx.lineTo(210, y + 14);
    bctx.lineTo(210, y + 32);
    bctx.lineTo(128, y - 2);
    bctx.lineTo(46, y + 32);
    bctx.lineTo(46, y + 14);
    bctx.closePath();
    bctx.fill();
  }

  return {
    map: finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 1, repeatY: 1, srgb: false }),
  };
}

function createTechArmorSet() {
  const c = makeCanvas(128, 128);
  const b = makeCanvas(128, 128);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  // Neutral-bright high-contrast carbon-fiber weave (multiplies cleanly with suitMat obsidian color!)
  ctx.fillStyle = '#b8c4d8';
  ctx.fillRect(0, 0, 128, 128);
  bctx.fillStyle = '#707070';
  bctx.fillRect(0, 0, 128, 128);

  // Twill carbon-fiber woven cells
  const step = 16;
  for (let y = 0; y < 128; y += step) {
    for (let x = 0; x < 128; x += step) {
      const even = ((x / step) + (y / step)) % 2 === 0;
      ctx.fillStyle = even ? '#dde6f5' : '#64748b';
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
      ctx.fillStyle = even ? '#f8fafc' : '#475569';
      ctx.fillRect(x + 2, y + 2, step - 4, 3);

      bctx.fillStyle = even ? '#d8d8d8' : '#484848';
      bctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }

  // Subtle armored seam lines
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, 124, 124);
  bctx.strokeStyle = '#242424';
  bctx.lineWidth = 2;
  bctx.strokeRect(2, 2, 124, 124);

  return {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 2, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 2, repeatY: 2, srgb: false }),
  };
}

function createCrateSet() {
  const c = makeCanvas(128, 128);
  const b = makeCanvas(128, 128);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 128);
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 118, 118);

  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(12, 12);
  ctx.lineTo(116, 116);
  ctx.moveTo(116, 12);
  ctx.lineTo(12, 116);
  ctx.stroke();

  bctx.strokeStyle = '#e0e0e0';
  bctx.lineWidth = 10;
  bctx.strokeRect(5, 5, 118, 118);

  return {
    map: finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 1, repeatY: 1, srgb: false }),
  };
}

function createTerracottaBrickSet() {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return { map: null, bumpMap: null };
  const ctx = c.getContext('2d');
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#9a4a3a';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);

  const bh = 16;
  const bw = 32;
  for (let row = 0; row < 16; row++) {
    const off = (row % 2) * (bw * 0.5);
    for (let col = -1; col <= 8; col++) {
      const x = col * bw + off;
      const y = row * bh;
      const v = hash2(col + 20, row, 409);
      const r = Math.floor(138 + v * 36);
      const g = Math.floor(62 + v * 22);
      const bl = Math.floor(48 + v * 18);
      ctx.fillStyle = `rgb(${r},${g},${bl})`;
      ctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);

      bctx.fillStyle = `rgb(${Math.floor(150 + v * 50)},${Math.floor(150 + v * 50)},${Math.floor(150 + v * 50)})`;
      bctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      bctx.strokeStyle = '#363636';
      bctx.lineWidth = 2;
      bctx.strokeRect(x, y, bw, bh);
    }
  }

  // Limestone horizontal cornice stringcourse
  ctx.fillStyle = '#e7e5e4';
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 128, 256, 6);

  return {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 3, srgb: true }),
    bumpMap: finalizeTexture(b, { repeatX: 2, repeatY: 3, srgb: false }),
  };
}

function createTokyoSignSet() {
  const c = makeCanvas(128, 256);
  const e = makeCanvas(128, 256);
  if (!c || !e) return { map: null, emissiveMap: null };
  const ctx = c.getContext('2d');
  const ectx = e.getContext('2d');

  ctx.fillStyle = '#090d1a';
  ctx.fillRect(0, 0, 128, 256);
  ectx.fillStyle = '#050812';
  ectx.fillRect(0, 0, 128, 256);

  // Vivid Shinjuku/Shibuya geometric vertical signage bars & glowing glyphs
  const colors = ['#00e5ff', '#ff2e97', '#ffb703', '#38bdf8', '#f43f5e'];
  for (let i = 0; i < 6; i++) {
    const y = 10 + i * 40;
    const col = colors[i % colors.length];
    ctx.fillStyle = col;
    ectx.fillStyle = col;
    ctx.fillRect(14, y, 100, 28);
    ectx.fillRect(14, y, 100, 28);

    // Inner cyber-glyph cutouts
    ctx.fillStyle = '#0a0f1e';
    ectx.fillStyle = '#0a0f1e';
    ctx.fillRect(24, y + 6, 26, 6);
    ctx.fillRect(58, y + 6, 46, 6);
    ctx.fillRect(24, y + 16, 62, 6);
    ectx.fillRect(24, y + 6, 26, 6);
    ectx.fillRect(58, y + 6, 46, 6);
    ectx.fillRect(24, y + 16, 62, 6);
  }

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 248);
  ectx.strokeStyle = '#e0f2fe';
  ectx.lineWidth = 4;
  ectx.strokeRect(4, 4, 120, 248);

  return {
    map: finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true }),
    emissiveMap: finalizeTexture(e, { repeatX: 1, repeatY: 1, srgb: true }),
  };
}

let _cachedLibrary = null;

export function getProceduralTextures() {
  if (_cachedLibrary) return _cachedLibrary;
  _cachedLibrary = {
    asphalt: createAsphaltSet(),
    sidewalk: createSidewalkSet(),
    concreteWhite: createConcretePanelSet('#f1f5f9', 'rgba(100,116,139,0.28)', 41),
    concreteCream: createConcretePanelSet('#fef3c7', 'rgba(180,140,80,0.28)', 53),
    concreteBlue: createConcretePanelSet('#dbeafe', 'rgba(59,130,246,0.24)', 67),
    concreteSlate: createConcretePanelSet('#334155', 'rgba(15,23,42,0.52)', 79),
    terracottaBrick: createTerracottaBrickSet(),
    tokyoSign: createTokyoSignSet(),
    glassCyan: createGlassCurtainSet({ dark: false }),
    glassDark: createGlassCurtainSet({ dark: true }),
    parkGrass: createGrassSet(),
    treeLeaves: createFoliageSet(),
    industrialOrange: createIndustrialCorrugatedSet(),
    bridgeSteel: createBridgeSteelSet(),
    bridgeDeck: createBridgeDeckSet(),
    ramp: createRampChevronSet(),
    runnerArmor: createTechArmorSet(),
    crate: createCrateSet(),
  };
  return _cachedLibrary;
}

/**
 * Generates a lightweight procedural sky-and-sun PMREM environment map for realistic
 * reflections on skyscraper glass, metallic armor, suspension steel, and water.
 */
export function createProceduralEnvMap(renderer) {
  if (!renderer || typeof document === 'undefined') return null;
  try {
    const pmrem = new PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new Scene();
    const skyGeo = new SphereGeometry(50, 16, 12);
    const skyMat = new ShaderMaterial({
      side: BackSide,
      uniforms: {
        uTop: { value: new Color(0x1d8cf8) },
        uMid: { value: new Color(0xbce8ff) },
        uHorizon: { value: new Color(0xfff1cc) },
        uGround: { value: new Color(0x28364a) },
        uSunDir: { value: new Vector3(0.42, 0.58, -0.7).normalize() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float y = d.y;
          vec3 col = y >= 0.0
            ? mix(uHorizon, mix(uMid, uTop, smoothstep(0.08, 0.72, y)), smoothstep(0.0, 0.28, y))
            : mix(uHorizon, uGround, smoothstep(0.0, -0.35, y));
          float sunAmt = max(0.0, dot(d, uSunDir));
          col += vec3(2.4, 2.2, 1.8) * pow(sunAmt, 48.0);
          col += vec3(0.55, 0.45, 0.3) * pow(sunAmt, 6.0);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new Mesh(skyGeo, skyMat);
    envScene.add(skyMesh);

    const rt = pmrem.fromScene(envScene, 0.035);
    skyGeo.dispose();
    skyMat.dispose();
    pmrem.dispose();
    return rt.texture;
  } catch {
    return null;
  }
}

export const TRIM_SHEET_COLS = 8;
export const TRIM_SHEET_ROWS = 4;
const TRIM_TILE_PX = 128; // 1024x512 atlas = 4x smaller GPU L2 cache footprint!

/**
 * Unified 8x4 PBR Trim Sheet layout for all 23 Voxel Metropolis materials.
 * Packs albedo, bump, roughness (G) + metalness (B), and emissive into 4 shared textures
 * so an entire city chunk renders in 1-2 quantized draw calls!
 */
export const TRIM_TILE_SPECS = {
  asphalt: { col: 0, row: 0, texKey: 'asphalt', tint: '#3a485e', rough: 0.86, metal: 0.06, tileU: 12, tileV: 12 },
  sidewalk: { col: 1, row: 0, texKey: 'sidewalk', tint: '#dbe3ed', rough: 0.78, metal: 0.05, tileU: 8, tileV: 8 },
  roadLine: { col: 2, row: 0, solid: '#e2e8f0', emissive: '#334155', rough: 0.7, metal: 0.04, tileU: 4, tileV: 4, isDetail: true },
  concreteWhite: { col: 3, row: 0, texKey: 'concreteWhite', tint: '#f1f5f9', rough: 0.64, metal: 0.08, tileU: 9, tileV: 9 },
  concreteCream: { col: 4, row: 0, texKey: 'concreteCream', tint: '#faf3e3', rough: 0.66, metal: 0.08, tileU: 9, tileV: 9 },
  concreteBlue: { col: 5, row: 0, texKey: 'concreteBlue', tint: '#e6effa', rough: 0.6, metal: 0.12, tileU: 9, tileV: 9 },
  concreteSlate: { col: 6, row: 0, texKey: 'concreteSlate', tint: '#e2e8f0', rough: 0.5, metal: 0.28, tileU: 9, tileV: 9 },
  terracottaBrick: { col: 7, row: 0, texKey: 'terracottaBrick', tint: '#f5f0ec', rough: 0.82, metal: 0.05, tileU: 7, tileV: 7 },

  glassCyan: { col: 0, row: 1, texKey: 'glassCyan', tint: '#cbe8f8', emissiveTint: '#1e6e99', rough: 0.2, metal: 0.62, tileU: 8, tileV: 8 },
  glassDark: { col: 1, row: 1, texKey: 'glassDark', tint: '#b8c5d6', emissiveTint: '#2b5470', rough: 0.22, metal: 0.68, tileU: 8, tileV: 8 },
  trimCyan: { col: 2, row: 1, solid: '#00d4f0', emissive: '#00b8d9', rough: 0.3, metal: 0.2, tileU: 6, tileV: 6, isDetail: true },
  trimGold: { col: 3, row: 1, solid: '#f5ad0b', emissive: '#d98f00', rough: 0.32, metal: 0.25, tileU: 6, tileV: 6, isDetail: true },
  trimMagenta: { col: 4, row: 1, solid: '#ec2b8a', emissive: '#c81c70', rough: 0.3, metal: 0.2, tileU: 6, tileV: 6, isDetail: true },
  parkGrass: { col: 5, row: 1, texKey: 'parkGrass', tint: '#ebf5ec', rough: 0.88, metal: 0.02, tileU: 10, tileV: 10 },
  treeBark: { col: 6, row: 1, solid: '#78350f', rough: 0.9, metal: 0.02, tileU: 4, tileV: 4, isDetail: true },
  treeLeaves: { col: 7, row: 1, texKey: 'treeLeaves', tint: '#edf7ee', rough: 0.78, metal: 0.02, tileU: 5, tileV: 5, isDetail: true },

  waterBlue: { col: 0, row: 2, solid: '#0ea5e9', emissive: '#034b72', rough: 0.16, metal: 0.52, tileU: 8, tileV: 8 },
  industrialOrange: { col: 1, row: 2, texKey: 'industrialOrange', tint: '#f5f5f5', rough: 0.56, metal: 0.26, tileU: 8, tileV: 8 },
  ramp: { col: 2, row: 2, texKey: 'ramp', tint: '#f1f5f9', rough: 0.4, metal: 0.32, tileU: 7, tileV: 9 },
  bridgeSteel: { col: 3, row: 2, texKey: 'bridgeSteel', tint: '#f5f5f5', rough: 0.42, metal: 0.42, tileU: 8, tileV: 8 },
  bridgeDeck: { col: 4, row: 2, texKey: 'bridgeDeck', tint: '#f1f5f9', rough: 0.76, metal: 0.1, tileU: 14, tileV: 14 },
  cableSteel: { col: 5, row: 2, solid: '#cbd5e1', rough: 0.32, metal: 0.72, tileU: 6, tileV: 6, isDetail: true },
  tokyoSign: { col: 6, row: 2, texKey: 'tokyoSign', tint: '#ffffff', emissiveTint: '#d8e8ff', rough: 0.26, metal: 0.12, tileU: 3.5, tileV: 9, isDetail: true },
};

let _cachedTrimSheet = null;

export function getCityTrimSheet() {
  if (_cachedTrimSheet) return _cachedTrimSheet;
  const W = TRIM_SHEET_COLS * TRIM_TILE_PX;
  const H = TRIM_SHEET_ROWS * TRIM_TILE_PX;
  const albedoC = makeCanvas(W, H);
  const bumpC = makeCanvas(W, H);
  const rmC = makeCanvas(W, H);
  const emissiveC = makeCanvas(W, H);

  if (!albedoC || !bumpC || !rmC || !emissiveC) {
    _cachedTrimSheet = { albedo: null, bump: null, roughMetal: null, emissive: null, specs: TRIM_TILE_SPECS };
    return _cachedTrimSheet;
  }

  const lib = getProceduralTextures();
  const aCtx = albedoC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rmCtx = rmC.getContext('2d');
  const eCtx = emissiveC.getContext('2d');

  // Neutral defaults across entire atlas
  aCtx.fillStyle = '#e2e8f0';
  aCtx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, W, H);
  rmCtx.fillStyle = 'rgb(255, 180, 20)';
  rmCtx.fillRect(0, 0, W, H);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, W, H);

  // Scratch canvas for clean tint multiplication per tile
  const tmpC = makeCanvas(TRIM_TILE_PX, TRIM_TILE_PX);
  const tmpCtx = tmpC.getContext('2d');

  for (const spec of Object.values(TRIM_TILE_SPECS)) {
    const dx = spec.col * TRIM_TILE_PX;
    // Account for Three.js CanvasTexture flipY = true so spec.row matches UV v-row 0..3!
    const dy = (TRIM_SHEET_ROWS - 1 - spec.row) * TRIM_TILE_PX;
    const set = spec.texKey ? lib[spec.texKey] : null;

    // 1. Albedo tile (with optional color multiply tint)
    if (set?.map?.image) {
      tmpCtx.globalCompositeOperation = 'source-over';
      tmpCtx.clearRect(0, 0, TRIM_TILE_PX, TRIM_TILE_PX);
      tmpCtx.drawImage(set.map.image, 0, 0, TRIM_TILE_PX, TRIM_TILE_PX);
      if (spec.tint && spec.tint !== '#ffffff') {
        tmpCtx.globalCompositeOperation = 'multiply';
        tmpCtx.fillStyle = spec.tint;
        tmpCtx.fillRect(0, 0, TRIM_TILE_PX, TRIM_TILE_PX);
      }
      tmpCtx.globalCompositeOperation = 'source-over';
      aCtx.drawImage(tmpC, dx, dy);
    } else {
      aCtx.fillStyle = spec.solid || '#cbd5e1';
      aCtx.fillRect(dx, dy, TRIM_TILE_PX, TRIM_TILE_PX);
    }

    // 2. Bump tile
    if (set?.bumpMap?.image) {
      bCtx.drawImage(set.bumpMap.image, dx, dy, TRIM_TILE_PX, TRIM_TILE_PX);
    } else {
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(dx, dy, TRIM_TILE_PX, TRIM_TILE_PX);
    }

    // 3. Roughness (G) & Metalness (B) tile
    const rByte = Math.round(Math.max(0.05, Math.min(1, spec.rough ?? 0.65)) * 255);
    const mByte = Math.round(Math.max(0, Math.min(1, spec.metal ?? 0.08)) * 255);
    rmCtx.fillStyle = `rgb(255, ${rByte}, ${mByte})`;
    rmCtx.fillRect(dx, dy, TRIM_TILE_PX, TRIM_TILE_PX);

    // 4. Emissive tile
    if (set?.emissiveMap?.image) {
      tmpCtx.globalCompositeOperation = 'source-over';
      tmpCtx.clearRect(0, 0, TRIM_TILE_PX, TRIM_TILE_PX);
      tmpCtx.drawImage(set.emissiveMap.image, 0, 0, TRIM_TILE_PX, TRIM_TILE_PX);
      if (spec.emissiveTint && spec.emissiveTint !== '#ffffff') {
        tmpCtx.globalCompositeOperation = 'multiply';
        tmpCtx.fillStyle = spec.emissiveTint;
        tmpCtx.fillRect(0, 0, TRIM_TILE_PX, TRIM_TILE_PX);
      }
      tmpCtx.globalCompositeOperation = 'source-over';
      eCtx.drawImage(tmpC, dx, dy);
    } else if (spec.emissive) {
      eCtx.fillStyle = spec.emissive;
      eCtx.fillRect(dx, dy, TRIM_TILE_PX, TRIM_TILE_PX);
    } else {
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(dx, dy, TRIM_TILE_PX, TRIM_TILE_PX);
    }
  }

  const makeAtlasTex = (canvas, { srgb = false, aniso = 1, mipmaps = true } = {}) => {
    const t = new CanvasTexture(canvas);
    t.wrapS = ClampToEdgeWrapping;
    t.wrapT = ClampToEdgeWrapping;
    t.generateMipmaps = mipmaps;
    if (!mipmaps) {
      t.minFilter = LinearFilter;
    }
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };

  _cachedTrimSheet = {
    albedo: makeAtlasTex(albedoC, { srgb: true, aniso: 2, mipmaps: false }),
    bump: makeAtlasTex(bumpC, { srgb: false, aniso: 1, mipmaps: false }),
    roughMetal: makeAtlasTex(rmC, { srgb: false, aniso: 1, mipmaps: false }),
    emissive: makeAtlasTex(emissiveC, { srgb: true, aniso: 1, mipmaps: false }),
    specs: TRIM_TILE_SPECS,
  };
  return _cachedTrimSheet;
}

