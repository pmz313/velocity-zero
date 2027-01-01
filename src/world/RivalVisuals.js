import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
} from 'three';
import { AvatarRig } from './AvatarRig.js';

const TRAIL_SEGMENTS = 18;

/**
 * Lightweight 3D renderer for AI Speedster Rivals + their pooled slipstream wake ribbons.
 * Kept strictly separate from pure-sim RivalRaceSystem so headless audits stay Three-free.
 */
export class RivalVisuals {
  constructor({ scene }) {
    this.scene = scene;
    this.group = new Group();
    this.scene.add(this.group);
    this.entries = new Map();
    this._sampleTimer = 0;
  }

  _ensureEntry(rival) {
    if (this.entries.has(rival.id)) return this.entries.get(rival.id);

    const rig = new AvatarRig({
      ghost: false,
      suitColor: rival.suitColor,
      darkColor: rival.darkColor,
      plateColor: rival.accentColor,
      accentColor: rival.accentColor,
      enableLight: false,
    });
    this.group.add(rig.root);

    // Pooled ribbon strip behind rival (shows clear slipstream drafting lane!)
    const positions = new Float32Array(TRAIL_SEGMENTS * 2 * 3);
    const indices = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(positions, 3));
    geo.setIndex(indices);

    const mat = new MeshBasicMaterial({
      color: rival.accentColor,
      transparent: true,
      opacity: 0.42,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const ribbon = new Mesh(geo, mat);
    ribbon.frustumCulled = false;
    this.group.add(ribbon);

    const history = Array.from({ length: TRAIL_SEGMENTS }, () => ({ x: 0, y: -999, z: 0 }));
    const entry = { rig, ribbon, geo, mat, positions, history };
    this.entries.set(rival.id, entry);
    return entry;
  }

  reset(rivals = []) {
    this._sampleTimer = 0;
    for (const entry of this.entries.values()) {
      entry.rig.root.visible = false;
      entry.ribbon.visible = false;
      for (const h of entry.history) {
        h.x = 0;
        h.y = -999;
        h.z = 0;
      }
    }
    for (const r of rivals) {
      const entry = this._ensureEntry(r);
      entry.rig.updateFromRival(r);
      for (const h of entry.history) {
        h.x = r.pos.x;
        h.y = r.pos.y + 1.15;
        h.z = r.pos.z;
      }
      this._writeRibbonGeometry(entry, r);
      entry.ribbon.visible = true;
    }
  }

  update(dt, raceSystem) {
    if (!raceSystem.active || raceSystem.rivals.length === 0) {
      for (const entry of this.entries.values()) {
        entry.rig.root.visible = false;
        entry.ribbon.visible = false;
      }
      return;
    }

    this._sampleTimer += dt;
    const shouldShift = this._sampleTimer >= 0.032;
    if (shouldShift) this._sampleTimer = 0;

    for (const r of raceSystem.rivals) {
      const entry = this._ensureEntry(r);
      entry.rig.updateFromRival(r);
      entry.ribbon.visible = r.speed > 4;

      if (shouldShift) {
        for (let i = TRAIL_SEGMENTS - 1; i > 0; i--) {
          entry.history[i].x = entry.history[i - 1].x;
          entry.history[i].y = entry.history[i - 1].y;
          entry.history[i].z = entry.history[i - 1].z;
        }
      }
      entry.history[0].x = r.pos.x;
      entry.history[0].y = r.pos.y + 1.12;
      entry.history[0].z = r.pos.z;

      this._writeRibbonGeometry(entry, r);
      entry.mat.opacity = r.boostTimer > 0 ? 0.62 : 0.36;
    }
  }

  _writeRibbonGeometry(entry, rival) {
    const pos = entry.positions;
    const hist = entry.history;
    const rightX = Math.cos(rival.yaw);
    const rightZ = -Math.sin(rival.yaw);

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const p = hist[i];
      const taper = (1 - i / (TRAIL_SEGMENTS - 1)) * 0.42;
      const base = i * 6;
      pos[base] = p.x - rightX * taper;
      pos[base + 1] = p.y;
      pos[base + 2] = p.z - rightZ * taper;
      pos[base + 3] = p.x + rightX * taper;
      pos[base + 4] = p.y;
      pos[base + 5] = p.z + rightZ * taper;
    }
    entry.geo.attributes.position.needsUpdate = true;
  }

  dispose() {
    for (const entry of this.entries.values()) {
      entry.rig.dispose();
      entry.geo.dispose();
      entry.mat.dispose();
    }
    this.entries.clear();
    this.scene.remove(this.group);
  }
}
