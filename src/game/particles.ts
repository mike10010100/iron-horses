import * as THREE from 'three';

type ParticleKind = 'steam' | 'splash' | 'dust' | 'heart' | 'spark' | 'surge';

interface SolidParticle {
  active: boolean;
  kind: 'splash' | 'heart' | 'spark';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  color: THREE.Color;
}

interface PuffParticle {
  active: boolean;
  kind: 'steam' | 'dust' | 'surge';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  startSize: number;
  endSize: number;
  baseR: number;
  baseG: number;
  baseB: number;
}

const MAX_SOLID = 420;
const MAX_PUFFS = 750;

function createSoftCloudTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Layered off-center radial gradients for organic billowing steam cloud puffs!
  const puffs: [number, number, number, number][] = [
    [64, 64, 56, 0.85],
    [48, 56, 36, 0.55],
    [80, 58, 34, 0.5],
    [62, 76, 38, 0.45],
  ];
  for (const [cx, cy, r, a] of puffs) {
    const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${a})`);
    grad.addColorStop(0.55, `rgba(246, 248, 252, ${a * 0.58})`);
    grad.addColorStop(1, 'rgba(246, 248, 252, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Hybrid particle system:
 * 1. Soft painterly billboard cloud sprites for billowing steam plumes, surge smoke, and track dust.
 * 2. Crisp 3D instanced droplets/sparks/hearts for river splashes, cog-climbing sparks, and breeding!
 */
export class ParticleSystem {
  private solidMesh: THREE.InstancedMesh;
  private solids: SolidParticle[] = [];
  private solidCursor = 0;

  private puffPoints: THREE.Points;
  private puffGeo: THREE.BufferGeometry;
  private puffPositions: Float32Array;
  private puffColors: Float32Array;
  private puffSizes: Float32Array;
  private puffAlphas: Float32Array;
  private puffs: PuffParticle[] = [];
  private puffCursor = 0;

  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // 1. Crisp 3D droplets/sparks/hearts
    const geo = new THREE.IcosahedronGeometry(0.45, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.4,
      metalness: 0.1,
      transparent: true,
      opacity: 0.9,
    });
    this.solidMesh = new THREE.InstancedMesh(geo, mat, MAX_SOLID);
    this.solidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.solidMesh.frustumCulled = false;

    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < MAX_SOLID; i++) {
      this.solids.push({
        active: false,
        kind: 'splash',
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1,
        startScale: 0.2,
        endScale: 1,
        color: white.clone(),
      });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.solidMesh.setMatrixAt(i, this.dummy.matrix);
      this.solidMesh.setColorAt(i, white);
    }
    this.solidMesh.instanceMatrix.needsUpdate = true;
    if (this.solidMesh.instanceColor) this.solidMesh.instanceColor.needsUpdate = true;
    scene.add(this.solidMesh);

    // 2. Soft volumetric painted cloud sprites (custom per-particle size & alpha shader!)
    this.puffPositions = new Float32Array(MAX_PUFFS * 3);
    this.puffColors = new Float32Array(MAX_PUFFS * 3);
    this.puffSizes = new Float32Array(MAX_PUFFS);
    this.puffAlphas = new Float32Array(MAX_PUFFS);

    for (let i = 0; i < MAX_PUFFS; i++) {
      this.puffPositions[i * 3 + 1] = -999;
      this.puffColors[i * 3] = 1;
      this.puffColors[i * 3 + 1] = 1;
      this.puffColors[i * 3 + 2] = 1;
      this.puffSizes[i] = 0;
      this.puffAlphas[i] = 0;
      this.puffs.push({
        active: false,
        kind: 'steam',
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1,
        startSize: 2,
        endSize: 6,
        baseR: 1,
        baseG: 1,
        baseB: 1,
      });
    }

    this.puffGeo = new THREE.BufferGeometry();
    this.puffGeo.setAttribute('position', new THREE.BufferAttribute(this.puffPositions, 3));
    this.puffGeo.setAttribute('aColor', new THREE.BufferAttribute(this.puffColors, 3));
    this.puffGeo.setAttribute('aSize', new THREE.BufferAttribute(this.puffSizes, 1));
    this.puffGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.puffAlphas, 1));

    const cloudTex = createSoftCloudTexture();
    const puffMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: cloudTex },
        uScale: { value: 420.0 },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uScale;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (uScale / max(1.0, -mvPosition.z)), 0.0, 220.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float alpha = tex.a * vAlpha;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(vColor * tex.rgb, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.puffPoints = new THREE.Points(this.puffGeo, puffMat);
    this.puffPoints.frustumCulled = false;
    scene.add(this.puffPoints);
  }

  emit(
    kind: ParticleKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale = 1,
  ): void {
    if (kind === 'steam' || kind === 'dust' || kind === 'surge') {
      const p = this.puffs[this.puffCursor]!;
      this.puffCursor = (this.puffCursor + 1) % MAX_PUFFS;
      p.active = true;
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.age = 0;

      if (kind === 'steam') {
        p.maxAge = 2.3 + Math.random() * 1.1;
        p.startSize = 2.4 * scale;
        p.endSize = 9.2 * scale;
        const shade = 0.94 + Math.random() * 0.06;
        p.baseR = shade;
        p.baseG = shade;
        p.baseB = Math.min(1, shade + 0.02);
      } else if (kind === 'surge') {
        // Hot orange-tinted steam burst during Rodeo Steam Surge!
        p.maxAge = 1.4 + Math.random() * 0.6;
        p.startSize = 2.8 * scale;
        p.endSize = 8.4 * scale;
        p.baseR = 1.0;
        p.baseG = 0.62;
        p.baseB = 0.35;
      } else {
        // Golden prairie/fairground dust cloud
        p.maxAge = 1.1 + Math.random() * 0.5;
        p.startSize = 2.0 * scale;
        p.endSize = 6.5 * scale;
        p.baseR = 0.82;
        p.baseG = 0.68;
        p.baseB = 0.48;
      }
      return;
    }

    const s = this.solids[this.solidCursor]!;
    this.solidCursor = (this.solidCursor + 1) % MAX_SOLID;
    s.active = true;
    s.kind = kind;
    s.x = x;
    s.y = y;
    s.z = z;
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.age = 0;

    if (kind === 'splash') {
      s.maxAge = 0.65 + Math.random() * 0.35;
      s.startScale = 0.38 * scale;
      s.endScale = 1.15 * scale;
      s.color.set('#c9eeff');
    } else if (kind === 'heart') {
      s.maxAge = 1.7 + Math.random() * 0.5;
      s.startScale = 0.5 * scale;
      s.endScale = 1.4 * scale;
      s.color.set('#ff5c8a');
    } else {
      s.maxAge = 0.48 + Math.random() * 0.25;
      s.startScale = 0.32 * scale;
      s.endScale = 0.06 * scale;
      s.color.set('#ffc642');
    }
  }

  update(dt: number): void {
    // 1. Update soft cloud sprites
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = this.puffs[i]!;
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.puffPositions[i * 3 + 1] = -999;
        this.puffSizes[i] = 0;
        this.puffAlphas[i] = 0;
        continue;
      }

      const t = p.age / p.maxAge;
      if (p.kind === 'steam' || p.kind === 'surge') {
        // Gentle prairie wind + buoyant rise!
        p.vx += 0.9 * dt;
        p.vy += 1.2 * dt;
        p.vx *= 1 - 0.55 * dt;
        p.vz *= 1 - 0.55 * dt;
      } else {
        p.vy += 0.4 * dt;
        p.vx *= 1 - 1.3 * dt;
        p.vz *= 1 - 1.3 * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const size = p.startSize + (p.endSize - p.startSize) * t ** 0.72;
      const fadeIn = Math.min(1, t * 5.5);
      const fadeOut = 1 - t ** 1.35;
      const maxOp = p.kind === 'dust' ? 0.45 : p.kind === 'surge' ? 0.78 : 0.68;

      this.puffPositions[i * 3] = p.x;
      this.puffPositions[i * 3 + 1] = p.y;
      this.puffPositions[i * 3 + 2] = p.z;
      this.puffColors[i * 3] = p.baseR;
      this.puffColors[i * 3 + 1] = p.baseG;
      this.puffColors[i * 3 + 2] = p.baseB;
      this.puffSizes[i] = size;
      this.puffAlphas[i] = fadeIn * fadeOut * maxOp;
    }

    (this.puffGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.puffGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.puffGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.puffGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;

    // 2. Update crisp 3D droplets/sparks/hearts
    for (let i = 0; i < MAX_SOLID; i++) {
      const s = this.solids[i]!;
      if (!s.active) continue;

      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.set(0.001, 0.001, 0.001);
        this.dummy.updateMatrix();
        this.solidMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const t = s.age / s.maxAge;
      if (s.kind === 'splash') {
        s.vy -= 14.5 * dt;
      } else if (s.kind === 'heart') {
        s.vy += 1.9 * dt;
      } else {
        s.vy -= 11.5 * dt;
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const grow = s.startScale + (s.endScale - s.startScale) * t;
      const fade = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      const sc = Math.max(0.01, grow * fade);

      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.rotation.set(t * 3, t * 2, 0);
      this.dummy.updateMatrix();
      this.solidMesh.setMatrixAt(i, this.dummy.matrix);
      this.solidMesh.setColorAt(i, s.color);
    }

    this.solidMesh.instanceMatrix.needsUpdate = true;
    if (this.solidMesh.instanceColor) this.solidMesh.instanceColor.needsUpdate = true;
  }
}
