import {
  BackSide,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PointLight,
  RingGeometry,
} from 'three';
import { VELOCITY_TIERS } from '../sim/SpeedsterController.js';
import { getProceduralTextures } from './ProceduralTextures.js';
import { applyComicShader } from '../vfx/ComicShader.js';

export const TIER_COLORS = {
  [VELOCITY_TIERS.CRUISE]: 0x00c8ff,
  [VELOCITY_TIERS.OVERDRIVE]: 0x22e0ff,
  [VELOCITY_TIERS.SUPERSONIC]: 0x60b8ff,
  [VELOCITY_TIERS.HYPER]: 0xdbf4ff,
};

/**
 * Articulated procedural Obsidian-Black & Electric-Blue Kinetic Speedster hero rig.
 * Features sculpted carbon-black armor, metallic cobalt-blue plating, glowing electric-blue
 * energy conduits, swept lightning ear-wings, dorsal thruster spine, dynamic PointLight,
 * and comic-book cel shading with crisp dark ink outlines & electric-cyan rim light.
 */
export class AvatarRig {
  constructor({
    ghost = false,
    suitColor = null,
    darkColor = null,
    plateColor = null,
    accentColor = null,
    enableLight = !ghost,
  } = {}) {
    this.isGhost = ghost;
    this.customAccent = accentColor;
    this.root = new Group();
    this.bodyPivot = new Group();
    this.root.add(this.bodyPivot);

    const tex = ghost ? null : getProceduralTextures();
    const finalSuit = suitColor ?? (ghost ? 0x38bdf8 : 0x162138);
    const finalDark = darkColor ?? (ghost ? 0x0ea5e9 : 0x0a101f);
    const finalPlate = plateColor ?? (ghost ? 0x38bdf8 : 0x1d7eff);
    const finalAccent = accentColor ?? (ghost ? 0x7dd3fc : TIER_COLORS.CRUISE);

    this.suitMat = new MeshStandardMaterial({
      color: finalSuit,
      map: tex?.runnerArmor?.map || null,
      bumpMap: tex?.runnerArmor?.bumpMap || null,
      bumpScale: 0.04,
      roughness: 0.24,
      metalness: 0.62,
      transparent: ghost,
      opacity: ghost ? 0.34 : 1,
    });

    this.darkMat = new MeshStandardMaterial({
      color: finalDark,
      bumpMap: tex?.runnerArmor?.bumpMap || null,
      bumpScale: 0.025,
      roughness: 0.42,
      metalness: 0.38,
      transparent: ghost,
      opacity: ghost ? 0.28 : 1,
    });

    this.plateMat = new MeshStandardMaterial({
      color: finalPlate,
      emissive: new Color(finalPlate),
      emissiveIntensity: ghost ? 0.35 : 0.42,
      roughness: 0.18,
      metalness: 0.68,
      transparent: ghost,
      opacity: ghost ? 0.38 : 1,
    });

    this.emissiveMat = new MeshStandardMaterial({
      color: finalAccent,
      emissive: new Color(finalAccent),
      emissiveIntensity: ghost ? 1.2 : 2.5,
      roughness: 0.14,
      metalness: 0.18,
      transparent: ghost,
      opacity: ghost ? 0.58 : 1,
    });

    // Shared comic ink inverted-hull outline material for hero silhouette pop
    this.inkOutlineMat = !ghost
      ? new MeshBasicMaterial({
          color: 0x05070e,
          side: BackSide,
        })
      : null;

    if (!ghost) {
      applyComicShader(this.suitMat, {
        cacheKey: 'hero-suit',
        satBoost: 1.32,
        halftoneStrength: 0.14,
        outlineStrength: 0.85,
        fresnelOutline: 0.25,
        rimColor: finalAccent,
        rimStrength: 0.68,
        maxOutlineDist: 140,
      });
      applyComicShader(this.darkMat, {
        cacheKey: 'hero-dark',
        satBoost: 1.28,
        halftoneStrength: 0.12,
        outlineStrength: 0.82,
        fresnelOutline: 0.22,
        rimColor: finalAccent,
        rimStrength: 0.58,
        maxOutlineDist: 140,
      });
      applyComicShader(this.plateMat, {
        cacheKey: 'hero-plate',
        satBoost: 1.36,
        halftoneStrength: 0.16,
        outlineStrength: 0.92,
        fresnelOutline: 0.45,
        rimColor: finalAccent,
        rimStrength: 0.42,
        maxOutlineDist: 140,
      });
    }

    // Real dynamic electric-blue PointLight mounted on the hero (casts live glow on streets, walls & water!)
    this.heroLight = null;
    if (enableLight && !ghost) {
      this.heroLight = new PointLight(finalAccent, 2.2, 22, 1.55);
      this.heroLight.position.set(0, 1.38, -0.18);
      this.root.add(this.heroLight);
    }

    // Pelvis / Hips anchored at y = 0.94m (legs extend cleanly down to y = 0)
    this.pelvis = new Group();
    this.pelvis.position.y = 0.94;
    this.bodyPivot.add(this.pelvis);

    const belt = new Mesh(new BoxGeometry(0.39, 0.1, 0.25), this.plateMat);
    belt.position.y = 0.01;
    this.pelvis.add(belt);
    const beltCore = new Mesh(new BoxGeometry(0.12, 0.06, 0.27), this.emissiveMat);
    beltCore.position.y = 0.01;
    this.pelvis.add(beltCore);

    // Torso
    this.torso = new Group();
    this.pelvis.add(this.torso);

    // Tapered athletic obsidian-black chest carapace
    const chest = new Mesh(new BoxGeometry(0.46, 0.44, 0.26), this.suitMat);
    chest.position.y = 0.34;
    chest.castShadow = !ghost;
    this._attachInkHull(chest, 0.036);
    this.torso.add(chest);

    const waist = new Mesh(new BoxGeometry(0.34, 0.24, 0.21), this.darkMat);
    waist.position.y = 0.07;
    waist.castShadow = !ghost;
    this._attachInkHull(waist, 0.032);
    this.torso.add(waist);

    // Sculpted metallic cobalt-blue chest armor V-plates & armored collar
    const chestPlateL = new Mesh(new BoxGeometry(0.19, 0.24, 0.06), this.plateMat);
    chestPlateL.position.set(-0.11, 0.39, 0.125);
    chestPlateL.rotation.z = -0.16;
    this.torso.add(chestPlateL);

    const chestPlateR = new Mesh(new BoxGeometry(0.19, 0.24, 0.06), this.plateMat);
    chestPlateR.position.set(0.11, 0.39, 0.125);
    chestPlateR.rotation.z = 0.16;
    this.torso.add(chestPlateR);

    const collar = new Mesh(new BoxGeometry(0.32, 0.09, 0.24), this.plateMat);
    collar.position.set(0, 0.56, -0.01);
    this.torso.add(collar);

    // Layered cobalt-blue angular shoulder pauldrons
    const pauldronGeo = new BoxGeometry(0.18, 0.11, 0.27);
    const pauldronL = new Mesh(pauldronGeo, this.plateMat);
    pauldronL.position.set(-0.29, 0.53, 0);
    pauldronL.rotation.z = 0.26;
    pauldronL.castShadow = !ghost;
    this._attachInkHull(pauldronL, 0.03);
    this.torso.add(pauldronL);

    const pauldronR = new Mesh(pauldronGeo, this.plateMat);
    pauldronR.position.set(0.29, 0.53, 0);
    pauldronR.rotation.z = -0.26;
    pauldronR.castShadow = !ghost;
    this._attachInkHull(pauldronR, 0.03);
    this.torso.add(pauldronR);

    // Front glowing electric-blue Arc Reactor Core
    const chestCore = new Mesh(new OctahedronGeometry(0.085, 0), this.emissiveMat);
    chestCore.position.set(0, 0.38, 0.155);
    this.torso.add(chestCore);

    // Back Kinetic Spine Reactor Pack (signature third-person visual!)
    const packHousing = new Mesh(new BoxGeometry(0.24, 0.38, 0.1), this.darkMat);
    packHousing.position.set(0, 0.34, -0.155);
    packHousing.castShadow = !ghost;
    this._attachInkHull(packHousing, 0.028);
    this.torso.add(packHousing);

    const packBlueTrimL = new Mesh(new BoxGeometry(0.055, 0.34, 0.115), this.plateMat);
    packBlueTrimL.position.set(-0.1, 0.34, -0.16);
    this.torso.add(packBlueTrimL);

    const packBlueTrimR = new Mesh(new BoxGeometry(0.055, 0.34, 0.115), this.plateMat);
    packBlueTrimR.position.set(0.1, 0.34, -0.16);
    this.torso.add(packBlueTrimR);

    // Segmented luminous electric-blue spinal conduit nodes
    for (let i = 0; i < 4; i++) {
      const node = new Mesh(new BoxGeometry(0.095, 0.062, 0.06), this.emissiveMat);
      node.position.set(0, 0.19 + i * 0.095, -0.2);
      this.torso.add(node);
    }

    // Swept aerodynamic twin shoulder thruster fins (anchors for electric ribbons)
    const finGeo = new ConeGeometry(0.065, 0.44, 4);
    const finL = new Mesh(finGeo, this.emissiveMat);
    finL.position.set(-0.26, 0.5, -0.18);
    finL.rotation.x = -1.18;
    finL.rotation.z = 0.28;
    this.torso.add(finL);
    this.leftRibbonAnchor = new Object3D();
    this.leftRibbonAnchor.position.set(-0.29, 0.48, -0.28);
    this.torso.add(this.leftRibbonAnchor);

    const finR = new Mesh(finGeo, this.emissiveMat);
    finR.position.set(0.26, 0.5, -0.18);
    finR.rotation.x = -1.18;
    finR.rotation.z = -0.28;
    this.torso.add(finR);
    this.rightRibbonAnchor = new Object3D();
    this.rightRibbonAnchor.position.set(0.29, 0.48, -0.28);
    this.torso.add(this.rightRibbonAnchor);

    // Head + Aerodynamic Obsidian Speedster Helmet + Electric-Blue LED Visor + Lightning Ear-Wings
    this.head = new Group();
    this.head.position.set(0, 0.62, 0.02);
    this.torso.add(this.head);

    const skull = new Mesh(new BoxGeometry(0.27, 0.29, 0.33), this.suitMat);
    skull.position.y = 0.145;
    skull.castShadow = !ghost;
    this._attachInkHull(skull, 0.032);
    this.head.add(skull);

    // Wrap-around glowing electric-blue chevron visor
    const visor = new Mesh(new BoxGeometry(0.295, 0.095, 0.21), this.emissiveMat);
    visor.position.set(0, 0.165, 0.09);
    this.head.add(visor);

    // Cobalt aerodynamic crown ridge + glowing rear helmet fin
    const crest = new Mesh(new BoxGeometry(0.075, 0.09, 0.36), this.plateMat);
    crest.position.set(0, 0.295, -0.02);
    this.head.add(crest);

    const crownGlow = new Mesh(new BoxGeometry(0.032, 0.04, 0.32), this.emissiveMat);
    crownGlow.position.set(0, 0.335, -0.03);
    this.head.add(crownGlow);

    // Iconic swept electric-blue lightning ear-wings on both sides of helmet
    const wingGeo = new ConeGeometry(0.038, 0.24, 4);
    const wingL = new Mesh(wingGeo, this.emissiveMat);
    wingL.position.set(-0.165, 0.18, -0.06);
    wingL.rotation.x = -1.25;
    wingL.rotation.z = 0.42;
    this.head.add(wingL);

    const wingR = new Mesh(wingGeo, this.emissiveMat);
    wingR.position.set(0.165, 0.18, -0.06);
    wingR.rotation.x = -1.25;
    wingR.rotation.z = -0.42;
    this.head.add(wingR);

    // Arms (obsidian upper + cobalt-armored forearm gauntlets with electric conduit cuffs)
    this.leftArm = this._createLimb(0.125, 0.33, 0.115, 0.32, true);
    this.leftArm.pivot.position.set(-0.31, 0.48, 0);
    this.torso.add(this.leftArm.pivot);

    this.rightArm = this._createLimb(0.125, 0.33, 0.115, 0.32, true);
    this.rightArm.pivot.position.set(0.31, 0.48, 0);
    this.torso.add(this.rightArm.pivot);

    // Legs (obsidian thigh + armored knee cap + cobalt shin guard + kinetic thruster boots)
    this.leftLeg = this._createLimb(0.155, 0.44, 0.135, 0.47, false);
    this.leftLeg.pivot.position.set(-0.135, -0.02, 0);
    this.pelvis.add(this.leftLeg.pivot);
    this.leftFootRibbonAnchor = new Object3D();
    this.leftFootRibbonAnchor.position.set(0, -0.43, -0.1);
    this.leftLeg.knee.add(this.leftFootRibbonAnchor);

    this.rightLeg = this._createLimb(0.155, 0.44, 0.135, 0.47, false);
    this.rightLeg.pivot.position.set(0.135, -0.02, 0);
    this.pelvis.add(this.rightLeg.pivot);
    this.rightFootRibbonAnchor = new Object3D();
    this.rightFootRibbonAnchor.position.set(0, -0.43, -0.1);
    this.rightLeg.knee.add(this.rightFootRibbonAnchor);

    // Crisp electric-blue ground-contact kinetic ring right under boots (edge-precision legibility)
    if (!ghost) {
      const ringGeo = new RingGeometry(0.27, 0.38, 24);
      ringGeo.rotateX(-Math.PI / 2);
      this.contactRingMat = new MeshBasicMaterial({
        color: finalAccent,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      this.contactRing = new Mesh(ringGeo, this.contactRingMat);
      this.contactRing.position.y = 0.03;
      this.root.add(this.contactRing);
    }

    this._tmpColor = new Color();
    this._pulsePhase = 0;
  }

  _attachInkHull(mesh, inflate = 0.03) {
    if (!this.inkOutlineMat || !mesh?.geometry?.parameters) return;
    const { width, height, depth } = mesh.geometry.parameters;
    if (!width || !height || !depth) return;
    const sx = (width + inflate) / width;
    const sy = (height + inflate) / height;
    const sz = (depth + inflate) / depth;
    const hull = new Mesh(mesh.geometry, this.inkOutlineMat);
    hull.scale.set(sx, sy, sz);
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.userData.isSharedOutline = true;
    mesh.add(hull);
  }

  _createLimb(upperW, upperL, lowerW, lowerL, isArm) {
    const pivot = new Group();
    const upper = new Mesh(
      new BoxGeometry(upperW, upperL, upperW),
      isArm ? this.darkMat : this.suitMat
    );
    upper.position.y = -upperL * 0.5;
    upper.castShadow = !this.isGhost;
    this._attachInkHull(upper, 0.026);
    pivot.add(upper);

    // Cobalt-blue lateral armor strip along thigh/bicep
    const upperStrip = new Mesh(
      new BoxGeometry(upperW * 1.12, upperL * 0.58, upperW * 0.45),
      this.plateMat
    );
    upperStrip.position.set(0, -upperL * 0.52, isArm ? 0 : 0.03);
    pivot.add(upperStrip);

    const knee = new Group();
    knee.position.y = -upperL;
    pivot.add(knee);

    // Sculpted knee / elbow armor cap
    const jointCap = new Mesh(
      new CylinderGeometry(lowerW * 0.58, lowerW * 0.58, lowerW * 0.9, 6),
      this.plateMat
    );
    jointCap.rotation.z = Math.PI * 0.5;
    jointCap.position.set(0, -0.02, 0.04);
    knee.add(jointCap);

    const lower = new Mesh(
      new BoxGeometry(lowerW, lowerL, lowerW),
      isArm ? this.suitMat : this.darkMat
    );
    lower.position.y = -lowerL * 0.5;
    lower.castShadow = !this.isGhost;
    this._attachInkHull(lower, 0.026);
    knee.add(lower);

    // Metallic cobalt shin guard / forearm gauntlet plate
    const guard = new Mesh(
      new BoxGeometry(lowerW * 1.14, lowerL * 0.55, lowerW * 0.55),
      this.plateMat
    );
    guard.position.set(0, -lowerL * 0.44, isArm ? -0.02 : 0.045);
    knee.add(guard);

    // Glowing electric-blue gauntlet ring / kinetic thruster boot sole + heel jet
    const accent = new Mesh(
      new BoxGeometry(lowerW * 1.2, 0.095, lowerW * (isArm ? 1.2 : 1.85)),
      this.emissiveMat
    );
    accent.position.set(0, -lowerL + 0.05, isArm ? 0 : 0.045);
    knee.add(accent);

    if (!isArm) {
      const heelJet = new Mesh(new BoxGeometry(lowerW * 0.72, 0.08, 0.09), this.emissiveMat);
      heelJet.position.set(0, -lowerL + 0.12, -lowerW * 0.62);
      knee.add(heelJet);
    }

    return { pivot, knee };
  }

  setTierColor(tier, activeSpd = 0, isBoosting = false, phaseActive = false, extraGlow = 0) {
    const hex = this.customAccent ?? (TIER_COLORS[tier] ?? TIER_COLORS.CRUISE);
    this._tmpColor.setHex(hex);
    this.emissiveMat.color.copy(this._tmpColor);
    this.emissiveMat.emissive.copy(this._tmpColor);
    const boostAdd = isBoosting ? 0.55 : 0;
    const phaseAdd = phaseActive ? 1.25 : 0;
    this.emissiveMat.emissiveIntensity =
      (tier === VELOCITY_TIERS.HYPER
        ? 3.6
        : tier === VELOCITY_TIERS.SUPERSONIC
        ? 3.0
        : tier === VELOCITY_TIERS.OVERDRIVE
        ? 2.6
        : 2.2) +
      boostAdd +
      phaseAdd +
      extraGlow;
    if (!this.isGhost && !this.customAccent) {
      // Shift cobalt armor plates subtly brighter electric blue at high tiers or during charge/siphon
      this.plateMat.emissiveIntensity =
        0.28 + Math.min(0.65, activeSpd * 0.007) + (isBoosting ? 0.2 : 0) + extraGlow * 0.35;
    }
    if (this.heroLight) {
      this._pulsePhase += 0.18;
      const crackle = activeSpd > 18 || extraGlow > 0.2 ? 0.92 + 0.14 * Math.sin(this._pulsePhase * 2.7) : 1.0;
      this.heroLight.color.copy(this._tmpColor);
      this.heroLight.intensity =
        (1.65 + Math.min(2.1, activeSpd * 0.028) + (isBoosting ? 0.75 : 0) + (phaseActive ? 1.4 : 0) + extraGlow * 1.1) * crackle;
      this.heroLight.distance = 20 + Math.min(12, activeSpd * 0.14) + (phaseActive ? 8 : 0) + extraGlow * 4;
    }
    if (this.contactRingMat) {
      this.contactRingMat.color.copy(this._tmpColor);
    }
  }

  updateFromController(ctrl) {
    this.root.position.set(ctrl.pos.x, ctrl.pos.y, ctrl.pos.z);
    this.root.rotation.y = ctrl.yaw;

    const spd = ctrl.isWallClimbing ? ctrl.speed : ctrl.horizontalSpeed;
    const chargeGlow = ctrl.isChargingLaunch ? 1.2 + (ctrl.launchCharge || 0) * 2.2 : 0;
    const siphonGlow = (ctrl.siphonGlowTimer || 0) > 0 ? (ctrl.siphonGlowTimer / 0.42) * 1.4 : 0;
    const trickGlow = (ctrl.airTrickTimer || 0) > 0 ? 1.1 : 0;
    this.setTierColor(ctrl.tier, spd, ctrl.isBoosting, (ctrl.phaseTimer || 0) > 0, chargeGlow + siphonGlow + trickGlow);

    // Foot-anchored squash-and-stretch (scales from y = 0 so feet never detach from surface)
    const sq = ctrl.landingSquash;
    const sy = Math.max(0.68, Math.min(1.26, 1 - sq));
    const sxz = 1 + sq * 0.5;
    this.bodyPivot.scale.set(sxz, sy, sxz);

    // Smooth 90-degree vertical pitch when running straight up skyscrapers!
    const targetWallPitch = ctrl.isWallClimbing ? -Math.PI * 0.5 : 0;
    this._wallPitch = (this._wallPitch ?? 0) + (targetWallPitch - (this._wallPitch ?? 0)) * 0.28;

    // Expressive Mid-Air Trick body rotations (zero effect on physics trajectory!)
    let trickPitch = 0;
    let trickYaw = 0;
    let trickRoll = 0;
    let trickLiftY = 0;
    if ((ctrl.airTrickTimer || 0) > 0 && ctrl.airTrickType) {
      const p = ctrl.airTrickSpin || 0;
      const ease = p * p * (3 - 2 * p);
      if (ctrl.airTrickType === 1) {
        // 360° Corkscrew axial spin
        trickYaw = ease * Math.PI * 2;
        trickRoll = Math.sin(p * Math.PI) * 0.42;
      } else if (ctrl.airTrickType === 2) {
        // Tucked Lightning Frontflip
        trickPitch = ease * Math.PI * 2;
        trickLiftY = Math.sin(p * Math.PI) * 0.42;
      } else if (ctrl.airTrickType === 3) {
        // Heroic Speed-Force Dive Pose
        trickPitch = Math.sin(p * Math.PI) * 0.48;
        trickRoll = Math.sin(p * Math.PI * 2) * 0.28;
      }
    }

    this.bodyPivot.rotation.x = this._wallPitch + trickPitch;
    this.bodyPivot.rotation.y = trickYaw;
    // Shift pivot slightly away from wall face during 90° climb so boots plant flush on facade
    this.bodyPivot.position.z = ctrl.isWallClimbing ? 0.35 : 0;
    this.bodyPivot.position.y = (ctrl.isWallClimbing ? 0.85 : 0) + trickLiftY;
    // Subtle kinetic tremble while coiling Crouch-Charge Launch
    if (ctrl.isChargingLaunch) {
      const vib = 0.015 + (ctrl.launchCharge || 0) * 0.04;
      this.bodyPivot.position.x = (Math.random() - 0.5) * vib;
    } else {
      this.bodyPivot.position.x = 0;
    }

    // Smooth turn banking & expressive lateral wall-run tilt
    let targetRoll = ctrl.bankAngle;
    if (ctrl.isWallRunning && ctrl.wallNormal) {
      const rightX = Math.cos(ctrl.yaw);
      const rightZ = -Math.sin(ctrl.yaw);
      const side = ctrl.wallNormal.x * rightX + ctrl.wallNormal.z * rightZ;
      targetRoll = side > 0 ? -0.54 : 0.54;
    }
    this._smoothRoll = (this._smoothRoll ?? 0) + (targetRoll - (this._smoothRoll ?? 0)) * 0.24;
    this.bodyPivot.rotation.z = this._smoothRoll + trickRoll;

    const phase = ctrl.stridePhase;
    let customArmZ = false;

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
    } else if (ctrl.isChargingLaunch) {
      // Iconic coiled Flash starting-block lightning charge crouch!
      const ch = ctrl.launchCharge || 0;
      this.pelvis.position.y = 0.56 - ch * 0.1;
      this.torso.rotation.x = 0.86 + ch * 0.18;
      this.head.rotation.x = -0.78;
      this.leftLeg.pivot.rotation.x = -1.35;
      this.leftLeg.knee.rotation.x = 1.75;
      this.rightLeg.pivot.rotation.x = 0.55;
      this.rightLeg.knee.rotation.x = 1.25;
      this.leftArm.pivot.rotation.x = 1.15 + ch * 0.35;
      this.leftArm.knee.rotation.x = -0.45;
      this.rightArm.pivot.rotation.x = -0.95;
      this.rightArm.knee.rotation.x = -0.25;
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
      // Low aerodynamic slide pose (extra aggressive lean on Mantle-to-Slide!)
      const mSlide = (ctrl.mantleSlideTimer || 0) > 0;
      this.pelvis.position.y = mSlide ? 0.41 : 0.46;
      this.torso.rotation.x = mSlide ? -0.7 : -0.58;
      this.head.rotation.x = mSlide ? 0.52 : 0.42;
      this.leftLeg.pivot.rotation.x = -1.25;
      this.leftLeg.knee.rotation.x = 0.25;
      this.rightLeg.pivot.rotation.x = 0.48;
      this.rightLeg.knee.rotation.x = 1.2;
      this.leftArm.pivot.rotation.x = mSlide ? -0.85 : 0.7;
      this.leftArm.knee.rotation.x = -0.45;
      this.rightArm.pivot.rotation.x = -0.45;
      this.rightArm.knee.rotation.x = -0.6;
    } else if (ctrl.isGrinding) {
      // Balanced crouched electric rail-grind stance!
      customArmZ = true;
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
    } else if ((ctrl.airTrickTimer || 0) > 0 && ctrl.airTrickType) {
      // Expressive mid-air trick limb poses!
      customArmZ = true;
      if (ctrl.airTrickType === 2) {
        // Tight tucked frontflip ball
        this.pelvis.position.y = 0.86;
        this.torso.rotation.x = 0.65;
        this.head.rotation.x = 0.35;
        this.leftLeg.pivot.rotation.x = -1.65;
        this.leftLeg.knee.rotation.x = 2.0;
        this.rightLeg.pivot.rotation.x = -1.65;
        this.rightLeg.knee.rotation.x = 2.0;
        this.leftArm.pivot.rotation.x = -1.1;
        this.leftArm.pivot.rotation.z = -0.18;
        this.leftArm.knee.rotation.x = -1.1;
        this.rightArm.pivot.rotation.x = -1.1;
        this.rightArm.pivot.rotation.z = 0.18;
        this.rightArm.knee.rotation.x = -1.1;
      } else {
        // Corkscrew / Heroic Speed-Force flared arms!
        this.pelvis.position.y = 0.96;
        this.torso.rotation.x = 0.28;
        this.head.rotation.x = -0.22;
        this.leftLeg.pivot.rotation.x = -0.65;
        this.leftLeg.knee.rotation.x = 1.15;
        this.rightLeg.pivot.rotation.x = 0.45;
        this.rightLeg.knee.rotation.x = 0.35;
        this.leftArm.pivot.rotation.x = -0.25;
        this.leftArm.pivot.rotation.z = -1.15;
        this.leftArm.knee.rotation.x = -0.35;
        this.rightArm.pivot.rotation.x = -0.25;
        this.rightArm.pivot.rotation.z = 1.15;
        this.rightArm.knee.rotation.x = -0.35;
      }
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

    if (!customArmZ) {
      this.leftArm.pivot.rotation.z = 0;
      this.rightArm.pivot.rotation.z = 0;
    }

    if (this.contactRing) {
      this.contactRing.visible = (ctrl.isGrounded || ctrl.isGrinding) && !ctrl.isWallClimbing;
      const chargeScale = ctrl.isChargingLaunch ? 1 + (ctrl.launchCharge || 0) * 1.45 : 1;
      this.contactRing.scale.setScalar(chargeScale);
      this.contactRingMat.opacity = ctrl.isGrounded || ctrl.isGrinding ? 0.78 : 0.0;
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
      if (obj.isMesh && obj.geometry && !obj.userData?.isSharedOutline) obj.geometry.dispose();
    });
    this.suitMat.dispose();
    this.darkMat.dispose();
    this.plateMat.dispose();
    this.emissiveMat.dispose();
    if (this.inkOutlineMat) this.inkOutlineMat.dispose();
    if (this.contactRingMat) this.contactRingMat.dispose();
  }
}
