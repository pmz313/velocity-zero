/**
 * Unified Action Layer mapping Keyboard + Mouse (PointerLock/Drag) + Multi-Touch Virtual Controls
 * + Gamepad API to semantic actions.
 * Every touch control tracks its own active pointerId set so simultaneous combinations
 * (Stick + Boost + Jump, Stick + Slide + Camera Orbit, etc.) work with zero dropped inputs!
 */

export class InputManager {
  constructor({ canvas, hudRoot, storage, eventBus }) {
    this.canvas = canvas;
    this.hudRoot = hudRoot;
    this.storage = storage;
    this.eventBus = eventBus;

    this.keys = new Set();
    this.actionState = {
      moveX: 0,
      moveY: 0,
      camDeltaX: 0,
      camDeltaY: 0,
      jumpHeld: false,
      jumpJustPressed: false,
      boostHeld: false,
      slideHeld: false,
      dashJustPressed: false,
      focusHeld: false,
      actJustPressed: false,
    };

    // Multi-touch independent pointer tracking
    this._stickPointerId = null;
    this._stickCenter = { x: 0, y: 0 };
    this._stickRadius = 52;
    this._stickVec = { x: 0, y: 0 };

    this._orbitPointerId = null;
    this._orbitLast = { x: 0, y: 0 };

    this._padPointers = {
      jump: new Set(),
      boost: new Set(),
      slide: new Set(),
      dash: new Set(),
      focus: new Set(),
      act: new Set(),
    };

    this._mouseDragging = false;
    this._mouseDownButton = -1;
    this._mouseDownStart = { x: 0, y: 0 };
    this._mouseDragDist = 0;
    this._mouseLast = { x: 0, y: 0 };
    this.pointerLocked = false;
    this.isGameplayActive = false;
    this.isInSession = false;

    this._prevGamepadButtons = [];
    this._boundHandlers = {};

    this._bindEvents();
  }

  setInSession(inSession) {
    this.isInSession = Boolean(inSession);
  }

  setGameplayActive(active) {
    this.isGameplayActive = active;
    if (!active) {
      this.clearTransientInputs();
      if (document.pointerLockElement === this.canvas) {
        try {
          document.exitPointerLock();
        } catch {
          // ignore
        }
      }
    }
  }

  clearTransientInputs() {
    this.keys.clear();
    this._stickPointerId = null;
    this._stickVec.x = 0;
    this._stickVec.y = 0;
    this._orbitPointerId = null;
    this._mouseDragging = false;
    this._mouseDownButton = -1;
    this._mouseDragDist = 0;
    for (const set of Object.values(this._padPointers)) set.clear();
    document.querySelectorAll('.touch-pad.is-pressed').forEach((el) => el.classList.remove('is-pressed'));
    this.actionState.camDeltaX = 0;
    this.actionState.camDeltaY = 0;
    this.actionState.jumpJustPressed = false;
    this.actionState.dashJustPressed = false;
    this.actionState.focusHeld = false;
    this.actionState.actJustPressed = false;
    this._updateStickVisual(0, 0, 0);
  }

  _isUiHit(target) {
    if (!target || !(target instanceof Element)) return false;
    return Boolean(
      target.closest(
        'button, input, select, dialog, [data-hud-interactive="true"], .drawer-panel, .touch-pad, .virtual-stick, .hud-plate'
      )
    );
  }

