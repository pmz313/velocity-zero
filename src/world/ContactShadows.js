import {
  CanvasTexture,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
} from 'three';

const MAX_CONTACT_SHADOWS = 160;

/**
 * Single-draw-call Baked Ground Contact Shadows (`InstancedMesh`).
 * Renders soft radial AO contact discs beneath pedestrians, destructible props,
 * AI speedster rivals, and the player with zero shadow-map cost and zero Z-fighting.
 */
export class ContactShadows {
  constructor({ scene }) {
    this.scene = scene;
    this._dummy = new Object3D();
    this.activeCount = 0;

    this._tex = this._buildRadialTexture();
    this._geo = new PlaneGeometry(1, 1);
    this._geo.rotateX(-Math.PI / 2);

    this._mat = new MeshBasicMaterial({
      map: this._tex,
      color: 0x050a14,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: DoubleSide,
    });

    this.mesh = new InstancedMesh(this._geo, this._mat, MAX_CONTACT_SHADOWS);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.scene.add(this.mesh);
  }

  _buildRadialTexture() {
    if (typeof document === 'undefined') return null;
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 2, size * 0.5, size * 0.5, size * 0.5);
    g.addColorStop(0.0, 'rgba(0, 0, 0, 0.92)');
    g.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Updates all baked contact-shadow discs within 140m of the camera/player in one pass.
   */
  update({ controller, crowds, destruction, raceSystem }) {
    const px = controller.pos.x;
    const pz = controller.pos.z;
    const maxDistSq = 135 * 135;
    let count = 0;

    const pushDisc = (x, y, z, rx, rz) => {
      if (count >= MAX_CONTACT_SHADOWS) return;
      this._dummy.position.set(x, y + 0.035, z);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(rx, 1, rz);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(count++, this._dummy.matrix);
    };

    // 1. Player grounded / low-altitude contact shadow (scales subtly with height above ground)
    if (!controller.isSinking && !controller.isWallClimbing && controller.groundHit && controller.groundHit.distance < 8.5) {
      const h = Math.max(0, controller.groundHit.distance);
      const scale = Math.max(0.45, 1.38 - h * 0.08);
      pushDisc(px, controller.groundHit.y, pz, scale, scale);
    }

    // 2. AI Speedster Rivals
    if (raceSystem?.active && raceSystem.rivals) {
      for (let i = 0; i < raceSystem.rivals.length; i++) {
        const r = raceSystem.rivals[i];
        const dx = r.pos.x - px;
        const dz = r.pos.z - pz;
        if (dx * dx + dz * dz <= maxDistSq) {
          pushDisc(r.pos.x, r.pos.y, r.pos.z, 1.35, 1.35);
        }
      }
    }

    // 3. Active Pedestrians
    if (crowds?.pedestrians) {
      for (let i = 0; i < crowds.pedestrians.length; i++) {
        const p = crowds.pedestrians[i];
        const dx = p.x - px;
        const dz = p.z - pz;
        if (dx * dx + dz * dz <= maxDistSq) {
          pushDisc(p.x, p.y, p.z, 1.15, 1.15);
        }
      }
    }

    // 4. Intact Destructible Props
    if (destruction?.props) {
      for (let i = 0; i < destruction.props.length; i++) {
        const pr = destruction.props[i];
        if (pr.broken) continue;
        const dx = pr.x - px;
        const dz = pr.z - pz;
        if (dx * dx + dz * dz <= maxDistSq) {
          pushDisc(pr.x, pr.y, pr.z, pr.extX * 2.5, pr.extZ * 2.5);
        }
      }
    }

    this.activeCount = count;
    this.mesh.count = count;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    this.scene.remove(this.mesh);
    this._geo.dispose();
    this._mat.dispose();
    if (this._tex) this._tex.dispose();
  }
}
