import * as THREE from 'three';
import { getTerrainHeight, isInWater } from './terrain';

const MAX_MARKS = 260;

/**
 * Dynamic ground wheel-rut trail system:
 * Stamps subtle dual iron-wheel track marks behind moving locomotives on soil, prairie, and fairground dirt.
 */
export class WheelTrackTrail {
  public readonly mesh: THREE.InstancedMesh;
  private cursor = 0;
  private lastX = Number.POSITIVE_INFINITY;
  private lastZ = Number.POSITIVE_INFINITY;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(0.36, 1.85);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: '#4f3d28',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_MARKS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MAX_MARKS; i++) {
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  stamp(x: number, z: number, yaw: number, scale: number): void {
    if (isInWater(x, z)) return;
    if (Math.hypot(x - this.lastX, z - this.lastZ) < 1.65 * scale) return;
    this.lastX = x;
    this.lastZ = z;

    const halfGauge = 0.92 * scale;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    for (const side of [-1, 1]) {
      const wx = x + rightX * side * halfGauge;
      const wz = z + rightZ * side * halfGauge;
      const wy = getTerrainHeight(wx, wz) + 0.07;

      this.dummy.position.set(wx, wy, wz);
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.scale.set(scale, 1, scale);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(this.cursor, this.dummy.matrix);
      this.cursor = (this.cursor + 1) % MAX_MARKS;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
