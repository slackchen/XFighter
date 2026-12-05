export interface CombatGamepadState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  light: boolean;
  medium: boolean;
  heavy: boolean;
  special: boolean;
  superBtn: boolean;
  dash: boolean;
}

export type GamepadUiAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'cancel'
  | 'alt'
  | 'tabPrev'
  | 'tabNext'
  | 'pageUp'
  | 'pageDown'
  | 'start'
  | 'select'
  | 'any';

export interface GamepadUiEvent {
  slot: 1 | 2;
  action: GamepadUiAction;
  repeat: boolean;
}

export interface GamepadStatusEvent {
  kind: 'connected' | 'disconnected';
  slot: number;
  name: string;
  id: number;
}

export interface GamepadStatusSnapshot {
  count: number;
  names: string[];
  lastEvent: GamepadStatusEvent | null;
}

export type GamepadUiListener = (ev: GamepadUiEvent) => boolean | void;
export type GamepadStatusListener = (status: GamepadStatusSnapshot) => void;

interface DualRumbleActuator {
  playEffect?: (
    type: 'dual-rumble',
    params: {
      startDelay?: number;
      duration: number;
      weakMagnitude: number;
      strongMagnitude: number;
    }
  ) => Promise<unknown>;
}

interface DecodedPad {
  combat: CombatGamepadState;
  menu: {
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
    confirm: boolean;
    cancel: boolean;
    alt: boolean;
    tabPrev: boolean;
    tabNext: boolean;
    pageUp: boolean;
    pageDown: boolean;
    start: boolean;
    select: boolean;
    rxPageUp: boolean;
    rxPageDown: boolean;
  };
}

interface SlotUiState {
  prevButtons: Record<string, boolean>;
  repeatNextAt: Record<string, number>;
}

const REPEAT_INITIAL_DELAY_MS = 320;
const REPEAT_INTERVAL_MS = 115;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function isBtn(pad: Gamepad, idx: number): boolean {
  const b = pad.buttons[idx];
  return Boolean(b && (b.pressed || b.value > 0.35));
}

function decodePad(pad: Gamepad): DecodedPad {
  const axX = pad.axes[0] ?? 0;
  const axY = pad.axes[1] ?? 0;
  const rxY = pad.axes[3] ?? 0;

  let dpadUp = isBtn(pad, 12);
  let dpadDown = isBtn(pad, 13);
  let dpadLeft = isBtn(pad, 14);
  let dpadRight = isBtn(pad, 15);

  if (pad.mapping !== 'standard') {
    if (pad.axes.length >= 10) {
      const v = pad.axes[9];
      if (Number.isFinite(v) && v >= -1.05 && v <= 1.05) {
        dpadUp = dpadUp || Math.abs(v + 1) < 0.14 || Math.abs(v + 5 / 7) < 0.14 || Math.abs(v - 1) < 0.14;
        dpadRight = dpadRight || Math.abs(v + 5 / 7) < 0.14 || Math.abs(v + 3 / 7) < 0.14 || Math.abs(v + 1 / 7) < 0.14;
        dpadDown = dpadDown || Math.abs(v + 1 / 7) < 0.14 || Math.abs(v - 1 / 7) < 0.14 || Math.abs(v - 3 / 7) < 0.14;
        dpadLeft = dpadLeft || Math.abs(v - 3 / 7) < 0.14 || Math.abs(v - 5 / 7) < 0.14 || Math.abs(v - 1) < 0.14;
      }
    } else if (pad.axes.length >= 8) {
      const hAxis = pad.axes[6];
      const vAxis = pad.axes[7];
      if (Number.isFinite(hAxis) && Math.abs(hAxis) <= 1.05) {
        dpadLeft = dpadLeft || hAxis < -0.5;
        dpadRight = dpadRight || hAxis > 0.5;
      }
      if (Number.isFinite(vAxis) && Math.abs(vAxis) <= 1.05) {
        dpadUp = dpadUp || vAxis < -0.5;
        dpadDown = dpadDown || vAxis > 0.5;
      }
    }
  }

  const a = isBtn(pad, 0);
  const b = isBtn(pad, 1);
  const x = isBtn(pad, 2);
  const y = isBtn(pad, 3);
  const lb = isBtn(pad, 4);
  const rb = isBtn(pad, 5);
  const lt = isBtn(pad, 6);
  const rt = isBtn(pad, 7);
  const select = isBtn(pad, 8);
  const start = isBtn(pad, 9);

  return {
    combat: {
      left: dpadLeft || axX < -0.35,
      right: dpadRight || axX > 0.35,
      up: dpadUp || axY < -0.48,
      down: dpadDown || axY > 0.42,
      light: x,
      medium: y,
      heavy: b,
      special: a,
      superBtn: rb || rt,
      dash: lb || lt,
    },
    menu: {
      left: dpadLeft || axX < -0.52,
      right: dpadRight || axX > 0.52,
      up: dpadUp || axY < -0.52,
      down: dpadDown || axY > 0.52,
      confirm: a,
      cancel: b,
      alt: x || y,
      tabPrev: lb,
      tabNext: rb,
      pageUp: lt,
      pageDown: rt,
      start,
      select,
      rxPageUp: rxY < -0.6,
      rxPageDown: rxY > 0.6,
    },
  };
}

