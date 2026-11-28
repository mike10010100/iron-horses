import * as THREE from 'three';

type ParticleKind = 'steam' | 'splash' | 'dust' | 'heart' | 'spark' | 'surge' | 'wood';

interface SolidParticle {
  active: boolean;
  kind: 'splash' | 'heart' | 'spark' | 'wood';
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
  rot: number;
  rotSpeed: number;
  baseR: number;
  baseG: number;
  baseB: number;
}

const MAX_SOLID = 460;
const MAX_PUFFS = 820;

/**
 * Generates a crisp hand-inked Wind Waker / Sable / Ghibli graphic-novel cumulus puff silhouette!
 * Replaces blurry white cotton-ball circles with bold, overlapping illustrated cloud puffs with warm sepia contour.
 */
function createCumulusPuffTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const puffs: [number, number, number][] = [
    [64, 68, 34],
    [40, 62, 26],
    [88, 60, 26],
    [52, 44, 24],
    [76, 44, 22],
    [46, 82, 20],
    [80, 82, 20],
  ];

  // Subtle warm sepia-ink outer silhouette contour (crisp graphic-novel billow!)
  ctx.fillStyle = 'rgba(54, 34, 26, 0.85)';
  for (const [cx, cy, r] of puffs) {
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp creamy-white inner cloud mass
  ctx.fillStyle = 'rgba(255, 255, 255, 1.0)';
  for (const [cx, cy, r] of puffs) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * AAA Hybrid Particle System:
 * 1. Sun-lit volumetric-style rotating cumulus smoke & dust puffs (warm golden top lit hemisphere
 *    + cool blue-slate shadowed belly + animated erosion dissolve!).
 * 2. Crisp 3D droplets, sparks, and breeding hearts!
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
  private puffRots: Float32Array;
  private puffs: PuffParticle[] = [];
  private puffCursor = 0;

  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // 1. Crisp 3D droplets/sparks/hearts
    const geo = new THREE.IcosahedronGeometry(0.42, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.32,
      metalness: 0.12,
      transparent: true,
      opacity: 0.92,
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

    // 2. Volumetric-style sun-lit rotating smoke/dust cloud sprites
    this.puffPositions = new Float32Array(MAX_PUFFS * 3);
    this.puffColors = new Float32Array(MAX_PUFFS * 3);
    this.puffSizes = new Float32Array(MAX_PUFFS);
    this.puffAlphas = new Float32Array(MAX_PUFFS);
    this.puffRots = new Float32Array(MAX_PUFFS);

    for (let i = 0; i < MAX_PUFFS; i++) {
      this.puffPositions[i * 3 + 1] = -999;
      this.puffColors[i * 3] = 1;
      this.puffColors[i * 3 + 1] = 1;
      this.puffColors[i * 3 + 2] = 1;
      this.puffSizes[i] = 0;
      this.puffAlphas[i] = 0;
      this.puffRots[i] = 0;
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
        rot: 0,
        rotSpeed: 0,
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
    this.puffGeo.setAttribute('aRot', new THREE.BufferAttribute(this.puffRots, 1));

    const cloudTex = createCumulusPuffTexture();
    const puffMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: cloudTex },
        uScale: { value: 460.0 },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        attribute float aRot;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vRot;
        uniform float uScale;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vRot = aRot;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (uScale / max(1.0, -mvPosition.z)), 0.0, 240.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vRot;

        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vRot);
          float s = sin(vRot);
          vec2 rUv = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5;
          vec4 tex = texture2D(uMap, rUv);
          float alpha = tex.a * vAlpha;
          if (alpha < 0.025) discard;

          // Crisp 2-step Wind Waker / Ghibli graphic-novel cel-shaded cumulus puff!
          vec2 sp = (gl_PointCoord - 0.5) * 2.0;
          float zNorm = sqrt(max(0.0001, 1.0 - dot(sp, sp)));
          vec3 N = normalize(vec3(sp.x, -sp.y, zNorm));
          vec3 sunL = normalize(vec3(0.45, 0.78, 0.42));
          float ndl = dot(N, sunL) * 0.5 + 0.5;
          float celBand = smoothstep(0.42, 0.52, ndl);

          vec3 shadowTint = vec3(0.68, 0.65, 0.76); // Warm-cool lavender-umber shadow crescent
          vec3 litTint = vec3(1.02, 0.96, 0.87);    // Sunlit cream-apricot cloud billow
          // Preserve subtle dark sepia rim baked into texture edges (tex.rgb)
          vec3 shaded = clamp(vColor * tex.rgb * mix(shadowTint, litTint, celBand), vec3(0.0), vec3(2.0));

          gl_FragColor = vec4(shaded, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.puffPoints = new THREE.Points(this.puffGeo, puffMat);
    this.puffPoints.frustumCulled = false;
    scene.add(this.puffPoints);
  }

  getOutlineExcludedObjects(): THREE.Object3D[] {
    return [this.puffPoints, this.solidMesh];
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
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 0.85;

      if (kind === 'steam') {
        p.maxAge = 2.1 + Math.random() * 0.9;
        p.startSize = 3.1 * scale;
        p.endSize = 11.2 * scale;
        const shade = 0.95 + Math.random() * 0.05;
        p.baseR = shade;
        p.baseG = shade;
        p.baseB = Math.min(1, shade + 0.01);
      } else if (kind === 'surge') {
        p.maxAge = 1.45 + Math.random() * 0.55;
        p.startSize = 3.4 * scale;
        p.endSize = 9.8 * scale;
        p.baseR = 1.05;
        p.baseG = 0.62;
        p.baseB = 0.32;
      } else {
        p.maxAge = 1.15 + Math.random() * 0.5;
        p.startSize = 2.6 * scale;
        p.endSize = 8.4 * scale;
        p.baseR = 0.86;
        p.baseG = 0.62;
        p.baseB = 0.42;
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
      s.color.set('#d8f6ff');
    } else if (kind === 'heart') {
      s.maxAge = 1.7 + Math.random() * 0.5;
      s.startScale = 0.5 * scale;
      s.endScale = 1.4 * scale;
      s.color.set('#ff5c8a');
    } else if (kind === 'wood') {
      s.maxAge = 0.85 + Math.random() * 0.35;
      s.startScale = 0.46 * scale;
      s.endScale = 0.32 * scale;
      s.color.set(Math.random() > 0.4 ? '#a66e3d' : '#734724');
    } else {
      s.maxAge = 0.48 + Math.random() * 0.25;
      s.startScale = 0.36 * scale;
      s.endScale = 0.06 * scale;
      s.color.set('#ffd24d');
    }
  }

  update(dt: number): void {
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
        // Billow smoothly downwind in a continuous overlapping curl instead of rocketing up as separate dots!
        p.vx += 2.25 * dt;
        p.vz -= 0.75 * dt;
        p.vy *= 1 - 0.55 * dt;
        p.vx *= 1 - 0.35 * dt;
        p.vz *= 1 - 0.35 * dt;
      } else {
        p.vy += 0.35 * dt;
        p.vx *= 1 - 1.3 * dt;
        p.vz *= 1 - 1.3 * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.rotSpeed * dt;

      const size = p.startSize + (p.endSize - p.startSize) * t ** 0.68;
      const fadeIn = Math.min(1, t * 7.0);
      const fadeOut = 1 - t ** 1.45;
      const maxOp = p.kind === 'dust' ? 0.56 : p.kind === 'surge' ? 0.92 : 0.86;

      this.puffPositions[i * 3] = p.x;
      this.puffPositions[i * 3 + 1] = p.y;
      this.puffPositions[i * 3 + 2] = p.z;
      this.puffColors[i * 3] = p.baseR;
      this.puffColors[i * 3 + 1] = p.baseG;
      this.puffColors[i * 3 + 2] = p.baseB;
      this.puffSizes[i] = size;
      this.puffAlphas[i] = fadeIn * fadeOut * maxOp;
      this.puffRots[i] = p.rot;
    }

    (this.puffGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.puffGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.puffGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.puffGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.puffGeo.attributes.aRot as THREE.BufferAttribute).needsUpdate = true;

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