  _bindEvents() {
    this._boundHandlers.onKeyDown = (e) => {
      const code = e.code;
      const key = (e.key || '').toLowerCase();
      const target = e.target;
      const isVisibleTarget = target instanceof HTMLElement && target.offsetParent !== null;
      const isTextField =
        isVisibleTarget &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') &&
        target.type !== 'checkbox' &&
        target.type !== 'range';
      const isSelect = isVisibleTarget && target.tagName === 'SELECT';

      if (code === 'Escape' || key === 'escape') {
        if (!e.repeat && (this.isInSession || this.isGameplayActive)) {
          e.preventDefault();
          e.stopPropagation();
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          this.eventBus.emit('ui:escapePressed');
        }
        return;
      }

      if (!isTextField && (code === 'KeyP' || key === 'p')) {
        if (!e.repeat && (this.isInSession || this.isGameplayActive)) {
          e.preventDefault();
          e.stopPropagation();
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          this.eventBus.emit('ui:togglePause');
        }
        return;
      }

      if (code === 'Backquote' || code === 'F3' || key === 'f3' || (!isTextField && key === '`')) {
        if (!e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          this.eventBus.emit('ui:toggleDebug');
        }
        return;
      }

      if (!isTextField && (code === 'KeyB' || key === 'b')) {
        if (!e.repeat && (this.isInSession || this.isGameplayActive)) {
          e.preventDefault();
          e.stopPropagation();
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          this.eventBus.emit('ui:toggleSandbox');
        }
        return;
      }

      if (isTextField || isSelect) {
        return;
      }

      if ((code === 'KeyH' || key === 'h') && !e.repeat && (this.isInSession || this.isGameplayActive)) {
        e.preventDefault();
        this.eventBus.emit('ui:toggleHudHidden');
        return;
      }

      if (!this.isGameplayActive) return;

      if ((code === 'KeyQ' || key === 'q') && !e.repeat) {
        e.preventDefault();
        this.eventBus.emit('camera:recenter');
        return;
      }

      if (code === 'KeyR' && !e.repeat) {
        e.preventDefault();
        this.eventBus.emit('game:restart');
        return;
      }

      if ((code === 'KeyG' || key === 'g') && !e.repeat) {
        e.preventDefault();
        this.eventBus.emit('sandbox:quickSpawn');
        return;
      }

      if (code === 'Space') {
        e.preventDefault();
        if (!this.keys.has(code)) {
          this.actionState.jumpJustPressed = true;
        }
      }

      if ((code === 'KeyE' || code === 'KeyC') && !this.keys.has(code)) {
        this.actionState.slideJustPressed = true;
      }

      if ((code === 'KeyX' || code === 'ControlLeft' || code === 'ControlRight') && !e.repeat) {
        e.preventDefault();
        this.actionState.dashJustPressed = true;
      }

      if (code === 'KeyV' || code === 'AltLeft' || code === 'AltRight') {
        e.preventDefault();
        if (!this.keys.has(code)) {
          this.actionState.focusJustPressed = true;
        }
      }

      if (code === 'KeyF' && !e.repeat) {
        e.preventDefault();
        this.actionState.actJustPressed = true;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault();
      }

      this.keys.add(code);
    };

    this._boundHandlers.onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._boundHandlers.onBlur = () => {
      this.clearTransientInputs();
    };

    this._boundHandlers.onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      this.eventBus.emit('input:pointerLock', { locked: this.pointerLocked });
    };

    this._boundHandlers.onMouseMove = (e) => {
      if (!this.isGameplayActive) return;
      const sens = (this.storage.state.settings.mouseSensitivity ?? 1.0) * 0.0028;
      if (this.pointerLocked) {
        this.actionState.camDeltaX += e.movementX * sens;
        this.actionState.camDeltaY += e.movementY * sens;
      } else if (this._mouseDragging) {
        const dx = e.clientX - this._mouseLast.x;
        const dy = e.clientY - this._mouseLast.y;
        this._mouseDragDist += Math.hypot(dx, dy);
        this._mouseLast.x = e.clientX;
        this._mouseLast.y = e.clientY;
        this.actionState.camDeltaX += dx * sens * 1.45;
        this.actionState.camDeltaY += dy * sens * 1.45;
      }
    };

    this._boundHandlers.onMouseDown = (e) => {
      if (!this.isGameplayActive) return;
      if (this._isUiHit(e.target)) return;
      if (document.activeElement instanceof HTMLElement && document.activeElement !== this.canvas) {
        document.activeElement.blur();
      }
      if (e.button === 1) {
        e.preventDefault();
        this.eventBus.emit('camera:recenter');
        return;
      }
      if (e.button === 0 || e.button === 2) {
        this._mouseDragging = true;
        this._mouseDownButton = e.button;
        this._mouseDragDist = 0;
        this._mouseDownStart.x = e.clientX;
        this._mouseDownStart.y = e.clientY;
        this._mouseLast.x = e.clientX;
        this._mouseLast.y = e.clientY;
      }
    };

