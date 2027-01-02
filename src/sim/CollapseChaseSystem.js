/**
 * Pure decoupled simulation module for "OUTRUN THE COLLAPSE" (HASTE-inspired endless chase mode).
 * A colossal Speed Force Collapse Storm Wall advances steadily northward (-Z) through the infinite
 * procedural Voxel Metropolis. Players must chain Neon Speed-Orbs, Graded Landings, Wall-Runs,
 * and Overdrive Siphons to stay ahead of the wall as its velocity escalates with distance!
 */
export class CollapseChaseSystem {
  constructor({ eventBus }) {
    this.eventBus = eventBus;
    this.active = false;
    this.caught = false;
    this.startZ = 10;
    this.wallZ = 82;
    this.wallSpeed = 34;
    this.distanceMeters = 0;
    this.leadMeters = 72;
    this.dangerFactor = 0;
    this.elapsedSec = 0;
    this.orbsCollected = 0;
    this.perfectLandings = 0;
  }

  reset({ active = false, startZ = 10 } = {}) {
    this.active = Boolean(active);
    this.caught = false;
    this.startZ = startZ;
    this.wallZ = startZ + 72; // Starts 72m behind the runner (+Z is behind, -Z is forward!)
    this.wallSpeed = 34;
    this.distanceMeters = 0;
    this.leadMeters = 72;
    this.dangerFactor = 0;
    this.elapsedSec = 0;
    this.orbsCollected = 0;
    this.perfectLandings = 0;
  }

  step(dt, controller) {
    if (!this.active || this.caught) return null;

    // Wait to unleash the Collapse until the runner takes off or 2.5s elapse
    if (this.elapsedSec === 0 && controller.horizontalSpeed < 4) {
      this.leadMeters = Math.max(0, this.wallZ - controller.pos.z);
      this.dangerFactor = 0;
      return this.getSnapshot();
    }

    this.elapsedSec += dt;
    const dist = Math.max(0, this.startZ - controller.pos.z);
    if (dist > this.distanceMeters) this.distanceMeters = dist;

    // Escalating storm velocity: starts at 34 m/s (~122 km/h), climbs smoothly toward 76 m/s (~274 km/h)
    const baseWallSpeed = Math.min(76, 34 + Math.pow(this.distanceMeters / 100, 0.85) * 4.2 + this.elapsedSec * 0.22);
    const currentLead = this.wallZ - controller.pos.z;
    // Keep the Collapse dramatically visible on the skyline behind if the player rockets > 160m ahead
    const catchupBonus = currentLead > 160 ? Math.min(26, (currentLead - 160) * 0.35) : 0;
    this.wallSpeed = baseWallSpeed + catchupBonus;

    // Advance northward (-Z)
    this.wallZ -= this.wallSpeed * dt;
    this.leadMeters = this.wallZ - controller.pos.z;
    this.dangerFactor = Math.max(0, Math.min(1, 1 - (this.leadMeters - 6) / 56));

    if (this.leadMeters <= 0) {
      this.caught = true;
      this.leadMeters = 0;
      this.dangerFactor = 1;
      this.eventBus.emit('collapse:caught', {
        distanceMeters: Math.round(this.distanceMeters),
        elapsedSec: this.elapsedSec,
        orbsCollected: this.orbsCollected,
        perfectLandings: this.perfectLandings,
      });
    }

    return this.getSnapshot();
  }

  getSnapshot() {
    return {
      active: this.active,
      caught: this.caught,
      wallZ: this.wallZ,
      wallSpeed: this.wallSpeed,
      distanceMeters: Math.round(this.distanceMeters),
      leadMeters: Math.max(0, Math.round(this.leadMeters)),
      dangerFactor: this.dangerFactor,
    };
  }
}
