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
  waterNormals: THREE.DataTexture;
  metalSteel: THREE.CanvasTexture;
  metalNormal: THREE.DataTexture;
  woodPlank: THREE.CanvasTexture;
  woodNormal: THREE.DataTexture;
  envMap: THREE.Texture | null;
}

export function createProceduralTextures(): ProceduralTexturePack {
  const { steelAlbedo, steelNormal } = buildRivetedMetalMaps();
  const { woodAlbedo, woodNormal } = buildWoodPlankMaps();
  return {
    waterNormals: buildPeriodicWaterNormalMap(),
    metalSteel: steelAlbedo,
    metalNormal: steelNormal,
    woodPlank: woodAlbedo,
    woodNormal: woodNormal,
    envMap: null,
  };
}

/**
 * Generates a tileable multi-octave periodic wave normal map for Three.js planar-mirror Water.
 * Uses integer spatial harmonics so it tiles 100% seamlessly with zero visible seams!
 */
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

/** Riveted locomotive boiler steel albedo + true raised-rivet tangent-space normal map */
function buildRivetedMetalMaps(): { steelAlbedo: THREE.CanvasTexture; steelNormal: THREE.DataTexture } {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(4014);

  ctx.fillStyle = '#eceef2';
  ctx.fillRect(0, 0, size, size);

  // Subtle brushed patina & coal-soot weathering streaks
  for (let i = 0; i < 280; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 14 + rand() * 48;
    const v = 200 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgba(${v},${v},${v},0.18)`;
    ctx.fillRect(x, y, w, 2);
  }

  // Heightfield for real riveted boiler normal map!
  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = 0.5 + (rand() - 0.5) * 0.03;
  }

  // Recessed iron plate seams
  ctx.strokeStyle = 'rgba(42,46,54,0.38)';
  ctx.lineWidth = 2;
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
        heights[s * size + k] = 0.2;
        heights[k * size + s] = 0.2;
      }
    }
  }

  // Raised dome rivets along plate seams
  ctx.fillStyle = 'rgba(255,255,255,0.44)';
  for (let i = 8; i < size; i += 16) {
    for (const seam of [7, 121, 135, 249]) {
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

  const steelAlbedo = new THREE.CanvasTexture(canvas);
  steelAlbedo.colorSpace = THREE.SRGBColorSpace;
  steelAlbedo.wrapS = THREE.RepeatWrapping;
  steelAlbedo.wrapT = THREE.RepeatWrapping;
  steelAlbedo.repeat.set(2, 2);

  const steelNormal = heightfieldToNormalTexture(heights, size, 1.8, 2, 2);
  return { steelAlbedo, steelNormal };
}

function buildWoodPlankMaps(): { woodAlbedo: THREE.CanvasTexture; woodNormal: THREE.DataTexture } {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(7721);

  ctx.fillStyle = '#d9c8ae';
  ctx.fillRect(0, 0, size, size);

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const plankGap = y % 32 === 0 || y % 32 === 1;
    const fiber = (rand() - 0.5) * 0.14;
    const shade = 192 + Math.floor((rand() - 0.5) * 46);
    ctx.fillStyle = plankGap
      ? 'rgba(38, 24, 14, 0.65)'
      : `rgba(${shade}, ${shade - 12}, ${shade - 26}, 0.36)`;
    ctx.fillRect(0, y, size, 1);

    for (let x = 0; x < size; x++) {
      heights[y * size + x] = plankGap ? 0.08 : 0.5 + fiber + Math.sin(x * 0.18 + y * 0.05) * 0.05;
    }
  }

  const woodAlbedo = new THREE.CanvasTexture(canvas);
  woodAlbedo.colorSpace = THREE.SRGBColorSpace;
  woodAlbedo.wrapS = THREE.RepeatWrapping;
  woodAlbedo.wrapT = THREE.RepeatWrapping;

  const woodNormal = heightfieldToNormalTexture(heights, size, 1.4, 1, 1);
  return { woodAlbedo, woodNormal };
}