    this._boundHandlers.onMouseUp = (e) => {
      // Only fire click-Act on a clean short left-click (never after dragging to orbit camera!)
      if (
        this.isGameplayActive &&
        this._mouseDragging &&
        this._mouseDownButton === 0 &&
        this._mouseDragDist < 6 &&
        !this._isUiHit(e.target)
      ) {
        this.actionState.actJustPressed = true;
      }
      this._mouseDragging = false;
      this._mouseDownButton = -1;
      this._mouseDragDist = 0;
    };

    this._boundHandlers.onCanvasDblClick = (e) => {
      if (!this.isGameplayActive || this._isUiHit(e.target)) return;
      if (!this.pointerLocked && this.canvas.requestPointerLock) {
        try {
          this.canvas.requestPointerLock();
        } catch {
          // drag orbit always works
        }
      }
    };

    // Multi-touch HUD-gated camera orbit on open canvas area
    this._boundHandlers.onCanvasPointerDown = (e) => {
      if (!this.isGameplayActive || e.pointerType === 'mouse') return;
      if (this._isUiHit(e.target)) return;
      if (this._orbitPointerId === null) {
        this._orbitPointerId = e.pointerId;
        this._orbitLast.x = e.clientX;
        this._orbitLast.y = e.clientY;
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    };

    this._boundHandlers.onCanvasPointerMove = (e) => {
      if (!this.isGameplayActive || e.pointerType === 'mouse') return;
      if (e.pointerId === this._orbitPointerId) {
        const sens = (this.storage.state.settings.mouseSensitivity ?? 1.0) * 0.0055;
        const dx = e.clientX - this._orbitLast.x;
        const dy = e.clientY - this._orbitLast.y;
        this._orbitLast.x = e.clientX;
        this._orbitLast.y = e.clientY;
        this.actionState.camDeltaX += dx * sens;
        this.actionState.camDeltaY += dy * sens;
      }
    };

    this._boundHandlers.onCanvasPointerUp = (e) => {
      if (e.pointerId === this._orbitPointerId) {
        this._orbitPointerId = null;
      }
    };

    document.addEventListener('keydown', this._boundHandlers.onKeyDown, { capture: true, passive: false });
    window.addEventListener('keyup', this._boundHandlers.onKeyUp);
    window.addEventListener('blur', this._boundHandlers.onBlur);
    document.addEventListener('pointerlockchange', this._boundHandlers.onPointerLockChange);
    window.addEventListener('mousemove', this._boundHandlers.onMouseMove);
    window.addEventListener('mousedown', this._boundHandlers.onMouseDown);
    window.addEventListener('mouseup', this._boundHandlers.onMouseUp);
    this.canvas.addEventListener('dblclick', this._boundHandlers.onCanvasDblClick);
    this.canvas.addEventListener('pointerdown', this._boundHandlers.onCanvasPointerDown);
    this.canvas.addEventListener('pointermove', this._boundHandlers.onCanvasPointerMove);
    this.canvas.addEventListener('pointerup', this._boundHandlers.onCanvasPointerUp);
    this.canvas.addEventListener('pointercancel', this._boundHandlers.onCanvasPointerUp);
    this.canvas.addEventListener('lostpointercapture', this._boundHandlers.onCanvasPointerUp);
  }

