import { Frustum, Matrix4, Vector3 } from 'three';

const LOD0_DETAIL_DIST_SQ = 130 * 130;
const SHADOW_CAST_DIST_SQ = 125 * 125;
const OCCLUDER_MIN_HEIGHT = 32;
const OCCLUDER_MIN_SPAN = 14;
const OCCLUDER_MAX_DIST = 128;
const OCCLUDER_MARGIN_RAD = (2.8 * Math.PI) / 180; // Conservative 2.8° safety shrink -> zero pop-out!

function wrapAngleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Real-time Chunk Visibility & 3-Tier LOD Controller:
 * 1. Exact Camera Frustum Culling (`THREE.Frustum.intersectsBox`) per streaming chunk
 * 2. Conservative 2.5D Skyscraper Occlusion Culling (hides chunks fully shadowed behind closer tall towers)
 * 3. Distance-based LOD0 / LOD1 toggling (detail layer + dynamic shadow casting only on close chunks)
 */
export class VisibilityCuller {
  constructor() {
    this._frustum = new Frustum();
    this._projScreenMatrix = new Matrix4();
    this._camFwd = new Vector3();
    this._occluders = [];

    this.stats = {
      totalChunks: 0,
      visibleChunks: 0,
      frustumCulled: 0,
      occlusionCulled: 0,
      lod0Chunks: 0,
      lod1Chunks: 0,
      activeOccluders: 0,
    };
  }

  /**
   * Updates visibility and LOD states across all loaded world chunks for the current camera.
   */
  update(camera, loadedChunks) {
    if (!camera || !loadedChunks) return this.stats;

    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this._projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._projScreenMatrix);
    camera.getWorldDirection(this._camFwd);

    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;
    const camYaw = Math.atan2(this._camFwd.x, this._camFwd.z);

    let total = 0;
    let visible = 0;
    let frustumCulled = 0;
    let occlusionCulled = 0;
    let lod0 = 0;
    let lod1 = 0;

    // Pass 1: Frustum Cull + Gather nearby tall opaque skyscraper occluders
    this._occluders.length = 0;
    const frustumVisible = [];

    for (const chunk of loadedChunks.values()) {
      total++;
      if (!chunk.bounds || !this._frustum.intersectsBox(chunk.bounds)) {
        chunk.group.visible = false;
        frustumCulled++;
        continue;
      }

      const dx = chunk.centerX - camX;
      const dz = chunk.centerZ - camZ;
      const distSq = dx * dx + dz * dz;
      chunk._camDistSq = distSq;
      frustumVisible.push(chunk);

      // Harvest tall opaque skyscraper footprints from close visible chunks as 2.5D screen occluders
      if (distSq <= (OCCLUDER_MAX_DIST + 64) * (OCCLUDER_MAX_DIST + 64) && chunk.occluderTowers) {
        for (let i = 0; i < chunk.occluderTowers.length; i++) {
          const t = chunk.occluderTowers[i];
          if (t.maxY < OCCLUDER_MIN_HEIGHT || t.maxY <= camY + 6) continue;
          if (t.maxX - t.minX < OCCLUDER_MIN_SPAN || t.maxZ - t.minZ < OCCLUDER_MIN_SPAN) continue;

          // Skip towers the camera is currently inside or right next to
          if (camX >= t.minX - 2 && camX <= t.maxX + 2 && camZ >= t.minZ - 2 && camZ <= t.maxZ + 2) continue;

          const tcx = (t.minX + t.maxX) * 0.5;
          const tcz = (t.minZ + t.maxZ) * 0.5;
          const dist = Math.hypot(tcx - camX, tcz - camZ);
          if (dist < 10 || dist > OCCLUDER_MAX_DIST) continue;

          // Project the 4 footprint corners into horizontal angle relative to camera forward
          let minAng = Infinity;
          let maxAng = -Infinity;
          let maxCornerDist = 0;
          const xs = [t.minX, t.maxX];
          const zs = [t.minZ, t.maxZ];
          for (let xi = 0; xi < 2; xi++) {
            for (let zi = 0; zi < 2; zi++) {
              const cx = xs[xi] - camX;
              const cz = zs[zi] - camZ;
              const cd = Math.hypot(cx, cz);
              if (cd > maxCornerDist) maxCornerDist = cd;
              const ang = wrapAngleDiff(Math.atan2(cx, cz), camYaw);
              if (ang < minAng) minAng = ang;
              if (ang > maxAng) maxAng = ang;
            }
          }

          // Shrink span conservatively so we NEVER falsely cull partially visible chunks
          const spanMin = minAng + OCCLUDER_MARGIN_RAD;
          const spanMax = maxAng - OCCLUDER_MARGIN_RAD;
          if (spanMax - spanMin < 0.08) continue;

          // Conservative top pitch angle measured from the farthest corner of the occluder
          const topPitch = Math.atan2(t.maxY - camY, Math.max(8, maxCornerDist)) - 0.03;
          this._occluders.push({
            spanMin,
            spanMax,
            topPitch,
            maxDist: maxCornerDist,
          });
        }
      }
    }

