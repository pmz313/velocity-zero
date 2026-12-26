import * as THREE from 'three';

/**
 * Toggleable Debug Gizmos & Route Marker visualizers.
 * Displays ground-raycast beam + contact sphere (strict zero-coyote-time telemetry),
 * wireframe collision AABBs, trigger volumes, camera pullback ray, and Sandbox route marker.
 */
export class DebugGizmos {
  constructor({ scene, physics }) {
    this.scene = scene;
    this.physics = physics;

    this.enabled = false;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.staticWireframes = new THREE.Group();
    this.root.add(this.staticWireframes);
    this._staticDisposables = [];

    // Ground raycast line & hit marker sphere
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -1, 0),
    ]);
    this.rayMat = new THREE.LineBasicMaterial({ color: 0x22c55e });
    this.groundRayLine = new THREE.Line(rayGeo, this.rayMat);
    this.root.add(this.groundRayLine);

    this.hitSphereGeo = new THREE.SphereGeometry(0.18, 8, 8);
    this.hitSphereMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, wireframe: true });
    this.hitSphere = new THREE.Mesh(this.hitSphereGeo, this.hitSphereMat);
    this.root.add(this.hitSphere);

    // Camera pullback ray line
    const camRayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 1),
    ]);
    this.camRayMat = new THREE.LineBasicMaterial({ color: 0xfacc15 });
    this.camRayLine = new THREE.Line(camRayGeo, this.camRayMat);
    this.root.add(this.camRayLine);

    // Sandbox Route Marker (visible even when Debug Gizmos are off!)
    this.routeMarkerGroup = new THREE.Group();
    this.routeMarkerGroup.visible = false;
    const pillarGeo = new THREE.CylinderGeometry(0.16, 0.16, 8, 8);
    const pillarMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 });
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 4;
    const baseGeo = new THREE.RingGeometry(0.65, 0.9, 20);
    baseGeo.rotateX(-Math.PI / 2);
    const baseMesh = new THREE.Mesh(baseGeo, pillarMat);
    baseMesh.position.y = 0.06;
    this.routeMarkerGroup.add(pillar, baseMesh);
    this.scene.add(this.routeMarkerGroup);
    this._routeDisposables = [pillarGeo, pillarMat, baseGeo];
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.root.visible = this.enabled;
    if (this.enabled) {
      this.rebuildStaticWireframes();
    }
  }

  rebuildStaticWireframes() {
    while (this.staticWireframes.children.length > 0) {
      this.staticWireframes.remove(this.staticWireframes.children[0]);
    }
    for (const d of this._staticDisposables) d.dispose();
    this._staticDisposables.length = 0;

    const solidMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 });
    const rampMat = new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.7 });
    const trigMat = new THREE.LineBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.75 });
    this._staticDisposables.push(solidMat, rampMat, trigMat);

    for (const b of this.physics.solids) {
      const boxGeo = new THREE.BoxGeometry(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
      const edges = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const seg = new THREE.LineSegments(edges, solidMat);
      seg.position.set((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5, (b.minZ + b.maxZ) * 0.5);
      this.staticWireframes.add(seg);
      this._staticDisposables.push(edges);
    }

    for (const r of this.physics.ramps) {
      const h = Math.max(0.2, r.topY - r.baseY);
      const boxGeo = new THREE.BoxGeometry(r.maxX - r.minX, h, r.maxZ - r.minZ);
      const edges = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const seg = new THREE.LineSegments(edges, rampMat);
      seg.position.set((r.minX + r.maxX) * 0.5, r.baseY + h * 0.5, (r.minZ + r.maxZ) * 0.5);
      this.staticWireframes.add(seg);
      this._staticDisposables.push(edges);
    }

    for (const t of this.physics.triggers) {
      const boxGeo = new THREE.BoxGeometry(t.rx * 2, t.ry * 2, t.rz * 2);
      const edges = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const seg = new THREE.LineSegments(edges, trigMat);
      seg.position.set(t.x, t.y, t.z);
      this.staticWireframes.add(seg);
      this._staticDisposables.push(edges);
    }

    const propMat = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85 });
    this._staticDisposables.push(propMat);
    for (const pc of this.physics.propColliders) {
      if (!pc.active) continue;
      const boxGeo = new THREE.BoxGeometry(pc.maxX - pc.minX, pc.maxY - pc.minY, pc.maxZ - pc.minZ);
      const edges = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const seg = new THREE.LineSegments(edges, propMat);
      seg.position.set((pc.minX + pc.maxX) * 0.5, (pc.minY + pc.maxY) * 0.5, (pc.minZ + pc.maxZ) * 0.5);
      this.staticWireframes.add(seg);
      this._staticDisposables.push(edges);
    }
  }

  setRouteMarker(marker) {
    if (!marker) {
      this.routeMarkerGroup.visible = false;
      return;
    }
    this.routeMarkerGroup.position.set(marker.x, marker.y, marker.z);
    this.routeMarkerGroup.visible = true;
  }

  update(controller, camOrigin, camActual) {
    if (!this.enabled) return;

    const grounded = controller.isGrounded;
    const color = grounded ? 0x22c55e : 0xef4444;
    this.rayMat.color.setHex(color);
    this.hitSphereMat.color.setHex(color);

    const startY = controller.pos.y + 0.35;
    const endY = controller.groundHit ? controller.groundHit.y : controller.pos.y - 2.2;
    const posAttr = this.groundRayLine.geometry.attributes.position;
    posAttr.setXYZ(0, controller.pos.x, startY, controller.pos.z);
    posAttr.setXYZ(1, controller.pos.x, endY, controller.pos.z);
    posAttr.needsUpdate = true;

    this.hitSphere.position.set(controller.pos.x, endY, controller.pos.z);

    if (camOrigin && camActual) {
      const camAttr = this.camRayLine.geometry.attributes.position;
      camAttr.setXYZ(0, camOrigin.x, camOrigin.y, camOrigin.z);
      camAttr.setXYZ(1, camActual.x, camActual.y, camActual.z);
      camAttr.needsUpdate = true;
    }
  }

  dispose() {
    for (const d of this._staticDisposables) d.dispose();
    for (const d of this._routeDisposables) d.dispose();
    this.groundRayLine.geometry.dispose();
    this.rayMat.dispose();
    this.hitSphereGeo.dispose();
    this.hitSphereMat.dispose();
    this.camRayLine.geometry.dispose();
    this.camRayMat.dispose();
    this.scene.remove(this.root);
    this.scene.remove(this.routeMarkerGroup);
  }
}
