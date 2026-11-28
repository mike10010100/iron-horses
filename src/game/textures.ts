import * as THREE from 'three';

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/** Converts a periodic 2D scalar heightfield into a crisp Sobel tangent-space RGB Normal Map */
function heightfieldToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX = 1,
  repeatY = 1,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx]!;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTexturePack {
  toonGradient: THREE.DataTexture;
  waterNormals: THREE.DataTexture;
  metalSteel: THREE.CanvasTexture;
  metalNormal: THREE.DataTexture;
  woodPlank: THREE.CanvasTexture;
  woodNormal: THREE.DataTexture;
  barnPlanks: THREE.CanvasTexture;
  cedarShingles: THREE.CanvasTexture;
  stoneMasonry: THREE.CanvasTexture;
  terrainDirt: THREE.CanvasTexture;
  terrainMeadow: THREE.CanvasTexture;
  terrainRock: THREE.CanvasTexture;
  grassTuftAlpha: THREE.CanvasTexture;
  serapePoncho: THREE.CanvasTexture;
  tooledLeather: THREE.CanvasTexture;
  envMap: THREE.Texture | null;
}

/** Crisp 4-band NearestFilter cel-shading ramp for Sable / BotW / Moebius stylized lighting */
function buildToonGradientMap(): THREE.DataTexture {
  const bands = [96, 152, 214, 255];
  const data = new Uint8Array(bands.length * 4);
  for (let i = 0; i < bands.length; i++) {
    const v = bands[i]!;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, bands.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(): ProceduralTexturePack {
  const { steelAlbedo, steelNormal } = buildRivetedMetalMaps();
  const { woodAlbedo, woodNormal } = buildWoodPlankMaps();
  return {
    toonGradient: buildToonGradientMap(),
    waterNormals: buildPeriodicWaterNormalMap(),
    metalSteel: steelAlbedo,
    metalNormal: steelNormal,
    woodPlank: woodAlbedo,
    woodNormal: woodNormal,
    barnPlanks: buildIllustratedBarnPlanks(),
    cedarShingles: buildIllustratedCedarShingles(),
    stoneMasonry: buildIllustratedStoneMasonry(),
    terrainDirt: buildIllustratedDirtTexture(),
    terrainMeadow: buildIllustratedMeadowTexture(),
    terrainRock: buildIllustratedSandstoneTexture(),
    grassTuftAlpha: buildPaintedGrassTuftTexture(),
    serapePoncho: buildNavajoSerapeTexture(),
    tooledLeather: buildTooledLeatherTexture(),
    envMap: null,
  };
}

function finalizeTiledTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/** Tileable multi-octave periodic wave normal map for reflective oasis river */
function buildPeriodicWaterNormalMap(): THREE.DataTexture {
  const size = 256;
  const heights = new Float32Array(size * size);
  const rand = makeSeededRand(1869);

  const waves: { fx: number; fy: number; amp: number; phase: number }[] = [];
  for (let i = 0; i < 24; i++) {
    const tier = i < 8 ? 1 : i < 16 ? 2 : 4;
    const fx = Math.round((rand() * 2 - 1) * 4 * tier) || tier;
    const fy = Math.round((rand() * 2 - 1) * 4 * tier) || -tier;
    waves.push({
      fx,
      fy,
      amp: 0.32 / tier ** 1.15,
      phase: rand() * Math.PI * 2,
    });
  }

  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      let h = 0;
      for (const w of waves) {
        h += Math.sin(twoPi * (nx * w.fx + ny * w.fy) + w.phase) * w.amp;
      }
      heights[y * size + x] = h;
    }
  }

  return heightfieldToNormalTexture(heights, size, 1.35, 1, 1);
}