  /**
   * Wire up ergonomic multi-touch virtual joystick & thumb-arc action pads.
   */
  bindTouchControls({ stickBase, stickKnob, btnJump, btnBoost, btnSlide, btnDash, btnFocus, btnAct }) {
    this._stickBase = stickBase;
    this._stickKnob = stickKnob;

    if (stickBase) {
      stickBase.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const rect = stickBase.getBoundingClientRect();
        this._stickPointerId = e.pointerId;
        this._stickCenter.x = rect.left + rect.width * 0.5;
        this._stickCenter.y = rect.top + rect.height * 0.5;
        this._stickRadius = Math.max(40, rect.width * 0.4);
        stickBase.classList.add('is-active');
        try {
          stickBase.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this._updateStickFromPointer(e.clientX, e.clientY);
      });

      stickBase.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this._stickPointerId) return;
        e.stopPropagation();
        this._updateStickFromPointer(e.clientX, e.clientY);
      });

      const releaseStick = (e) => {
        if (e.pointerId !== this._stickPointerId) return;
        this._stickPointerId = null;
        this._stickVec.x = 0;
        this._stickVec.y = 0;
        stickBase.classList.remove('is-active');
        this._updateStickVisual(0, 0, 0);
      };
      stickBase.addEventListener('pointerup', releaseStick);
      stickBase.addEventListener('pointercancel', releaseStick);
      stickBase.addEventListener('lostpointercapture', releaseStick);
    }

    const bindPad = (el, keyName, onPressEdge) => {
      if (!el) return;
      const set = this._padPointers[keyName];

      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const wasEmpty = set.size === 0;
        set.add(e.pointerId);
        el.classList.add('is-pressed');
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        if (wasEmpty && onPressEdge) onPressEdge();
      });

      const release = (e) => {
        e.stopPropagation();
        set.delete(e.pointerId);
        if (set.size === 0) {
          el.classList.remove('is-pressed');
        }
      };

      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    };

    bindPad(btnJump, 'jump', () => {
      this.actionState.jumpJustPressed = true;
    });
    bindPad(btnBoost, 'boost', null);
    bindPad(btnSlide, 'slide', () => {
      this.actionState.slideJustPressed = true;
    });
    bindPad(btnDash, 'dash', () => {
      this.actionState.dashJustPressed = true;
    });
    bindPad(btnFocus, 'focus', () => {
      this.actionState.focusJustPressed = true;
    });
    bindPad(btnAct, 'act', () => {
      this.actionState.actJustPressed = true;
    });
  }

  _updateStickFromPointer(clientX, clientY) {
    const dx = clientX - this._stickCenter.x;
    const dy = clientY - this._stickCenter.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this._stickRadius);
    const angle = Math.atan2(dy, dx);
    const nx = dist > 0.001 ? (Math.cos(angle) * clamped) / this._stickRadius : 0;
    const ny = dist > 0.001 ? (Math.sin(angle) * clamped) / this._stickRadius : 0;
    const deadzone = this.storage.state.settings.stickDeadzone ?? 0.12;
    const mag = Math.hypot(nx, ny);
    if (mag < deadzone) {
      this._stickVec.x = 0;
      this._stickVec.y = 0;
    } else {
      const scaled = (mag - deadzone) / (1 - deadzone);
      this._stickVec.x = (nx / mag) * scaled;
      this._stickVec.y = (-ny / mag) * scaled;
    }
    this._updateStickVisual(nx * this._stickRadius, ny * this._stickRadius, mag);
  }

  _updateStickVisual(px, py, mag) {
    if (this._stickKnob) {
      this._stickKnob.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
    }
    if (this._stickBase) {
      this._stickBase.classList.toggle('is-sprint', mag > 0.85);
    }
  }

  _pollGamepad(dt) {
    if (!navigator.getGamepads) return null;
    let pads;
    try {
      pads = navigator.getGamepads();
    } catch {
      return null;
    }
    const pad = pads && pads[0];
    if (!pad) return null;

    const deadzone = this.storage.state.settings.stickDeadzone ?? 0.12;
    const axis = (v) => (Math.abs(v) < deadzone ? 0 : (Math.sign(v) * (Math.abs(v) - deadzone)) / (1 - deadzone));

    const lx = axis(pad.axes[0] || 0);
    const ly = -axis(pad.axes[1] || 0);
    const rx = axis(pad.axes[2] || 0);
    const ry = axis(pad.axes[3] || 0);

    const btn = (idx) => Boolean(pad.buttons[idx]?.pressed);
    const justPressed = (idx) => btn(idx) && !this._prevGamepadButtons[idx];

    const res = {
      moveX: lx,
      moveY: ly,
      camX: rx * 2.8 * dt,
      camY: ry * 2.1 * dt,
      jumpHeld: btn(0),
      jumpJustPressed: justPressed(0),
      boostHeld: btn(7) || (pad.buttons[7]?.value ?? 0) > 0.25,
      slideHeld: btn(1),
      slideJustPressed: justPressed(1),
      dashJustPressed: justPressed(5),
      focusHeld: btn(6) || (pad.buttons[6]?.value ?? 0) > 0.25,
      actJustPressed: justPressed(2),
      sandboxJustPressed: justPressed(3),
      restartJustPressed: justPressed(8),
      pauseJustPressed: justPressed(9),
      recenterJustPressed: justPressed(11),
    };

    this._prevGamepadButtons = pad.buttons.map((b) => Boolean(b?.pressed));
    return res;
  }

  isFocusHeld() {
    if (!this.isGameplayActive) return false;
    if (
      this.keys.has('KeyV') ||
      this.keys.has('AltLeft') ||
      this.keys.has('AltRight') ||
      this._padPointers.focus.size > 0
    ) {
      return true;
    }
    return Boolean(this.actionState.focusHeld);
  }

  sampleForTick(dt) {
    let kbX = 0;
    let kbY = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) kbY += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) kbY -= 1;

    const gp = this._pollGamepad(dt);
    if (gp) {
      if (gp.sandboxJustPressed) this.eventBus.emit('ui:toggleSandbox');
      if (gp.restartJustPressed) this.eventBus.emit('game:restart');
      if (gp.pauseJustPressed) this.eventBus.emit('ui:togglePause');
      if (gp.recenterJustPressed) this.eventBus.emit('camera:recenter');
    }

    let moveX = kbX + this._stickVec.x + (gp ? gp.moveX : 0);
    let moveY = kbY + this._stickVec.y + (gp ? gp.moveY : 0);
    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      moveX /= mag;
      moveY /= mag;
    }

    const touchJumpHeld = this._padPointers.jump.size > 0;
    const touchBoostHeld = this._padPointers.boost.size > 0;
    const touchSlideHeld = this._padPointers.slide.size > 0;
    const touchFocusHeld = this._padPointers.focus.size > 0;
    const focusHeld =
      this.keys.has('KeyV') ||
      this.keys.has('AltLeft') ||
      this.keys.has('AltRight') ||
      touchFocusHeld ||
      Boolean(gp?.focusHeld);
    this.actionState.focusHeld = focusHeld;

    const out = {
      moveX,
      moveY,
      camDeltaX: this.actionState.camDeltaX + (gp ? gp.camX : 0),
      camDeltaY: this.actionState.camDeltaY + (gp ? gp.camY : 0),
      jumpHeld: this.keys.has('Space') || touchJumpHeld || Boolean(gp?.jumpHeld),
      jumpJustPressed: this.actionState.jumpJustPressed || Boolean(gp?.jumpJustPressed),
      boostHeld:
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        touchBoostHeld ||
        Boolean(gp?.boostHeld),
      slideHeld:
        this.keys.has('KeyE') ||
        this.keys.has('KeyC') ||
        touchSlideHeld ||
        Boolean(gp?.slideHeld),
      slideJustPressed: Boolean(this.actionState.slideJustPressed) || Boolean(gp?.slideJustPressed),
      dashJustPressed: this.actionState.dashJustPressed || Boolean(gp?.dashJustPressed),
      focusHeld,
      focusJustPressed: Boolean(this.actionState.focusJustPressed),
      actJustPressed: this.actionState.actJustPressed || Boolean(gp?.actJustPressed),
    };

    this.actionState.camDeltaX = 0;
    this.actionState.camDeltaY = 0;
    this.actionState.jumpJustPressed = false;
    this.actionState.slideJustPressed = false;
    this.actionState.dashJustPressed = false;
    this.actionState.focusJustPressed = false;
    this.actionState.actJustPressed = false;

    return out;
  }

  dispose() {
    document.removeEventListener('keydown', this._boundHandlers.onKeyDown, { capture: true });
    window.removeEventListener('keyup', this._boundHandlers.onKeyUp);
    window.removeEventListener('blur', this._boundHandlers.onBlur);
    document.removeEventListener('pointerlockchange', this._boundHandlers.onPointerLockChange);
    window.removeEventListener('mousemove', this._boundHandlers.onMouseMove);
    window.removeEventListener('mousedown', this._boundHandlers.onMouseDown);
    window.removeEventListener('mouseup', this._boundHandlers.onMouseUp);
    this.canvas.removeEventListener('dblclick', this._boundHandlers.onCanvasDblClick);
    this.canvas.removeEventListener('pointerdown', this._boundHandlers.onCanvasPointerDown);
    this.canvas.removeEventListener('pointermove', this._boundHandlers.onCanvasPointerMove);
    this.canvas.removeEventListener('pointerup', this._boundHandlers.onCanvasPointerUp);
    this.canvas.removeEventListener('pointercancel', this._boundHandlers.onCanvasPointerUp);
    this.canvas.removeEventListener('lostpointercapture', this._boundHandlers.onCanvasPointerUp);
  }
}
