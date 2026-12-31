import {
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';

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
    this.root = new Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.staticWireframes = new Group();
    this.root.add(this.staticWireframes);
    this._staticDisposables = [];

    // Ground raycast line & hit marker sphere
    const rayGeo = new BufferGeometry().setFromPoints([
      new Vector3(0, 0, 0),
      new Vector3(0, -1, 0),
    ]);
    this.rayMat = new LineBasicMaterial({ color: 0x22c55e });
    this.groundRayLine = new Line(rayGeo, this.rayMat);
    this.root.add(this.groundRayLine);

    this.hitSphereGeo = new SphereGeometry(0.18, 8, 8);
    this.hitSphereMat = new MeshBasicMaterial({ color: 0x22c55e, wireframe: true });
    this.hitSphere = new Mesh(this.hitSphereGeo, this.hitSphereMat);
    this.root.add(this.hitSphere);

    // Camera pullback ray line
    const camRayGeo = new BufferGeometry().setFromPoints([
      new Vector3(0, 0, 0),
      new Vector3(0, 0, 1),
    ]);
    this.camRayMat = new LineBasicMaterial({ color: 0xfacc15 });
    this.camRayLine = new Line(camRayGeo, this.camRayMat);
    this.root.add(this.camRayLine);

    // Sandbox Route Marker (visible even when Debug Gizmos are off!)
    this.routeMarkerGroup = new Group();
    this.routeMarkerGroup.visible = false;
    const pillarGeo = new CylinderGeometry(0.16, 0.16, 8, 8);
    const pillarMat = new MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 });
    const pillar = new Mesh(pillarGeo, pillarMat);
    pillar.position.y = 4;
    const baseGeo = new RingGeometry(0.65, 0.9, 20);
    baseGeo.rotateX(-Math.PI / 2);
    const baseMesh = new Mesh(baseGeo, pillarMat);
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

    const pushBoxEdges = (arr, x0, x1, y0, y1, z0, z1) => {
      // Bottom 4 edges
      arr.push(x0, y0, z0, x1, y0, z0, x1, y0, z0, x1, y0, z1, x1, y0, z1, x0, y0, z1, x0, y0, z1, x0, y0, z0);
      // Top 4 edges
      arr.push(x0, y1, z0, x1, y1, z0, x1, y1, z0, x1, y1, z1, x1, y1, z1, x0, y1, z1, x0, y1, z1, x0, y1, z0);
      // Vertical 4 edges
      arr.push(x0, y0, z0, x0, y1, z0, x1, y0, z0, x1, y1, z0, x1, y0, z1, x1, y1, z1, x0, y0, z1, x0, y1, z1);
    };

    const addBatchedLines = (verts, color, opacity) => {
      if (verts.length === 0) return;
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(verts, 3));
      const mat = new LineBasicMaterial({ color, transparent: true, opacity });
      const seg = new LineSegments(geo, mat);
      seg.frustumCulled = false;
      this.staticWireframes.add(seg);
      this._staticDisposables.push(geo, mat);
    };

    const solidVerts = [];
    for (const b of this.physics.solids) {
      pushBoxEdges(solidVerts, b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ);
    }
    addBatchedLines(solidVerts, 0x38bdf8, 0.5);

    const rampVerts = [];
    for (const r of this.physics.ramps) {
      const h = Math.max(0.2, r.topY - r.baseY);
      pushBoxEdges(rampVerts, r.minX, r.maxX, r.baseY, r.baseY + h, r.minZ, r.maxZ);
    }
    addBatchedLines(rampVerts, 0xf97316, 0.7);

    const trigVerts = [];
    for (const t of this.physics.triggers) {
      pushBoxEdges(trigVerts, t.x - t.rx, t.x + t.rx, t.y - t.ry, t.y + t.ry, t.z - t.rz, t.z + t.rz);
    }
    addBatchedLines(trigVerts, 0xa855f7, 0.75);

    const propVerts = [];
    for (const pc of this.physics.propColliders) {
      if (!pc.active) continue;
      pushBoxEdges(propVerts, pc.minX, pc.maxX, pc.minY, pc.maxY, pc.minZ, pc.maxZ);
    }
    addBatchedLines(propVerts, 0xfacc15, 0.85);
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
