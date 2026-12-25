import type { InputAction } from './types';

interface BufferedInput {
  action: InputAction;
  expiresAt: number;
}

const BUFFER_WINDOW_MS = 150;
const SWIPE_THRESHOLD_PX = 25;
const TAP_MAX_DIST_PX = 25;
const TAP_MAX_MS = 320;
const TOUCH_POINTER_DEDUP_MS = 500;

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="button"], .hud-actions, .modal-card, .shop-drawer, .shop-top-bar, #shop-preview-bar, #shop-confirm';

const SCROLLABLE_SELECTOR = '.shop-list, .modal-card';

export class InputController {
  // Single-slot input buffer (holds at most 1 action for 150ms)
  private buffered: BufferedInput | null = null;
  private activeTouchId: number | null = null;
  private activePointerId: number | null = null;
  private startX = 0;
  private startY = 0;
  private startTime = 0;
  private swipeConsumed = false;
  private lastTouchTime = -10000;
  private enabled = false;
  private onPauseCallback: (() => void) | null = null;
  private onGestureCallback: (() => void) | null = null;
  private prevGamepadButtons = new Map<number, boolean>();
  private prevGamepadAxisX = 0;
  private prevGamepadAxisY = 0;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundTouchStart: (e: TouchEvent) => void;
  private boundTouchMove: (e: TouchEvent) => void;
  private boundTouchEnd: (e: TouchEvent) => void;
  private boundTouchCancel: (e: TouchEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundPointerCancel: (e: PointerEvent) => void;
  private boundWindowBlur: () => void;
  private boundVisibilityChange: () => void;

  constructor(private canvas: HTMLCanvasElement) {
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundTouchStart = this.handleTouchStart.bind(this);
    this.boundTouchMove = this.handleTouchMove.bind(this);
    this.boundTouchEnd = this.handleTouchEnd.bind(this);
    this.boundTouchCancel = this.handleTouchCancel.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundPointerCancel = this.handlePointerCancel.bind(this);
    this.boundWindowBlur = () => this.resetGestureState();
    this.boundVisibilityChange = () => {
      if (document.hidden) this.resetGestureState();
    };

    window.addEventListener('keydown', this.boundKeyDown, true);
    window.addEventListener('touchstart', this.boundTouchStart, { passive: false });
    window.addEventListener('touchmove', this.boundTouchMove, { passive: false });
    window.addEventListener('touchend', this.boundTouchEnd, { passive: false });
    window.addEventListener('touchcancel', this.boundTouchCancel, { passive: false });
    window.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerCancel);
    window.addEventListener('blur', this.boundWindowBlur);
    document.addEventListener('visibilitychange', this.boundVisibilityChange);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.reset();
  }

  reset(): void {
    this.buffered = null;
    this.resetGestureState();
  }

  private resetGestureState(): void {
    this.activeTouchId = null;
    this.activePointerId = null;
    this.swipeConsumed = false;
    this.startX = 0;
    this.startY = 0;
    this.startTime = 0;
  }

  onPause(cb: () => void): void {
    this.onPauseCallback = cb;
  }

  onFirstGesture(cb: () => void): void {
    this.onGestureCallback = cb;
  }

  enqueue(action: InputAction): void {
    if (action === 'pause') {
      this.onPauseCallback?.();
      return;
    }
    this.buffered = {
      action,
      expiresAt: performance.now() + BUFFER_WINDOW_MS,
    };
  }

  consume(predicate: (action: InputAction) => boolean): InputAction | null {
    if (!this.buffered) return null;
    if (this.buffered.expiresAt <= performance.now()) {
      this.buffered = null;
      return null;
    }
    if (predicate(this.buffered.action)) {
      const action = this.buffered.action;
      this.buffered = null;
      return action;
    }
    return null;
  }

  clearBuffer(): void {
    this.buffered = null;
  }

