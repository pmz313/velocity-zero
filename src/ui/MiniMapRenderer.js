import { GRAND_LAKE_BOUNDS, CELL_PITCH } from '../world/CitySeedMath.js';
import { VELOCITY_TIERS } from '../sim/SpeedsterController.js';

const TIER_HEX = {
  [VELOCITY_TIERS.CRUISE]: '#00e5ff',
  [VELOCITY_TIERS.OVERDRIVE]: '#ffb703',
  [VELOCITY_TIERS.SUPERSONIC]: '#ff2e97',
  [VELOCITY_TIERS.HYPER]: '#ffffff',
};

/**
 * Throttled (~30 Hz) rotating heading-up Mini-Map / Radar renderer for the HUD.
 * Displays Grand Solar Lake, Suspension Bridge, city avenue grid, sequential checkpoints,
 * Finish Gate, AI Rivals, saved Replay Ghost, and active Dispatches.
 */
export class MiniMapRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this._accum = 0;
    this.rangeMeters = 240;
  }

  render(dt, state) {
    if (!this.canvas || !this.ctx) return;
    this._accum += dt;
    if (this._accum < 0.033) return;
    this._accum = 0;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const rad = Math.min(cx, cy) - 3;
    const scale = rad / this.rangeMeters;

    const { controller, world, raceSystem, ghostSample, crowds, simConfig, timeSec } = state;
    const px = controller.pos.x;
    const pz = controller.pos.z;
    const camYaw = controller.cameraYaw;
    const cosA = Math.cos(camYaw);
    const sinA = Math.sin(camYaw);

    // Map world delta (dx, dz) into camera-heading-up radar coordinates
    const toMap = (wx, wz) => {
      const dx = wx - px;
      const dz = wz - pz;
      // Camera forward is (-sin(camYaw), -cos(camYaw)); right is (cos(camYaw), -sin(camYaw))
      const rx = dx * cosA - dz * sinA;
      const ry = dx * sinA + dz * cosA;
      return {
        x: cx + rx * scale,
        y: cy + ry * scale,
      };
    };

    ctx.clearRect(0, 0, w, h);

    // Clip to circular radar dish
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.clip();

    // Dark translucent radar backdrop
    const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    bg.addColorStop(0, 'rgba(14, 24, 42, 0.86)');
    bg.addColorStop(1, 'rgba(6, 11, 22, 0.94)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle concentric range rings
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 0.48, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle city avenue grid lines aligned to CELL_PITCH
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    const cellMinX = Math.floor((px - this.rangeMeters) / CELL_PITCH) * CELL_PITCH;
    const cellMaxX = px + this.rangeMeters;
    const cellMinZ = Math.floor((pz - this.rangeMeters) / CELL_PITCH) * CELL_PITCH;
    const cellMaxZ = pz + this.rangeMeters;

    ctx.beginPath();
    for (let gx = cellMinX; gx <= cellMaxX; gx += CELL_PITCH) {
      const a = toMap(gx, pz - this.rangeMeters * 1.4);
      const b = toMap(gx, pz + this.rangeMeters * 1.4);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    for (let gz = cellMinZ; gz <= cellMaxZ; gz += CELL_PITCH) {
      const a = toMap(px - this.rangeMeters * 1.4, gz);
      const b = toMap(px + this.rangeMeters * 1.4, gz);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // Grand Solar Lake polygon
    const lb = GRAND_LAKE_BOUNDS;
    const l1 = toMap(lb.waterMinX, lb.waterMinZ);
    const l2 = toMap(lb.waterMaxX, lb.waterMinZ);
    const l3 = toMap(lb.waterMaxX, lb.waterMaxZ);
    const l4 = toMap(lb.waterMinX, lb.waterMaxZ);
    ctx.fillStyle = 'rgba(14, 165, 233, 0.32)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(l1.x, l1.y);
    ctx.lineTo(l2.x, l2.y);
    ctx.lineTo(l3.x, l3.y);
    ctx.lineTo(l4.x, l4.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Grand Solar Suspension Bridge span
    const bSouth = toMap(0, -42);
    const bNorth = toMap(0, -306);
    ctx.strokeStyle = 'rgba(255, 183, 3, 0.72)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bSouth.x, bSouth.y);
    ctx.lineTo(bNorth.x, bNorth.y);
    ctx.stroke();

    const py = controller.pos.y;
    const drawElevationChevron = (mx, my, targetY, color) => {
      if (typeof targetY !== 'number') return;
      const dy = targetY - py;
      if (Math.abs(dy) < 4) return;
      const up = dy > 0;
      const ox = mx + 6.5;
      const oy = my + (up ? -2.5 : 2.5);
      ctx.beginPath();
      if (up) {
        ctx.moveTo(ox, oy - 3);
        ctx.lineTo(ox + 2.6, oy + 1.5);
        ctx.lineTo(ox - 2.6, oy + 1.5);
      } else {
        ctx.moveTo(ox, oy + 3);
        ctx.lineTo(ox + 2.6, oy - 1.5);
        ctx.lineTo(ox - 2.6, oy - 1.5);
      }
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };

    // Circuit path & sequential gates in Ranked or Race mode
    const isCircuitMode = simConfig.mode === 'ranked' || simConfig.mode === 'race';
    if (isCircuitMode && world?.checkpoints) {
      const passedCount = controller.getPassedCheckpointCount();
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 6.5);

      // Draw faint circuit route line
      if (raceSystem?.path?.points?.length > 1) {
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const pts = raceSystem.path.points;
        for (let i = 0; i < pts.length; i++) {
          const m = toMap(pts[i].x, pts[i].z);
          if (i === 0) ctx.moveTo(m.x, m.y);
          else ctx.lineTo(m.x, m.y);
        }
        ctx.stroke();
      }

      // Checkpoints
      for (let i = 0; i < world.checkpoints.length; i++) {
        const cp = world.checkpoints[i];
        const m = this._clampToEdge(toMap(cp.x, cp.z), cx, cy, rad - 7);
        const passed = i < passedCount;
        const isNext = i === passedCount;
        ctx.beginPath();
        ctx.arc(m.x, m.y, isNext ? 4.2 + pulse * 1.4 : 3.0, 0, Math.PI * 2);
        ctx.fillStyle = passed ? '#22c55e' : isNext ? '#00e5ff' : 'rgba(148, 163, 184, 0.55)';
        ctx.fill();
        if (isNext) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          drawElevationChevron(m.x, m.y, cp.y ?? 0, '#00e5ff');
        }
      }

      // Finish Gate diamond
      if (world.finish) {
        const fm = this._clampToEdge(toMap(world.finish.x, world.finish.z), cx, cy, rad - 7);
        const ready = passedCount >= world.checkpoints.length;
        ctx.save();
        ctx.translate(fm.x, fm.y);
        ctx.rotate(Math.PI * 0.25);
        const sz = ready ? 4.8 + pulse * 1.2 : 3.4;
        ctx.fillStyle = ready ? '#ffb703' : 'rgba(255, 183, 3, 0.45)';
        ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
        if (ready) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
        }
        ctx.restore();
        if (ready) drawElevationChevron(fm.x, fm.y, world.finish.y ?? 0, '#ffb703');
      }
    }

    // Active Dispatches (Free Roam / Sandbox)
    if (crowds && !crowds.bypassDispatches && Array.isArray(crowds.dispatches)) {
      for (let i = 0; i < crowds.dispatches.length; i++) {
        const d = crowds.dispatches[i];
        if (d.resolved) continue;
        const m = toMap(d.x, d.z);
        if (Math.hypot(m.x - cx, m.y - cy) > rad - 4) continue;
        const hex = `#${(d.colorHex ?? 0x22c55e).toString(16).padStart(6, '0')}`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = hex;
        ctx.fill();
        drawElevationChevron(m.x, m.y, d.y ?? 0, hex);
      }
    }

    // Active Free-Roam Rogue Speedster Boss blip (pulsing crimson diamond!)
    if (state.rogue) {
      const rm = this._clampToEdge(toMap(state.rogue.pos.x, state.rogue.pos.z), cx, cy, rad - 7);
      const pulse = 0.5 + 0.5 * Math.sin((timeSec || 0) * 10);
      ctx.save();
      ctx.translate(rm.x, rm.y);
      ctx.rotate(Math.PI * 0.25);
      const sz = 5.4 + pulse * 1.8;
      ctx.fillStyle = '#ff2e55';
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.restore();
      drawElevationChevron(rm.x, rm.y, state.rogue.pos.y ?? 0, '#ff2e55');
    }

    // Replay Ghost marker
    if (ghostSample && !ghostSample.done) {
      const gm = this._clampToEdge(toMap(ghostSample.x, ghostSample.z), cx, cy, rad - 6);
      ctx.beginPath();
      ctx.arc(gm.x, gm.y, 3.2, 0, Math.PI * 2);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // AI Rivals in Race mode
    if (raceSystem?.active && raceSystem.rivals.length > 0) {
      for (const r of raceSystem.rivals) {
        const rm = this._clampToEdge(toMap(r.pos.x, r.pos.z), cx, cy, rad - 6);
        const relAng = -(r.yaw - camYaw);
        ctx.save();
        ctx.translate(rm.x, rm.y);
        ctx.rotate(relAng);
        ctx.fillStyle = r.hex || '#ff3b5c';
        ctx.beginPath();
        ctx.moveTo(0, -4.5);
        ctx.lineTo(3.4, 3.6);
        ctx.lineTo(0, 1.8);
        ctx.lineTo(-3.4, 3.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Centered Player Chevron (points along runner yaw relative to camera)
    const playerRelAng = -(controller.yaw - camYaw) + Math.PI;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(playerRelAng);
    ctx.fillStyle = TIER_HEX[controller.tier] || '#00e5ff';
    ctx.strokeStyle = '#070c17';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -6.2);
    ctx.lineTo(4.6, 5.2);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.6, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Crisp Comic-Book Outer Radar Bezel & Bold Yellow North Pip
    ctx.strokeStyle = raceSystem?.isDrafting ? '#ffd60a' : '#00e5ff';
    ctx.lineWidth = raceSystem?.isDrafting ? 2.6 : 2.0;
    ctx.beginPath();
    ctx.arc(cx, cy, rad - 1, 0, Math.PI * 2);
    ctx.stroke();

    // North compass pip on rim (bold comic yellow on black ink backing)
    const nPos = toMap(px, pz - 100);
    const nAng = Math.atan2(nPos.y - cy, nPos.x - cx);
    const nx = cx + Math.cos(nAng) * (rad - 7);
    const ny = cy + Math.sin(nAng) * (rad - 7);
    ctx.beginPath();
    ctx.arc(nx, ny, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#05070e';
    ctx.fill();
    ctx.font = '900 8.5px "Impact", "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('N', nx, ny + 0.5);
  }

  _clampToEdge(pt, cx, cy, maxR) {
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const d = Math.hypot(dx, dy);
    if (d <= maxR || d < 1e-4) return pt;
    return { x: cx + (dx / d) * maxR, y: cy + (dy / d) * maxR };
  }
}
