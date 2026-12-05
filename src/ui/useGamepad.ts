import { useEffect, useRef, useState } from 'react';
import {
  gamepadManager,
  type GamepadStatusSnapshot,
  type GamepadUiEvent,
} from '../engine/GamepadManager';

export function useGamepadNav(
  handler: (ev: GamepadUiEvent) => boolean | void,
  enabled = true
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return gamepadManager.subscribeUi((ev) => handlerRef.current(ev));
  }, [enabled]);
}

export function useGamepadStatus(): GamepadStatusSnapshot {
  const [status, setStatus] = useState<GamepadStatusSnapshot>(() => gamepadManager.getStatus());

  useEffect(() => {
    return gamepadManager.subscribeStatus(setStatus);
  }, []);

  return status;
}
