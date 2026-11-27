import * as THREE from 'three';

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export interface ProceduralTexturePack {
  terrainDetail: THREE.CanvasTexture;
  metalSteel: THREE.CanvasTexture;
  woodPlank: THREE.CanvasTexture;
  grassTuftAlpha: THREE.CanvasTexture;
  envMap: THREE.Texture | null;
}

export function createProceduralTextures(): ProceduralTexturePack {
  return {
    terrainDetail: buildTerrainDetailTexture(),
    metalSteel: buildRivetedMetalTexture(),
    woodPlank: buildWoodPlankTexture(),
    grassTuftAlpha: buildGrassTuftTexture(),
    envMap: null,
  };
}

function buildTerrainDetailTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(1885);

  ctx.fillStyle = '#eae8e0';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 220; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 24;
    const b = 212 + Math.floor((rand() - 0.5) * 44);
    const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
    grad.addColorStop(0, `rgba(${b}, ${b - 2}, ${b - 10}, 0.24)`);
    grad.addColorStop(1, 'rgba(225, 222, 210, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 2 + rand() * 5;
    const ang = (rand() - 0.5) * 0.9;
    const v = 185 + Math.floor(rand() * 68);
    ctx.strokeStyle = `rgba(${v}, ${v + 4}, ${v - 14}, 0.25)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(ang) * len, y - Math.cos(ang) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(120, 120);
  tex.anisotropy = 4;
  return tex;
}

function buildRivetedMetalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(4014);

  ctx.fillStyle = '#eceef0';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 12 + rand() * 44;
    const v = 208 + Math.floor(rand() * 40);
    ctx.fillStyle = `rgba(${v},${v},${v},0.18)`;
    ctx.fillRect(x, y, w, 2);
  }

  ctx.strokeStyle = 'rgba(55,60,68,0.32)';
  ctx.lineWidth = 2;
  for (const pos of [0, 128]) {
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  for (let i = 8; i < size; i += 16) {
    for (const seam of [6, 122, 134, 250]) {
      ctx.beginPath();
      ctx.arc(i, seam, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function buildWoodPlankTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(7721);

  ctx.fillStyle = '#d8c8b0';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const shade = 195 + Math.floor((rand() - 0.5) * 44);
    ctx.fillStyle = `rgba(${shade}, ${shade - 12}, ${shade - 26}, 0.35)`;
    ctx.fillRect(0, y, size, 2);
  }

  ctx.fillStyle = 'rgba(42, 28, 16, 0.55)';
  for (let y = 0; y < size; y += 32) {
    ctx.fillRect(0, y, size, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function buildGrassTuftTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(3119);

  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 22; i++) {
    const bx = 26 + rand() * 76;
    const h = 44 + rand() * 68;
    const lean = (bx - 64) * 0.55 + (rand() - 0.5) * 28;
    const grad = ctx.createLinearGradient(bx, size, bx + lean, size - h);
    grad.addColorStop(0, '#5a6332');
    grad.addColorStop(0.55, '#92964e');
    grad.addColorStop(1, '#cfc074');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3 + rand() * 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, size);
    ctx.quadraticCurveTo(bx + lean * 0.4, size - h * 0.55, bx + lean, size - h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