class GamepadManager {
  private uiListeners = new Set<GamepadUiListener>();
  private statusListeners = new Set<GamepadStatusListener>();
  private rafId = 0;
  private eventSeq = 0;
  private status: GamepadStatusSnapshot = {
    count: 0,
    names: [],
    lastEvent: null,
  };
  private slotState: Record<1 | 2, SlotUiState> = {
    1: { prevButtons: {}, repeatNextAt: {} },
    2: { prevButtons: {}, repeatNextAt: {} },
  };
  private windowListenersBound = false;

  private ensureWindowListeners(): void {
    if (this.windowListenersBound || typeof window === 'undefined') return;
    this.windowListenersBound = true;
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }

  private handleGamepadConnected = (e: GamepadEvent): void => {
    if (!e.gamepad || e.gamepad.buttons.length < 6) return;
    const valid = this.getValidGamepads();
    const slotIdx = valid.findIndex((p) => p.index === e.gamepad.index);
    const slot = slotIdx >= 0 ? slotIdx + 1 : valid.length;
    this.eventSeq++;
    this.status = {
      count: valid.length,
      names: valid.map((p) => p.id),
      lastEvent: {
        kind: 'connected',
        slot: Math.max(1, slot),
        name: e.gamepad.id || 'Gamepad',
        id: this.eventSeq,
      },
    };
    this.emitStatus();
  };

  private handleGamepadDisconnected = (e: GamepadEvent): void => {
    const valid = this.getValidGamepads();
    this.eventSeq++;
    this.status = {
      count: valid.length,
      names: valid.map((p) => p.id),
      lastEvent: {
        kind: 'disconnected',
        slot: e.gamepad ? e.gamepad.index + 1 : 1,
        name: e.gamepad?.id || 'Gamepad',
        id: this.eventSeq,
      },
    };
    this.emitStatus();
  };

  getValidGamepads(): Gamepad[] {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    const raw = navigator.getGamepads();
    const valid: Gamepad[] = [];
    for (let i = 0; i < raw.length; i++) {
      const pad = raw[i];
      if (pad && pad.connected && pad.buttons.length >= 6) {
        valid.push(pad);
      }
    }
    valid.sort((a, b) => {
      const aStd = a.mapping === 'standard' ? 0 : 1;
      const bStd = b.mapping === 'standard' ? 0 : 1;
      if (aStd !== bStd) return aStd - bStd;
      return a.index - b.index;
    });
    return valid;
  }

  private syncStatusFromPads(valid: Gamepad[]): void {
    const names = valid.map((p) => p.id);
    const changed =
      valid.length !== this.status.count ||
      names.some((name, idx) => this.status.names[idx] !== name);
    if (changed) {
      this.status = {
        count: valid.length,
        names,
        lastEvent: this.status.lastEvent,
      };
      this.emitStatus();
    }
  }

  private emitStatus(): void {
    for (const cb of this.statusListeners) {
      cb(this.status);
    }
  }

  getStatus(): GamepadStatusSnapshot {
    this.ensureWindowListeners();
    const valid = this.getValidGamepads();
    if (valid.length !== this.status.count) {
      this.status = {
        count: valid.length,
        names: valid.map((p) => p.id),
        lastEvent: this.status.lastEvent,
      };
    }
    return this.status;
  }