    // Pass 2: 2.5D Skyscraper Occlusion Test + LOD 0 / LOD 1 Assignment
    const occCount = this._occluders.length;
    for (let i = 0; i < frustumVisible.length; i++) {
      const chunk = frustumVisible[i];
      let occluded = false;

      if (occCount > 0 && chunk._camDistSq > 95 * 95) {
        const b = chunk.bounds;
        let cMinAng = Infinity;
        let cMaxAng = -Infinity;
        let cMinDist = Infinity;
        let cMaxTopPitch = -Infinity;

        const xs = [b.min.x, b.max.x];
        const zs = [b.min.z, b.max.z];
        for (let xi = 0; xi < 2; xi++) {
          for (let zi = 0; zi < 2; zi++) {
            const dx = xs[xi] - camX;
            const dz = zs[zi] - camZ;
            const d = Math.hypot(dx, dz);
            if (d < cMinDist) cMinDist = d;
            const ang = wrapAngleDiff(Math.atan2(dx, dz), camYaw);
            if (ang < cMinAng) cMinAng = ang;
            if (ang > cMaxAng) cMaxAng = ang;
            const pitch = Math.atan2(b.max.y - camY, Math.max(4, d));
            if (pitch > cMaxTopPitch) cMaxTopPitch = pitch;
          }
        }

        // Only test if chunk is wholly in front of the camera hemisphere
        if (cMaxAng - cMinAng < Math.PI * 0.85) {
          for (let oi = 0; oi < occCount; oi++) {
            const occ = this._occluders[oi];
            if (
              cMinDist > occ.maxDist + 16 &&
              cMinAng >= occ.spanMin &&
              cMaxAng <= occ.spanMax &&
              cMaxTopPitch <= occ.topPitch
            ) {
              occluded = true;
              break;
            }
          }
        }
      }

      if (occluded) {
        chunk.group.visible = false;
        occlusionCulled++;
        continue;
      }

      chunk.group.visible = true;
      visible++;

      // Distance-based LOD 0 (Macro + Detail + Shadows) vs LOD 1 (Macro only, no detail/shadows)
      const isLod0 = chunk._camDistSq <= LOD0_DETAIL_DIST_SQ;
      if (chunk.detailMesh) chunk.detailMesh.visible = isLod0;
      if (chunk.treeBudMesh) chunk.treeBudMesh.visible = isLod0;
      if (chunk.treeMesh) chunk.treeMesh.visible = chunk._camDistSq <= 165 * 165;
      if (chunk.lampMesh) chunk.lampMesh.visible = isLod0;
      if (chunk.lampGlowMesh) chunk.lampGlowMesh.visible = isLod0;
      if (chunk.hvacMesh) chunk.hvacMesh.visible = isLod0;
      if (chunk.hvacGlowMesh) chunk.hvacGlowMesh.visible = isLod0;
      if (chunk.jumpPadMesh) chunk.jumpPadMesh.visible = isLod0;
      if (chunk.jumpPadGlowMesh) chunk.jumpPadGlowMesh.visible = isLod0;
      if (chunk.gateMesh) chunk.gateMesh.visible = chunk._camDistSq <= 175 * 175;
      if (chunk.gateGlowMesh) chunk.gateGlowMesh.visible = chunk._camDistSq <= 175 * 175;
      if (chunk.billboardMesh) chunk.billboardMesh.visible = chunk._camDistSq <= 190 * 190;
      if (chunk.billboardGlowMesh) chunk.billboardGlowMesh.visible = chunk._camDistSq <= 190 * 190;
      if (chunk.macroMesh) chunk.macroMesh.castShadow = chunk._camDistSq <= SHADOW_CAST_DIST_SQ;
      if (isLod0) lod0++;
      else lod1++;
    }

    this.stats.totalChunks = total;
    this.stats.visibleChunks = visible;
    this.stats.frustumCulled = frustumCulled;
    this.stats.occlusionCulled = occlusionCulled;
    this.stats.lod0Chunks = lod0;
    this.stats.lod1Chunks = lod1;
    this.stats.activeOccluders = occCount;
    return this.stats;
  }
}
