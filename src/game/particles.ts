import * as THREE from 'three';

type ParticleKind = 'steam' | 'splash' | 'dust' | 'heart' | 'spark';

interface Particle {
  active: boolean;
  kind: ParticleKind;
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

const MAX_PARTICLES = 900;

export class ParticleSystem {
  private mesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private cursor = 0;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.IcosahedronGeometry(0.55, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.72,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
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
        startScale: 0.2,
        endScale: 1,
        color: white.clone(),
      });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, white);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  emit(
    kind: ParticleKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale = 1
  ): void {
    const p = this.particles[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;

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
      p.maxAge = 2.2 + Math.random() * 1.1;
      p.startScale = 0.65 * scale;
      p.endScale = 3.1 * scale;
      p.color.set('#f8f9fb').offsetHSL(0, 0, -Math.random() * 0.05);
    } else if (kind === 'splash') {
      p.maxAge = 0.65 + Math.random() * 0.35;
      p.startScale = 0.35 * scale;
      p.endScale = 1.25 * scale;
      p.color.set('#d8f0ff');
    } else if (kind === 'dust') {
      p.maxAge = 0.9 + Math.random() * 0.45;
      p.startScale = 0.4 * scale;
      p.endScale = 1.85 * scale;
      p.color.set('#c49d70');
    } else if (kind === 'heart') {
      p.maxAge = 1.6 + Math.random() * 0.5;
      p.startScale = 0.45 * scale;
      p.endScale = 1.4 * scale;
      p.color.set('#ff5c8a');
    } else {
      // spark
      p.maxAge = 0.45 + Math.random() * 0.25;
      p.startScale = 0.25 * scale;
      p.endScale = 0.05 * scale;
      p.color.set('#ffbe3b');
    }
  }

  update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i]!;
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.set(0.001, 0.001, 0.001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const t = p.age / p.maxAge;
      if (p.kind === 'steam') {
        p.vy += 1.4 * dt;
        p.vx *= 1 - 0.6 * dt;
        p.vz *= 1 - 0.6 * dt;
      } else if (p.kind === 'splash') {
        p.vy -= 14.5 * dt;
      } else if (p.kind === 'dust') {
        p.vy += 0.6 * dt;
        p.vx *= 1 - 1.2 * dt;
        p.vz *= 1 - 1.2 * dt;
      } else if (p.kind === 'heart') {
        p.vy += 1.8 * dt;
      } else {
        p.vy -= 11 * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Shrink smoothly near end of life so puffs fade cleanly
      const grow = p.startScale + (p.endScale - p.startScale) * Math.min(1, t * 1.2);
      const fade = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
      const s = Math.max(0.01, grow * fade);

      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.set(s, s * (p.kind === 'dust' ? 0.65 : 1), s);
      this.dummy.rotation.set(t * 2, t * 1.4, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, p.color);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
