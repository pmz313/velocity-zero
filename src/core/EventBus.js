/**
 * Scoped cross-cutting EventBus.
 * Reserved strictly for coarse cross-cutting domain signals (checkpoints, audio stingers,
 * dispatches, destruction tiers, course finish, fatal error notifications).
 * High-frequency HUD/entity telemetry uses direct dirty-flagged observers instead.
 */
export class EventBus {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
  }

  /**
   * @param {string} eventName
   * @param {Function} handler
   * @returns {() => void} unsubscribe callback
   */
  on(eventName, handler) {
    if (!this._listeners.has(eventName)) {
      this._listeners.set(eventName, new Set());
    }
    const set = this._listeners.get(eventName);
    set.add(handler);
    return () => {
      set.delete(handler);
      if (set.size === 0) this._listeners.delete(eventName);
    };
  }

  /**
   * @param {string} eventName
   * @param {any} payload
   */
  emit(eventName, payload) {
    const set = this._listeners.get(eventName);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[EventBus] listener error on "${eventName}":`, err);
      }
    }
  }

  clear() {
    this._listeners.clear();
  }
}