  subscribeStatus(cb: GamepadStatusListener): () => void {
    this.ensureWindowListeners();
    this.statusListeners.add(cb);
    cb(this.getStatus());
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  subscribeUi(listener: GamepadUiListener): () => void {
    this.ensureWindowListeners();
    this.uiListeners.add(listener);
    if (this.uiListeners.size === 1 && !this.rafId) {
      this.rafId = requestAnimationFrame(this.pollLoop);
    }
    return () => {
      this.uiListeners.delete(listener);
      if (this.uiListeners.size === 0 && this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    };
  }

  private dispatchUi(ev: GamepadUiEvent): void {
    const listeners = Array.from(this.uiListeners).reverse();
    for (const listener of listeners) {
      if (listener(ev) === true) {
        break;
      }
    }
  }

  private processRepeatable(
    slot: 1 | 2,
    key: string,
    action: GamepadUiAction,
    active: boolean,
    now: number
  ): void {
    const state = this.slotState[slot];
    const wasActive = Boolean(state.prevButtons[key]);
    if (active) {
      if (!wasActive) {
        state.repeatNextAt[key] = now + REPEAT_INITIAL_DELAY_MS;
        this.dispatchUi({ slot, action, repeat: false });
      } else if (now >= (state.repeatNextAt[key] ?? Infinity)) {
        state.repeatNextAt[key] = now + REPEAT_INTERVAL_MS;
        this.dispatchUi({ slot, action, repeat: true });
      }
    } else {
      delete state.repeatNextAt[key];
    }
    state.prevButtons[key] = active;
  }

  private processEdgeButton(
    slot: 1 | 2,
    key: string,
    action: GamepadUiAction,
    active: boolean
  ): void {
    const state = this.slotState[slot];
    const wasActive = Boolean(state.prevButtons[key]);
    if (active && !wasActive) {
      this.dispatchUi({ slot, action, repeat: false });
    }
    state.prevButtons[key] = active;
  }

  private pollLoop = (now: number): void => {
    if (this.uiListeners.size === 0) {
      this.rafId = 0;
      return;
    }

    const valid = this.getValidGamepads();
    this.syncStatusFromPads(valid);

    for (const slot of [1, 2] as const) {
      const pad = valid[slot - 1];
      if (!pad) {
        this.slotState[slot].prevButtons = {};
        this.slotState[slot].repeatNextAt = {};
        continue;
      }

      const { menu } = decodePad(pad);
      this.processRepeatable(slot, 'up', 'up', menu.up, now);
      this.processRepeatable(slot, 'down', 'down', menu.down, now);
      this.processRepeatable(slot, 'left', 'left', menu.left, now);
      this.processRepeatable(slot, 'right', 'right', menu.right, now);
      this.processRepeatable(slot, 'rxPageUp', 'pageUp', menu.rxPageUp, now);
      this.processRepeatable(slot, 'rxPageDown', 'pageDown', menu.rxPageDown, now);

      this.processEdgeButton(slot, 'confirm', 'confirm', menu.confirm);
      this.processEdgeButton(slot, 'cancel', 'cancel', menu.cancel);
      this.processEdgeButton(slot, 'alt', 'alt', menu.alt);
      this.processEdgeButton(slot, 'tabPrev', 'tabPrev', menu.tabPrev);
      this.processEdgeButton(slot, 'tabNext', 'tabNext', menu.tabNext);
      this.processEdgeButton(slot, 'pageUp', 'pageUp', menu.pageUp);
      this.processEdgeButton(slot, 'pageDown', 'pageDown', menu.pageDown);
      this.processEdgeButton(slot, 'start', 'start', menu.start);
      this.processEdgeButton(slot, 'select', 'select', menu.select);
    }

    if (this.uiListeners.size > 0) {
      this.rafId = requestAnimationFrame(this.pollLoop);
    } else {
      this.rafId = 0;
    }
  };

  readCombatGamepad(slot: 1 | 2, singlePlayer: boolean): CombatGamepadState | null {
    this.ensureWindowListeners();
    const valid = this.getValidGamepads();
    this.syncStatusFromPads(valid);
    if (valid.length === 0) return null;

    if (singlePlayer && slot === 1) {
      const combined: CombatGamepadState = {
        left: false,
        right: false,
        up: false,
        down: false,
        light: false,
        medium: false,
        heavy: false,
        special: false,
        superBtn: false,
        dash: false,
      };
      for (let i = 0; i < valid.length; i++) {
        const c = decodePad(valid[i]).combat;
        combined.left = combined.left || c.left;
        combined.right = combined.right || c.right;
        combined.up = combined.up || c.up;
        combined.down = combined.down || c.down;
        combined.light = combined.light || c.light;
        combined.medium = combined.medium || c.medium;
        combined.heavy = combined.heavy || c.heavy;
        combined.special = combined.special || c.special;
        combined.superBtn = combined.superBtn || c.superBtn;
        combined.dash = combined.dash || c.dash;
      }
      return combined;
    }

    const pad = valid[slot - 1];
    if (!pad) return null;
    return decodePad(pad).combat;
  }

  rumble(
    target: 1 | 2 | 'both',
    strong: number,
    weak: number,
    durationMs: number,
    singlePlayer = false
  ): void {
    const valid = this.getValidGamepads();
    if (valid.length === 0) return;

    let padsToRumble: Gamepad[] = [];
    if (singlePlayer) {
      if (target === 1 || target === 'both') {
        padsToRumble = valid;
      }
    } else if (target === 'both') {
      padsToRumble = valid.slice(0, 2);
    } else {
      const pad = valid[target - 1];
      if (pad) padsToRumble = [pad];
    }

    const sMag = clamp01(strong);
    const wMag = clamp01(weak);
    for (const pad of padsToRumble) {
      try {
        const actuator = (pad as { vibrationActuator?: DualRumbleActuator }).vibrationActuator;
        if (actuator && typeof actuator.playEffect === 'function') {
          void actuator.playEffect('dual-rumble', {
            startDelay: 0,
            duration: durationMs,
            strongMagnitude: sMag,
            weakMagnitude: wMag,
          });
        }
      } catch {
        // Ignore unsupported haptic implementations
      }
    }
  }
}

export const gamepadManager = new GamepadManager();