  pollGamepad(): void {
    if (!this.enabled || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const gp = pads[0];
    if (!gp) return;

    const btn = (idx: number): boolean => Boolean(gp.buttons[idx]?.pressed);
    const rising = (idx: number): boolean => {
      const cur = btn(idx);
      const prev = this.prevGamepadButtons.get(idx) ?? false;
      this.prevGamepadButtons.set(idx, cur);
      return cur && !prev;
    };

    if (rising(14)) this.enqueue('left');
    if (rising(15)) this.enqueue('right');
    if (rising(12) || rising(0)) this.enqueue('jump');
    if (rising(13) || rising(1)) this.enqueue('slide');
    if (rising(2) || rising(3) || rising(5) || rising(7)) this.enqueue('slash');
    if (rising(9)) this.onPauseCallback?.();

    const ax = gp.axes[0] ?? 0;
    const ay = gp.axes[1] ?? 0;
    if (ax < -0.55 && this.prevGamepadAxisX >= -0.55) this.enqueue('left');
    if (ax > 0.55 && this.prevGamepadAxisX <= 0.55) this.enqueue('right');
    if (ay < -0.55 && this.prevGamepadAxisY >= -0.55) this.enqueue('jump');
    if (ay > 0.55 && this.prevGamepadAxisY <= 0.55) this.enqueue('slide');
    this.prevGamepadAxisX = ax;
    this.prevGamepadAxisY = ay;
  }

  private isInteractiveTarget(target: EventTarget | null): boolean {
    if (!target || target === this.canvas || target === window || target === document) {
      return false;
    }
    if (target instanceof Element) {
      return target.closest(INTERACTIVE_SELECTOR) !== null;
    }
    return false;
  }

  private isScrollableTarget(target: EventTarget | null): boolean {
    if (target instanceof Element) {
      return target.closest(SCROLLABLE_SELECTOR) !== null;
    }
    return false;
  }

  private tryConsumeSwipe(clientX: number, clientY: number): boolean {
    if (this.swipeConsumed) return false;
    const dx = clientX - this.startX;
    const dy = clientY - this.startY;
    if (Math.hypot(dx, dy) < SWIPE_THRESHOLD_PX) return false;

    // Lock gesture immediately so one swipe triggers strictly one action until finger lift
    this.swipeConsumed = true;
    if (Math.abs(dx) >= Math.abs(dy)) {
      this.enqueue(dx > 0 ? 'right' : 'left');
    } else {
      this.enqueue(dy < 0 ? 'jump' : 'slide');
    }
    return true;
  }

  private finishGesture(clientX: number, clientY: number, allowTap: boolean): void {
    if (!this.swipeConsumed) {
      const swiped = this.tryConsumeSwipe(clientX, clientY);
      if (!swiped && allowTap) {
        const dist = Math.hypot(clientX - this.startX, clientY - this.startY);
        const elapsed = performance.now() - this.startTime;
        if (dist <= TAP_MAX_DIST_PX && elapsed <= TAP_MAX_MS) {
          this.enqueue('slash');
        }
      }
    }
    this.resetGestureState();
  }

  private findTouchById(list: TouchList, id: number): Touch | null {
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t.identifier === id) return t;
    }
    return null;
  }

  private resolveKeyAction(e: KeyboardEvent): InputAction | null {
    switch (e.code) {
      case 'Escape':
      case 'KeyP':
        return 'pause';
      case 'ArrowLeft':
      case 'KeyA':
        return 'left';
      case 'ArrowRight':
      case 'KeyD':
        return 'right';
      case 'ArrowUp':
      case 'KeyW':
      case 'Space':
        return 'jump';
      case 'ArrowDown':
      case 'KeyS':
        return 'slide';
      case 'KeyX':
      case 'KeyJ':
      case 'KeyK':
      case 'KeyF':
      case 'Enter':
        return 'slash';
    }
    switch (e.key) {
      case 'Escape':
      case 'p':
      case 'P':
        return 'pause';
      case 'ArrowLeft':
      case 'a':
      case 'A':
        return 'left';
      case 'ArrowRight':
      case 'd':
      case 'D':
        return 'right';
      case 'ArrowUp':
      case 'w':
      case 'W':
      case ' ':
      case 'Spacebar':
        return 'jump';
      case 'ArrowDown':
      case 's':
      case 'S':
        return 'slide';
      case 'x':
      case 'X':
      case 'j':
      case 'J':
      case 'k':
      case 'K':
      case 'f':
      case 'F':
      case 'Enter':
        return 'slash';
    }
    switch (e.keyCode) {
      case 27:
      case 80:
        return 'pause';
      case 37:
      case 65:
        return 'left';
      case 39:
      case 68:
        return 'right';
      case 38:
      case 87:
      case 32:
        return 'jump';
      case 40:
      case 83:
        return 'slide';
      case 88:
      case 74:
      case 75:
      case 70:
      case 13:
        return 'slash';
    }
    return null;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.onGestureCallback?.();
    const action = this.resolveKeyAction(e);
    if (!action) return;

    if (action === 'pause') {
      if (!e.repeat) this.onPauseCallback?.();
      return;
    }
    if (!this.enabled) return;

    e.preventDefault();
    if (e.repeat) return;
    this.enqueue(action);
  }

  private handleTouchStart(e: TouchEvent): void {
    this.lastTouchTime = performance.now();
    this.onGestureCallback?.();
    if (!this.enabled) return;
    if (this.isInteractiveTarget(e.target)) return;

    // Prevent browser scroll, pull-to-refresh, overscroll, or zoom
    if (e.cancelable) e.preventDefault();

    // Ignore additional touches while an unconsumed gesture is active on the first finger
    if (this.activeTouchId !== null) {
      const stillDown = this.findTouchById(e.touches, this.activeTouchId) !== null;
      if (stillDown && !this.swipeConsumed) return;
    }

    const touch = e.changedTouches[0];
    if (!touch) return;

    this.activeTouchId = touch.identifier;
    this.activePointerId = null;
    this.swipeConsumed = false;
    this.startX = touch.clientX;
    this.startY = touch.clientY;
    this.startTime = performance.now();
  }

  private handleTouchMove(e: TouchEvent): void {
    this.lastTouchTime = performance.now();
    if (!this.isScrollableTarget(e.target) && e.cancelable) {
      e.preventDefault();
    }
    if (!this.enabled) return;
    if (this.activeTouchId === null) return;

    const touch =
      this.findTouchById(e.changedTouches, this.activeTouchId) ??
      this.findTouchById(e.touches, this.activeTouchId);
    if (!touch) return;

    // Respond immediately while finger is still moving
    this.tryConsumeSwipe(touch.clientX, touch.clientY);
  }

  private handleTouchEnd(e: TouchEvent): void {
    this.lastTouchTime = performance.now();
    if (this.activeTouchId === null) return;
    const touch = this.findTouchById(e.changedTouches, this.activeTouchId);
    if (!touch) {
      if (e.touches.length === 0) this.resetGestureState();
      return;
    }

    if (this.enabled) {
      if (e.cancelable) e.preventDefault();
      this.finishGesture(touch.clientX, touch.clientY, true);
    } else {
      this.resetGestureState();
    }
  }

  private handleTouchCancel(e: TouchEvent): void {
    this.lastTouchTime = performance.now();
    if (this.activeTouchId === null) return;
    const touch = this.findTouchById(e.changedTouches, this.activeTouchId);
    if (!touch) {
      if (e.touches.length === 0) this.resetGestureState();
      return;
    }

    if (this.enabled) {
      this.finishGesture(touch.clientX, touch.clientY, false);
    } else {
      this.resetGestureState();
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.pointerType === 'touch') {
      // Deduplicate touch-emulated pointer events when native TouchEvents are active
      if (this.activeTouchId !== null) return;
      if (performance.now() - this.lastTouchTime < TOUCH_POINTER_DEDUP_MS) return;
    }

    this.onGestureCallback?.();
    if (!this.enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.isInteractiveTarget(e.target)) return;

    this.activePointerId = e.pointerId;
    this.swipeConsumed = false;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.startTime = performance.now();
  }

  private handlePointerMove(e: PointerEvent): void {
    if (e.pointerType === 'touch' && this.activeTouchId !== null) return;
    if (!this.enabled || this.activePointerId !== e.pointerId) return;
    this.tryConsumeSwipe(e.clientX, e.clientY);
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.pointerType === 'touch' && this.activeTouchId !== null) return;
    if (this.activePointerId !== e.pointerId) return;
    if (this.enabled) {
      this.finishGesture(e.clientX, e.clientY, true);
    } else {
      this.resetGestureState();
    }
  }

  private handlePointerCancel(e: PointerEvent): void {
    if (e.pointerType === 'touch' && this.activeTouchId !== null) return;
    if (this.activePointerId !== e.pointerId) return;
    if (this.enabled) {
      this.finishGesture(e.clientX, e.clientY, false);
    } else {
      this.resetGestureState();
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown, true);
    window.removeEventListener('touchstart', this.boundTouchStart);
    window.removeEventListener('touchmove', this.boundTouchMove);
    window.removeEventListener('touchend', this.boundTouchEnd);
    window.removeEventListener('touchcancel', this.boundTouchCancel);
    window.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerCancel);
    window.removeEventListener('blur', this.boundWindowBlur);
    document.removeEventListener('visibilitychange', this.boundVisibilityChange);
  }
}