/** Hand-inked riveted locomotive steel plate texture + raised-rivet normal map */
function buildRivetedMetalMaps(): { steelAlbedo: THREE.CanvasTexture; steelNormal: THREE.DataTexture } {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(4014);

  ctx.fillStyle = '#efeae1';
  ctx.fillRect(0, 0, size, size);

  // Hand-drawn subtle painterly metal grain & edge wear strokes
  for (let i = 0; i < 220; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 54;
    const v = 205 + Math.floor(rand() * 44);
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.22)`;
    ctx.fillRect(x, y, w, 2);
  }

  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = 0.5 + (rand() - 0.5) * 0.03;
  }

  // Crisp graphic-novel ink plate panel seams
  ctx.strokeStyle = 'rgba(36,24,18,0.62)';
  ctx.lineWidth = 2.5;
  for (const seam of [0, 128]) {
    ctx.beginPath();
    ctx.moveTo(0, seam);
    ctx.lineTo(size, seam);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(seam, 0);
    ctx.lineTo(seam, size);
    ctx.stroke();

    for (let k = 0; k < size; k++) {
      for (let d = -1; d <= 1; d++) {
        const s = (seam + d + size) % size;
        heights[s * size + k] = 0.18;
        heights[k * size + s] = 0.18;
      }
    }
  }

  // Bold inked rivets along plate seams
  for (let i = 10; i < size; i += 20) {
    for (const seam of [9, 119, 137, 247]) {
      ctx.fillStyle = 'rgba(38,26,18,0.45)';
      ctx.beginPath();
      ctx.arc(i + 1, seam + 1, 2.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,250,240,0.68)';
      ctx.beginPath();
      ctx.arc(i, seam, 2.2, 0, Math.PI * 2);
      ctx.fill();

      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const dist = Math.hypot(dx, dy);
          if (dist <= 3) {
            const rx = (i + dx + size) % size;
            const ry = (seam + dy + size) % size;
            heights[ry * size + rx] = 0.5 + (1 - dist / 3) * 0.48;
          }
        }
      }
    }
  }

  const steelAlbedo = finalizeTiledTexture(canvas, 2, 2);
  const steelNormal = heightfieldToNormalTexture(heights, size, 1.8, 2, 2);
  return { steelAlbedo, steelNormal };
}

/** Illustrated weathered frontier wood plank texture with crisp sepia ink grain & board joints */
function buildWoodPlankMaps(): { woodAlbedo: THREE.CanvasTexture; woodNormal: THREE.DataTexture } {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(7721);

  ctx.fillStyle = '#dcc5a2';
  ctx.fillRect(0, 0, size, size);

  const heights = new Float32Array(size * size);
  const planks = 6;
  const plankH = size / planks;

  for (let p = 0; p < planks; p++) {
    const y0 = Math.floor(p * plankH);
    const y1 = Math.floor((p + 1) * plankH);
    const tone = 195 + Math.floor((rand() - 0.5) * 42);
    ctx.fillStyle = `rgb(${tone}, ${tone - 18}, ${tone - 42})`;
    ctx.fillRect(0, y0, size, y1 - y0);

    // Painterly wood grain ink lines
    for (let s = 0; s < 14; s++) {
      const gy = y0 + 4 + rand() * (plankH - 8);
      ctx.strokeStyle = rand() > 0.35 ? 'rgba(62, 38, 22, 0.28)' : 'rgba(255, 240, 210, 0.26)';
      ctx.lineWidth = 1 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      const wave = (rand() - 0.5) * 5;
      ctx.bezierCurveTo(size * 0.33, gy + wave, size * 0.66, gy - wave, size, gy);
      ctx.stroke();
    }

    // Crisp sepia ink plank seam + highlight bevel
    ctx.fillStyle = 'rgba(42, 24, 14, 0.78)';
    ctx.fillRect(0, y0, size, 2.5);
    ctx.fillStyle = 'rgba(255, 242, 215, 0.32)';
    ctx.fillRect(0, y0 + 2.5, size, 1.5);
  }

  for (let y = 0; y < size; y++) {
    const gap = y % Math.floor(plankH) <= 2;
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = gap ? 0.08 : 0.52 + Math.sin(x * 0.09 + y * 0.14) * 0.07;
    }
  }

  return {
    woodAlbedo: finalizeTiledTexture(canvas, 1, 1),
    woodNormal: heightfieldToNormalTexture(heights, size, 1.5, 1, 1),
  };
}

/** Hand-illustrated vertical Western red barn board-and-batten siding (for ranch_barn.glb) */
function buildIllustratedBarnPlanks(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(9104);

  const boards = 12;
  const bw = size / boards;
  for (let b = 0; b < boards; b++) {
    const x0 = b * bw;
    const shift = Math.floor((rand() - 0.5) * 28);
    ctx.fillStyle = `rgb(${182 + shift}, ${64 + Math.floor(shift * 0.5)}, ${46 + Math.floor(shift * 0.4)})`;
    ctx.fillRect(x0, 0, bw + 1, size);

    // Subtle weathered dry-brush vertical strokes
    for (let s = 0; s < 16; s++) {
      const sx = x0 + 3 + rand() * (bw - 6);
      ctx.strokeStyle = rand() > 0.45 ? 'rgba(68, 22, 16, 0.24)' : 'rgba(242, 178, 134, 0.20)';
      ctx.lineWidth = 1.4 + rand() * 1.8;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx + (rand() - 0.5) * 4, size);
      ctx.stroke();
    }

    // Crisp sepia ink board divider + subtle sunlit rim edge
    ctx.fillStyle = 'rgba(42, 18, 14, 0.80)';
    ctx.fillRect(x0, 0, 3, size);
    ctx.fillStyle = 'rgba(255, 206, 168, 0.22)';
    ctx.fillRect(x0 + 3, 0, 2, size);
  }

  // Horizontal nail rows & weathered knots
  for (let row = 64; row < size; row += 128) {
    for (let b = 0; b < boards; b++) {
      const cx = b * bw + bw * 0.5;
      ctx.fillStyle = 'rgba(38, 20, 14, 0.65)';
      ctx.beginPath();
      ctx.arc(cx - 8, row, 2.2, 0, Math.PI * 2);
      ctx.arc(cx + 8, row, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finalizeTiledTexture(canvas, 1, 1);
}

/** Hand-illustrated overlapping weathered Western cedar roof shingles with sepia ink outlines */
function buildIllustratedCedarShingles(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(3318);

  ctx.fillStyle = '#5a4334';
  ctx.fillRect(0, 0, size, size);

  const rows = 10;
  const rowH = size / rows;
  const cols = 8;
  const colW = size / cols;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x0 = c * colW + offset;
      const v = Math.floor((rand() - 0.5) * 34);
      ctx.fillStyle = `rgb(${102 + v}, ${77 + Math.floor(v * 0.8)}, ${61 + Math.floor(v * 0.65)})`;
      ctx.fillRect(x0 + 1, y0 + 1, colW - 2, rowH - 2);

      // Sunlit top bevel + subtle vertical grain strokes
      ctx.fillStyle = 'rgba(230, 198, 162, 0.16)';
      ctx.fillRect(x0 + 2, y0 + 2, colW - 4, 5);
      for (let g = 0; g < 3; g++) {
        ctx.strokeStyle = 'rgba(42, 26, 18, 0.25)';
        ctx.lineWidth = 1.2;
        const gx = x0 + 8 + rand() * (colW - 16);
        ctx.beginPath();
        ctx.moveTo(gx, y0 + 3);
        ctx.lineTo(gx, y0 + rowH - 3);
        ctx.stroke();
      }

      // Bold ink shingle seam & bottom shadow lip
      ctx.strokeStyle = 'rgba(34, 21, 15, 0.82)';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(x0, y0, colW, rowH);
    }
    ctx.fillStyle = 'rgba(30, 18, 12, 0.42)';
    ctx.fillRect(0, y0 + rowH - 6, size, 6);
  }

  return finalizeTiledTexture(canvas, 1, 1);
}

/** Hand-illustrated Frontier cobblestone foundation masonry */
function buildIllustratedStoneMasonry(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(5192);

  ctx.fillStyle = '#4a3d33';
  ctx.fillRect(0, 0, size, size);

  const rows = 5;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -(r % 2) * 24;
    while (x < size) {
      const w = 40 + Math.floor(rand() * 34);
      const tone = Math.floor((rand() - 0.5) * 38);
      ctx.fillStyle = `rgb(${152 + tone}, ${134 + Math.floor(tone * 0.85)}, ${112 + Math.floor(tone * 0.7)})`;
      ctx.beginPath();
      ctx.roundRect(x + 3, r * rowH + 3, w - 6, rowH - 6, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(40, 26, 18, 0.78)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // Subtle top stone highlight
      ctx.fillStyle = 'rgba(255, 240, 216, 0.22)';
      ctx.fillRect(x + 8, r * rowH + 6, w - 16, 4);
      x += w;
    }
  }
  return finalizeTiledTexture(canvas, 1, 1);
}

/** Illustrated world-space packed Frontier dirt texture (pebbles, wagon ruts, dust cracks, straw wisps!) */
function buildIllustratedDirtTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(1885);

  ctx.fillStyle = '#d4cbbd';
  ctx.fillRect(0, 0, size, size);

  // Broad painterly washes so ground is NEVER flat plastic!
  for (let i = 0; i < 160; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 24 + rand() * 58;
    const ry = 14 + rand() * 34;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(182, 148, 114, 0.22)' : 'rgba(246, 232, 206, 0.24)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Moebius-style dry earth fracture lines & tiny wheel/hoof scuffs
  for (let i = 0; i < 85; i++) {
    let x = rand() * size;
    let y = rand() * size;
    ctx.strokeStyle = 'rgba(72, 44, 26, 0.30)';
    ctx.lineWidth = 1.2 + rand() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let seg = 0; seg < 3; seg++) {
      x += (rand() - 0.5) * 34;
      y += (rand() - 0.5) * 34;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Scattered hand-drawn pebbles & sunlit gravel flecks
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.4 + rand() * 3.8;
    ctx.fillStyle = rand() > 0.4 ? 'rgba(92, 58, 36, 0.42)' : 'rgba(255, 244, 222, 0.52)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.72, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tiny straw wisps & dry prairie stalks pressed into dirt
  for (let i = 0; i < 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const ang = rand() * Math.PI;
    const len = 7 + rand() * 12;
    ctx.strokeStyle = 'rgba(235, 206, 134, 0.45)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  return finalizeTiledTexture(canvas, 1, 1);
}

/** Illustrated sweeping BotW / Sable painterly grass-stroke ground texture */
function buildIllustratedMeadowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(2049);

  ctx.fillStyle = '#ddd7c5';
  ctx.fillRect(0, 0, size, size);

  // Soft gouache directional meadow blotches
  for (let i = 0; i < 180; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 48;
    ctx.fillStyle = rand() > 0.48 ? 'rgba(196, 186, 138, 0.24)' : 'rgba(250, 242, 212, 0.24)';
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.4, r * 0.7, 0.35 + (rand() - 0.5) * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sweeping hand-painted grass tuft strokes & ink pen hatching
  for (let i = 0; i < 520; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 10 + rand() * 16;
    const ang = -1.25 + (rand() - 0.5) * 0.65;
    ctx.strokeStyle =
      rand() > 0.45
        ? 'rgba(112, 96, 52, 0.32)'
        : rand() > 0.15
          ? 'rgba(255, 244, 198, 0.38)'
          : 'rgba(165, 118, 66, 0.34)';
    ctx.lineWidth = 1.6 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(ang) * len * 0.5 + 3,
      y + Math.sin(ang) * len * 0.5,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len,
    );
    ctx.stroke();
  }

  return finalizeTiledTexture(canvas, 1, 1);
}

/** Illustrated Moebius Utah sandstone rock strata texture with crisp horizontal bedding ink lines */
function buildIllustratedSandstoneTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(8842);

  ctx.fillStyle = '#ddd0c4';
  ctx.fillRect(0, 0, size, size);

  // Horizontal sedimentary washes
  let y = 0;
  while (y < size) {
    const bandH = 14 + rand() * 34;
    const lum = 186 + Math.floor((rand() - 0.5) * 54);
    ctx.fillStyle = `rgb(${lum}, ${lum - 14}, ${lum - 24})`;
    ctx.fillRect(0, y, size, bandH + 1);
    // Crisp Moebius ink bedding line
    ctx.strokeStyle = 'rgba(64, 28, 22, 0.48)';
    ctx.lineWidth = 1.4 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 32; x <= size; x += 32) {
      ctx.lineTo(x, y + (rand() - 0.5) * 4);
    }
    ctx.stroke();
    y += bandH;
  }

  // Vertical fracture cracks & subtle hatching
  for (let i = 0; i < 65; i++) {
    let x = rand() * size;
    let cy = rand() * size;
    ctx.strokeStyle = 'rgba(58, 26, 20, 0.36)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, cy);
    for (let k = 0; k < 4; k++) {
      x += (rand() - 0.5) * 10;
      cy += 12 + rand() * 18;
      ctx.lineTo(x, cy);
    }
    ctx.stroke();
  }

  return finalizeTiledTexture(canvas, 1, 1);
}

/** Hand-painted 7-blade curving Western prairie grass tuft alpha-cutout card (soft sunlit BotW sweeps — no muddy dark ink bristles!) */
function buildPaintedGrassTuftTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const blades: { bx: number; tipX: number; tipY: number; w: number; shade: string }[] = [
    { bx: 54, tipX: 18, tipY: 72, w: 26, shade: '#dfd7ba' },
    { bx: 82, tipX: 50, tipY: 32, w: 28, shade: '#ede6cb' },
    { bx: 112, tipX: 98, tipY: 16, w: 30, shade: '#f7f1d8' },
    { bx: 134, tipX: 150, tipY: 20, w: 29, shade: '#f2ebd1' },
    { bx: 160, tipX: 194, tipY: 38, w: 27, shade: '#e8e0c2' },
    { bx: 188, tipX: 230, tipY: 74, w: 25, shade: '#d9d1b2' },
    { bx: 124, tipX: 118, tipY: 50, w: 32, shade: '#e5ddc0' },
  ];

  for (const b of blades) {
    const midX = (b.bx + b.tipX) * 0.5 + (b.tipX - b.bx) * 0.14;
    const midY = (size + b.tipY) * 0.52;

    // Warm painterly sunlit blade body (soft ochre shadow root -> bright honey tip — zero dark muddy mipmap noise!)
    const grad = ctx.createLinearGradient(0, size, 0, b.tipY);
    grad.addColorStop(0, '#a89f82');
    grad.addColorStop(0.5, b.shade);
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(b.bx - b.w * 0.5, size);
    ctx.quadraticCurveTo(midX - b.w * 0.28, midY, b.tipX, b.tipY);
    ctx.quadraticCurveTo(midX + b.w * 0.28, midY, b.bx + b.w * 0.5, size);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Hand-woven Southwestern Navajo Serape Textile for the Cowboy's Poncho & Locomotive Saddle Blanket! */
function buildNavajoSerapeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(1876);

  // Warm cream-ochre wool base
  ctx.fillStyle = '#e5cf9e';
  ctx.fillRect(0, 0, size, size);

  // Iconic Southwestern horizontal woven stripes (terracotta, indigo, turquoise, burnt gold!)
  const bands: [number, number, string][] = [
    [0, 22, '#b83c28'],
    [22, 8, '#261a14'],
    [30, 14, '#2b8a99'],
    [44, 6, '#f2e4c4'],
    [50, 28, '#d48d36'],
    [78, 12, '#243a59'],
    [90, 24, '#e5cf9e'],
    [114, 16, '#b83c28'],
    [130, 8, '#261a14'],
    [138, 22, '#2b8a99'],
    [160, 10, '#f2e4c4'],
    [170, 26, '#c75a2c'],
    [196, 10, '#243a59'],
    [206, 22, '#e5cf9e'],
    [228, 18, '#b83c28'],
    [246, 10, '#261a14'],
  ];
  for (const [y, h, color] of bands) {
    ctx.fillStyle = color;
    ctx.fillRect(0, y, size, h);
  }

  // Hand-drawn geometric Navajo diamond-and-chevron motifs along main bands
  const drawDiamonds = (cy: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#261812';
    ctx.lineWidth = 2;
    for (let x = 0; x <= size; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, cy - 10);
      ctx.lineTo(x + 12, cy);
      ctx.lineTo(x, cy + 10);
      ctx.lineTo(x - 12, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  };
  drawDiamonds(64, '#f2e4c4');
  drawDiamonds(149, '#f2cf78');
  drawDiamonds(217, '#2b8a99');

  // Subtle woven wool thread cross-texture
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,248,230,0.16)' : 'rgba(42,24,14,0.18)';
    ctx.fillRect(x, y, 8 + rand() * 14, 1.5);
  }

  return finalizeTiledTexture(canvas, 1, 1);
}

/** Stamped & Stitched Frontier Saddle Leather Texture (for Western Saddle, Chaps, Vest & Stetson!) */
function buildTooledLeatherTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(6624);

  ctx.fillStyle = '#c89e72';
  ctx.fillRect(0, 0, size, size);

  // Subtle worn leather crease washes
  for (let i = 0; i < 180; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(72, 38, 18, 0.16)' : 'rgba(255, 232, 198, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x, y, 10 + rand() * 26, 6 + rand() * 16, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hand-tooled Western diamond leather embossing & cream stitch lines
  ctx.strokeStyle = 'rgba(54, 28, 14, 0.34)';
  ctx.lineWidth = 1.6;
  for (let y = 16; y < size; y += 32) {
    for (let x = 16; x < size; x += 32) {
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = 'rgba(246, 224, 178, 0.55)';
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, size - 16, size - 16);
  ctx.setLineDash([]);

  return finalizeTiledTexture(canvas, 1, 1);
}
