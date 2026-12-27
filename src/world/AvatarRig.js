import * as THREE from 'three';
import { VELOCITY_TIERS } from '../sim/SpeedsterController.js';
import { getProceduralTextures } from './ProceduralTextures.js';

export const TIER_COLORS = {
  [VELOCITY_TIERS.CRUISE]: 0x00e5ff,
  [VELOCITY_TIERS.OVERDRIVE]: 0xffb703,
  [VELOCITY_TIERS.SUPERSONIC]: 0xff2e97,
  [VELOCITY_TIERS.HYPER]: 0xffffff,
};

/**
 * Articulated procedural Solar-Cyber humanoid speedster rig.
 * Preserves foot ground-contact legibility during squash-and-stretch and stride cycles.
 */
export class AvatarRig {
  constructor({ ghost = false, suitColor = null, darkColor = null, accentColor = null } = {}) {
    this.isGhost = ghost;
    this.customAccent = accentColor;
    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    const tex = ghost ? null : getProceduralTextures();
    const flat = false;
    const finalSuit = suitColor ?? (ghost ? 0x38bdf8 : 0xf4f7fb);
    const finalDark = darkColor ?? (ghost ? 0x0ea5e9 : 0x1b2434);
    const finalAccent = accentColor ?? (ghost ? 0x7dd3fc : TIER_COLORS.CRUISE);

    this.suitMat = new THREE.MeshStandardMaterial({
      color: finalSuit,
      map: tex?.runnerArmor?.map || null,
      bumpMap: tex?.runnerArmor?.bumpMap || null,
      bumpScale: 0.03,
      roughness: 0.28,
      metalness: 0.42,
      flatShading: flat,
      transparent: ghost,
      opacity: ghost ? 0.36 : 1,
    });

    this.darkMat = new THREE.MeshStandardMaterial({
      color: finalDark,
      bumpMap: tex?.runnerArmor?.bumpMap || null,
      bumpScale: 0.025,
      roughness: 0.42,
      metalness: 0.48,
      flatShading: flat,
      transparent: ghost,
      opacity: ghost ? 0.3 : 1,
    });

    this.emissiveMat = new THREE.MeshStandardMaterial({
      color: finalAccent,
      emissive: new THREE.Color(finalAccent),
      emissiveIntensity: ghost ? 1.1 : 2.0,
      roughness: 0.16,
      metalness: 0.15,
      flatShading: flat,
      transparent: ghost,
      opacity: ghost ? 0.55 : 1,
    });

    // Pelvis / Hips anchored at y = 0.95m (legs extend down to y = 0)
    this.pelvis = new THREE.Group();
    this.pelvis.position.y = 0.94;
    this.bodyPivot.add(this.pelvis);

    // Torso
    this.torso = new THREE.Group();
    this.pelvis.add(this.torso);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.26), this.suitMat);
    chest.position.y = 0.3;
    chest.castShadow = !ghost;
    this.torso.add(chest);

    const waist = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.22), this.darkMat);
    waist.position.y = 0.02;
    waist.castShadow = !ghost;
    this.torso.add(waist);

    // Glowing solar spine & chest core
    const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), this.emissiveMat);
    chestCore.position.set(0, 0.34, 0.14);
    this.torso.add(chestCore);

    const spineStrip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.42, 0.08), this.emissiveMat);
    spineStrip.position.set(0, 0.28, -0.14);
    this.torso.add(spineStrip);

    // Aero shoulder fins (anchor points for twin velocity ribbons)
    const finGeo = new THREE.ConeGeometry(0.08, 0.42, 4);
    const finL = new THREE.Mesh(finGeo, this.emissiveMat);
    finL.position.set(-0.27, 0.48, -0.14);
    finL.rotation.x = -1.1;
    finL.rotation.z = 0.25;
    this.torso.add(finL);
    this.leftRibbonAnchor = new THREE.Object3D();
    this.leftRibbonAnchor.position.set(-0.29, 0.46, -0.25);
    this.torso.add(this.leftRibbonAnchor);

    const finR = new THREE.Mesh(finGeo, this.emissiveMat);
    finR.position.set(0.27, 0.48, -0.14);
    finR.rotation.x = -1.1;
    finR.rotation.z = -0.25;
    this.torso.add(finR);
    this.rightRibbonAnchor = new THREE.Object3D();
    this.rightRibbonAnchor.position.set(0.29, 0.46, -0.25);
    this.torso.add(this.rightRibbonAnchor);

    // Head + Visor helmet
    this.head = new THREE.Group();
    this.head.position.set(0, 0.62, 0.02);
    this.torso.add(this.head);

    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.32), this.suitMat);
    skull.position.y = 0.14;
    skull.castShadow = !ghost;
    this.head.add(skull);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.11, 0.2), this.emissiveMat);
    visor.position.set(0, 0.16, 0.09);
    this.head.add(visor);

    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.34), this.darkMat);
    crest.position.set(0, 0.29, -0.02);
    this.head.add(crest);

    // Arms (upper + forearm)
    this.leftArm = this._createLimb(0.13, 0.34, 0.11, 0.32, true);
    this.leftArm.pivot.position.set(-0.31, 0.5, 0);
    this.torso.add(this.leftArm.pivot);

    this.rightArm = this._createLimb(0.13, 0.34, 0.11, 0.32, true);
    this.rightArm.pivot.position.set(0.31, 0.5, 0);
    this.torso.add(this.rightArm.pivot);

    // Legs (thigh + shin + kinetic boot)
    this.leftLeg = this._createLimb(0.16, 0.45, 0.13, 0.47, false);
    this.leftLeg.pivot.position.set(-0.14, -0.02, 0);
    this.pelvis.add(this.leftLeg.pivot);
    this.leftFootRibbonAnchor = new THREE.Object3D();
    this.leftFootRibbonAnchor.position.set(0, -0.43, -0.08);
    this.leftLeg.knee.add(this.leftFootRibbonAnchor);

    this.rightLeg = this._createLimb(0.16, 0.45, 0.13, 0.47, false);
    this.rightLeg.pivot.position.set(0.14, -0.02, 0);
    this.pelvis.add(this.rightLeg.pivot);
    this.rightFootRibbonAnchor = new THREE.Object3D();
    this.rightFootRibbonAnchor.position.set(0, -0.43, -0.08);
    this.rightLeg.knee.add(this.rightFootRibbonAnchor);

    // Subtle ground-contact ring right under feet for razor-sharp edge legibility
    if (!ghost) {
      const ringGeo = new THREE.RingGeometry(0.26, 0.36, 20);
      ringGeo.rotateX(-Math.PI / 2);
      this.contactRingMat = new THREE.MeshBasicMaterial({
        color: TIER_COLORS.CRUISE,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      this.contactRing = new THREE.Mesh(ringGeo, this.contactRingMat);
      this.contactRing.position.y = 0.03;
      this.root.add(this.contactRing);
    }

    this._tmpColor = new THREE.Color();
  }

  _createLimb(upperW, upperL, lowerW, lowerL, isArm) {
    const pivot = new THREE.Group();
    const upper = new THREE.Mesh(
      new THREE.BoxGeometry(upperW, upperL, upperW),
      isArm ? this.darkMat : this.suitMat
    );
    upper.position.y = -upperL * 0.5;
    upper.castShadow = !this.isGhost;
    pivot.add(upper);

    const knee = new THREE.Group();
    knee.position.y = -upperL;
    pivot.add(knee);

    const lower = new THREE.Mesh(
      new THREE.BoxGeometry(lowerW, lowerL, lowerW),
      isArm ? this.suitMat : this.darkMat
    );
    lower.position.y = -lowerL * 0.5;
    lower.castShadow = !this.isGhost;
    knee.add(lower);

    // Glowing cuff / boot sole
    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(lowerW * 1.15, 0.1, lowerW * (isArm ? 1.15 : 1.75)),
      this.emissiveMat
    );
    accent.position.set(0, -lowerL + 0.05, isArm ? 0 : 0.04);
    knee.add(accent);

    return { pivot, knee };
  }

  setTierColor(tier) {
    const hex = TIER_COLORS[tier] ?? TIER_COLORS.CRUISE;
    this._tmpColor.setHex(hex);
    this.emissiveMat.color.copy(this._tmpColor);
    this.emissiveMat.emissive.copy(this._tmpColor);
    this.emissiveMat.emissiveIntensity =
      tier === VELOCITY_TIERS.HYPER
        ? 3.1
        : tier === VELOCITY_TIERS.SUPERSONIC
        ? 2.6
        : tier === VELOCITY_TIERS.OVERDRIVE
        ? 2.1
        : 1.7;
    if (this.contactRingMat) {
      this.contactRingMat.color.copy(this._tmpColor);
    }
  }

  updateFromController(ctrl) {
    this.root.position.set(ctrl.pos.x, ctrl.pos.y, ctrl.pos.z);
    this.root.rotation.y = ctrl.yaw;

    this.setTierColor(ctrl.tier);

    // Foot-anchored squash-and-stretch (scales from y = 0 so feet never detach from surface)
    const sq = ctrl.landingSquash;
    const sy = Math.max(0.68, Math.min(1.26, 1 - sq));
    const sxz = 1 + sq * 0.5;
    this.bodyPivot.scale.set(sxz, sy, sxz);

    // Smooth 90-degree vertical pitch when running straight up skyscrapers!
    const targetWallPitch = ctrl.isWallClimbing ? -Math.PI * 0.5 : 0;
    this._wallPitch = (this._wallPitch ?? 0) + (targetWallPitch - (this._wallPitch ?? 0)) * 0.28;
    this.bodyPivot.rotation.x = this._wallPitch;
    // Shift pivot slightly away from wall face during 90° climb so boots plant flush on facade
    this.bodyPivot.position.z = ctrl.isWallClimbing ? 0.35 : 0;
    this.bodyPivot.position.y = ctrl.isWallClimbing ? 0.85 : 0;

    // Turn banking & wall-run tilt
    let roll = ctrl.bankAngle;
    if (ctrl.isWallRunning && ctrl.wallNormal) {
      const rightX = Math.cos(ctrl.yaw);
      const rightZ = -Math.sin(ctrl.yaw);
      const side = ctrl.wallNormal.x * rightX + ctrl.wallNormal.z * rightZ;
      roll = side > 0 ? -0.45 : 0.45;
    }
    this.bodyPivot.rotation.z = roll;

    const spd = ctrl.isWallClimbing ? ctrl.speed : ctrl.horizontalSpeed;
    const phase = ctrl.stridePhase;

    if (ctrl.isSinking) {
      const t = performance.now() * 0.018;
      this.pelvis.position.y = 0.85;
      this.torso.rotation.x = -0.18;
      this.head.rotation.x = -0.25;
      this.leftArm.pivot.rotation.x = -2.2 + Math.sin(t) * 0.45;
      this.leftArm.knee.rotation.x = -0.5;
      this.rightArm.pivot.rotation.x = -2.2 - Math.sin(t) * 0.45;
      this.rightArm.knee.rotation.x = -0.5;
      this.leftLeg.pivot.rotation.x = Math.sin(t * 1.4) * 0.5;
      this.leftLeg.knee.rotation.x = 0.6;
      this.rightLeg.pivot.rotation.x = -Math.sin(t * 1.4) * 0.5;
      this.rightLeg.knee.rotation.x = 0.6;
    } else if (ctrl.isWallClimbing) {
      // High-octane 90-degree vertical skyscraper sprint!
      const amp = Math.min(1.38, 0.55 + spd * 0.018);
      const s = Math.sin(phase);
      this.pelvis.position.y = 0.92;
      this.torso.rotation.x = 0.32;
      this.head.rotation.x = -0.35;
      this.leftLeg.pivot.rotation.x = s * amp;
      this.leftLeg.knee.rotation.x = Math.max(0.1, -Math.cos(phase) * amp * 0.9 + 0.35);
      this.rightLeg.pivot.rotation.x = -s * amp;
      this.rightLeg.knee.rotation.x = Math.max(0.1, Math.cos(phase) * amp * 0.9 + 0.35);
      this.leftArm.pivot.rotation.x = -s * amp * 0.85;
      this.leftArm.knee.rotation.x = -0.85;
      this.rightArm.pivot.rotation.x = s * amp * 0.85;
      this.rightArm.knee.rotation.x = -0.85;
    } else if (ctrl.isSliding) {
      // Low aerodynamic slide pose
      this.pelvis.position.y = 0.46;
      this.torso.rotation.x = -0.58;
      this.head.rotation.x = 0.42;
      this.leftLeg.pivot.rotation.x = -1.2;
      this.leftLeg.knee.rotation.x = 0.3;
      this.rightLeg.pivot.rotation.x = 0.45;
      this.rightLeg.knee.rotation.x = 1.15;
      this.leftArm.pivot.rotation.x = 0.7;
      this.leftArm.knee.rotation.x = -0.5;
      this.rightArm.pivot.rotation.x = -0.4;
      this.rightArm.knee.rotation.x = -0.6;
    } else if (ctrl.isGrinding) {
      // Balanced crouched electric rail-grind stance!
      this.pelvis.position.y = 0.78;
      this.torso.rotation.x = 0.26;
      this.head.rotation.x = -0.22;
      this.leftLeg.pivot.rotation.x = -0.62;
      this.leftLeg.knee.rotation.x = 0.85;
      this.rightLeg.pivot.rotation.x = 0.36;
      this.rightLeg.knee.rotation.x = 0.72;
      this.leftArm.pivot.rotation.x = -0.15;
      this.leftArm.pivot.rotation.z = -0.82;
      this.leftArm.knee.rotation.x = -0.25;
      this.rightArm.pivot.rotation.x = 0.15;
      this.rightArm.pivot.rotation.z = 0.82;
      this.rightArm.knee.rotation.x = -0.25;
    } else if (ctrl.isWallSliding) {
      // Controlled skyscraper wall-slide brace pose
      this.pelvis.position.y = 0.88;
      this.torso.rotation.x = -0.18;
      this.head.rotation.x = 0.15;
      this.leftLeg.pivot.rotation.x = -0.45;
      this.leftLeg.knee.rotation.x = 0.9;
      this.rightLeg.pivot.rotation.x = 0.22;
      this.rightLeg.knee.rotation.x = 0.55;
      this.leftArm.pivot.rotation.x = -1.65;
      this.leftArm.knee.rotation.x = -0.35;
      this.rightArm.pivot.rotation.x = 0.4;
      this.rightArm.knee.rotation.x = -0.5;
    } else if (ctrl._vaultAnimTimer > 0) {
      // Compact aerodynamic Speed Vault / Mantle tuck
      this.pelvis.position.y = 0.84;
      this.torso.rotation.x = 0.62;
      this.head.rotation.x = -0.42;
      this.leftLeg.pivot.rotation.x = -1.25;
      this.leftLeg.knee.rotation.x = 1.65;
      this.rightLeg.pivot.rotation.x = -0.85;
      this.rightLeg.knee.rotation.x = 1.45;
      this.leftArm.pivot.rotation.x = 0.95;
      this.leftArm.knee.rotation.x = -0.4;
      this.rightArm.pivot.rotation.x = -0.75;
      this.rightArm.knee.rotation.x = -0.4;
    } else if (!ctrl.isGrounded && !ctrl.isWallRunning) {
      // Dynamic midair speedster pose
      this.pelvis.position.y = 0.96;
      const glideFactor = Math.min(1, Math.max(0, (spd - 14) / 36));
      this.torso.rotation.x = Math.min(0.62, 0.16 + glideFactor * 0.42);
      this.head.rotation.x = -this.torso.rotation.x * 0.72;
      const rising = ctrl.vel.y > 0;
      this.leftLeg.pivot.rotation.x = rising ? -0.72 + glideFactor * 0.48 : -0.25 + glideFactor * 0.55;
      this.leftLeg.knee.rotation.x = rising ? 1.2 - glideFactor * 0.45 : 0.65 - glideFactor * 0.25;
      this.rightLeg.pivot.rotation.x = rising ? 0.45 + glideFactor * 0.35 : 0.32 + glideFactor * 0.42;
      this.rightLeg.knee.rotation.x = rising ? 0.58 - glideFactor * 0.18 : 0.45 - glideFactor * 0.12;
      this.leftArm.pivot.rotation.x = -0.65 * (1 - glideFactor) + 1.05 * glideFactor;
      this.leftArm.knee.rotation.x = -0.72 * (1 - glideFactor * 0.65);
      this.rightArm.pivot.rotation.x = 0.6 * (1 - glideFactor) + 1.05 * glideFactor;
      this.rightArm.knee.rotation.x = -0.68 * (1 - glideFactor * 0.65);
    } else if (spd > 0.7) {
      // Velocity-mapped speedster sprint stride
      const amp = Math.min(1.38, 0.45 + spd * 0.018);
      const s = Math.sin(phase);
      const bob = Math.abs(Math.cos(phase)) * Math.min(0.11, 0.03 + spd * 0.0015);
      this.pelvis.position.y = 0.92 + bob;
      this.torso.rotation.x = ctrl.pitchLean;
      this.head.rotation.x = -ctrl.pitchLean * 0.68;

      this.leftLeg.pivot.rotation.x = s * amp;
      this.leftLeg.knee.rotation.x = Math.max(0.08, -Math.cos(phase) * amp * 0.95 + 0.35);

      this.rightLeg.pivot.rotation.x = -s * amp;
      this.rightLeg.knee.rotation.x = Math.max(0.08, Math.cos(phase) * amp * 0.95 + 0.35);

      // Speedster arms sweep back dynamically at Overdrive / Supersonic / Hyper speeds
      const sweepBack = Math.max(0, (spd - 36) / 26) * 0.95;
      this.leftArm.pivot.rotation.x = -s * amp * 0.85 * (1 - sweepBack) + sweepBack * 1.2;
      this.leftArm.knee.rotation.x = -0.95 * (1 - sweepBack * 0.75);
      this.rightArm.pivot.rotation.x = s * amp * 0.85 * (1 - sweepBack) + sweepBack * 1.2;
      this.rightArm.knee.rotation.x = -0.95 * (1 - sweepBack * 0.75);
    } else {
      // Crisp athletic idle stance
      this.pelvis.position.y = 0.94;
      this.torso.rotation.x = 0.04;
      this.head.rotation.x = 0;
      this.leftLeg.pivot.rotation.x = 0.05;
      this.leftLeg.knee.rotation.x = 0.08;
      this.rightLeg.pivot.rotation.x = -0.05;
      this.rightLeg.knee.rotation.x = 0.08;
      this.leftArm.pivot.rotation.x = 0.08;
      this.leftArm.knee.rotation.x = -0.25;
      this.rightArm.pivot.rotation.x = -0.08;
      this.rightArm.knee.rotation.x = -0.25;
    }

    if (!ctrl.isGrinding) {
      this.leftArm.pivot.rotation.z = 0;
      this.rightArm.pivot.rotation.z = 0;
    }

    if (this.contactRing) {
      this.contactRing.visible = (ctrl.isGrounded || ctrl.isGrinding) && !ctrl.isWallClimbing;
      this.contactRingMat.opacity = ctrl.isGrounded || ctrl.isGrinding ? 0.72 : 0.0;
    }
  }

  updateFromGhostSample(sample, timeSec) {
    if (!sample) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.root.position.set(sample.x, sample.y, sample.z);
    this.root.rotation.y = sample.yaw;
    this.bodyPivot.rotation.x = sample.wallClimbing ? -Math.PI * 0.5 : 0;
    this.bodyPivot.position.z = sample.wallClimbing ? 0.35 : 0;
    this.bodyPivot.position.y = sample.wallClimbing ? 0.85 : 0;
    const phase = timeSec * (5 + sample.speed * 0.4);
    const amp = Math.min(1.1, 0.3 + sample.speed * 0.02);
    this.pelvis.position.y = 0.94;
    this.torso.rotation.x = Math.min(0.4, sample.speed * 0.008);
    this.leftLeg.pivot.rotation.x = Math.sin(phase) * amp;
    this.rightLeg.pivot.rotation.x = -Math.sin(phase) * amp;
    this.leftArm.pivot.rotation.x = -Math.sin(phase) * amp * 0.7;
    this.rightArm.pivot.rotation.x = Math.sin(phase) * amp * 0.7;
  }

  updateFromRival(rival) {
    if (!rival) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.root.position.set(rival.pos.x, rival.pos.y, rival.pos.z);
    this.root.rotation.y = rival.yaw;
    this.bodyPivot.rotation.set(0, 0, 0);
    this.bodyPivot.position.set(0, 0, 0);
    const spd = rival.speed || 0;
    const phase = rival.stridePhase || 0;
    const amp = Math.min(1.15, 0.25 + spd * 0.018);
    this.pelvis.position.y = 0.94 + Math.abs(Math.sin(phase)) * 0.09;
    this.torso.rotation.x = Math.min(0.42, 0.08 + spd * 0.0065);
    this.head.rotation.x = -this.torso.rotation.x * 0.5;
    this.leftLeg.pivot.rotation.x = Math.sin(phase) * amp;
    this.leftLeg.knee.rotation.x = Math.max(0.08, -Math.cos(phase) * 0.85);
    this.rightLeg.pivot.rotation.x = -Math.sin(phase) * amp;
    this.rightLeg.knee.rotation.x = Math.max(0.08, Math.cos(phase) * 0.85);
    this.leftArm.pivot.rotation.x = -Math.sin(phase) * amp * 0.75;
    this.leftArm.knee.rotation.x = -0.65;
    this.rightArm.pivot.rotation.x = Math.sin(phase) * amp * 0.75;
    this.rightArm.knee.rotation.x = -0.65;
    this.emissiveMat.emissiveIntensity = rival.boostTimer > 0 ? 3.2 : 1.9;
    if (this.contactRing) {
      this.contactRing.visible = true;
      this.contactRingMat.opacity = 0.65;
    }
  }

  getTrailAnchors(outLeft, outRight, outFootLeft, outFootRight) {
    this.root.updateMatrixWorld(true);
    this.leftRibbonAnchor.getWorldPosition(outLeft);
    this.rightRibbonAnchor.getWorldPosition(outRight);
    this.leftFootRibbonAnchor.getWorldPosition(outFootLeft);
    this.rightFootRibbonAnchor.getWorldPosition(outFootRight);
  }

  dispose() {
    this.root.traverse((obj) => {
      if (obj.isMesh && obj.geometry) obj.geometry.dispose();
    });
    this.suitMat.dispose();
    this.darkMat.dispose();
    this.emissiveMat.dispose();
    if (this.contactRingMat) this.contactRingMat.dispose();
  }
}
