import { useEffect, useRef, useState } from 'react';
import type { ControllerBrand } from '../../shared/types';

export type GamepadAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'confirm'
  | 'back'
  | 'edit'
  | 'menu'
  | 'shoulderLeft'
  | 'shoulderRight';

export interface ConnectedControllerInfo {
  index: number;
  id: string;
  displayName: string;
  brand: ControllerBrand;
  mapping: string;
}

interface UseGamepadOptions {
  onAction: (action: GamepadAction) => void;
  onControllerEvent?: (type: 'connected' | 'disconnected', info: ConnectedControllerInfo) => void;
  disabled?: boolean;
  /** Only track live last-pressed button state when Settings diagnostic view is open */
  trackLastButton?: boolean;
}

function detectControllerBrand(id: string): { brand: ControllerBrand; displayName: string } {
  const lower = id.toLowerCase();
  if (
    lower.includes('dualsense') ||
    lower.includes('054c') ||
    lower.includes('dualshock') ||
    lower.includes('playstation') ||
    lower.includes('wireless controller') ||
    lower.includes('sony')
  ) {
    const isDualSense = lower.includes('dualsense') || lower.includes('0ce6') || lower.includes('0df2');
    const isDS4 = lower.includes('dualshock') || lower.includes('05c4') || lower.includes('09cc');
    return {
      brand: 'playstation',
      displayName: isDualSense
        ? 'DualSense Wireless Controller'
        : isDS4
          ? 'DualShock 4 Controller'
          : 'Wireless Gamepad',
    };
  }

  if (
    lower.includes('xbox') ||
    lower.includes('xinput') ||
    lower.includes('045e') ||
    lower.includes('microsoft')
  ) {
    return {
      brand: 'xbox',
      displayName: lower.includes('series') || lower.includes('0b12')
        ? 'Xbox Wireless Controller'
        : 'Xbox Controller',
    };
  }

  const cleaned = id.replace(/\s*\(STANDARD GAMEPAD.*?\)/i, '').trim();
  return {
    brand: 'generic',
    displayName: cleaned.length > 32 ? `${cleaned.slice(0, 32)}…` : cleaned || 'Game Controller',
  };
}

const AXIS_DEADZONE = 0.52;
const INITIAL_REPEAT_MS = 300;
const FAST_REPEAT_MS = 105;

export function useGamepad({
  onAction,
  onControllerEvent,
  disabled,
  trackLastButton = false,
}: UseGamepadOptions) {
  const [controllers, setControllers] = useState<ConnectedControllerInfo[]>([]);
  const [lastActiveButton, setLastActiveButton] = useState<string | null>(null);

  const onActionRef = useRef(onAction);
  const onEventRef = useRef(onControllerEvent);
  const disabledRef = useRef(disabled);
  const trackLastBtnRef = useRef(trackLastButton);

  onActionRef.current = onAction;
  onEventRef.current = onControllerEvent;
  disabledRef.current = disabled;
  trackLastBtnRef.current = trackLastButton;

  const knownPadsRef = useRef<Map<number, ConnectedControllerInfo>>(new Map());
  const prevPressedRef = useRef<Record<GamepadAction, boolean>>({
    left: false,
    right: false,
    up: false,
    down: false,
    confirm: false,
    back: false,
    edit: false,
    menu: false,
    shoulderLeft: false,
    shoulderRight: false,
  });
  const repeatTimersRef = useRef<Record<string, { heldSince: number; lastFired: number }>>({});

  useEffect(() => {
    const syncConnectedList = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const activeIndices = new Set<number>();
      let changed = false;

      for (const pad of pads) {
        if (!pad || !pad.connected) continue;
        activeIndices.add(pad.index);
        if (!knownPadsRef.current.has(pad.index)) {
          const { brand, displayName } = detectControllerBrand(pad.id);
          const info: ConnectedControllerInfo = {
            index: pad.index,
            id: pad.id,
            displayName,
            brand,
            mapping: pad.mapping || 'standard',
          };
          knownPadsRef.current.set(pad.index, info);
          changed = true;
          onEventRef.current?.('connected', info);
        }
      }

      for (const [idx, info] of knownPadsRef.current.entries()) {
        if (!activeIndices.has(idx)) {
          knownPadsRef.current.delete(idx);
          changed = true;
          onEventRef.current?.('disconnected', info);
        }
      }

      if (changed) {
        setControllers([...knownPadsRef.current.values()]);
      }
    };

    const handleConnected = (e: GamepadEvent) => {
      const { brand, displayName } = detectControllerBrand(e.gamepad.id);
      const info: ConnectedControllerInfo = {
        index: e.gamepad.index,
        id: e.gamepad.id,
        displayName,
        brand,
        mapping: e.gamepad.mapping || 'standard',
      };
      if (!knownPadsRef.current.has(e.gamepad.index)) {
        knownPadsRef.current.set(e.gamepad.index, info);
        setControllers([...knownPadsRef.current.values()]);
        onEventRef.current?.('connected', info);
      }
    };

    const handleDisconnected = (e: GamepadEvent) => {
      const existing = knownPadsRef.current.get(e.gamepad.index);
      if (existing) {
        knownPadsRef.current.delete(e.gamepad.index);
        setControllers([...knownPadsRef.current.values()]);
        onEventRef.current?.('disconnected', existing);
      }
    };

    const handleFocusSync = () => {
      syncConnectedList();
    };

    window.addEventListener('gamepadconnected', handleConnected);
    window.addEventListener('gamepaddisconnected', handleDisconnected);
    window.addEventListener('focus', handleFocusSync);
    document.addEventListener('visibilitychange', handleFocusSync);
    syncConnectedList();

    let rafId = 0;
    let frameCount = 0;
    const repeatable = new Set<GamepadAction>(['left', 'right', 'up', 'down']);
    const actionKeys: GamepadAction[] = [
      'left',
      'right',
      'up',
      'down',
      'confirm',
      'back',
      'edit',
      'menu',
      'shoulderLeft',
      'shoulderRight',
    ];

    const poll = () => {
      const now = performance.now();
      frameCount++;
      // Only check hotplug diff every 20 frames (~3x/sec) to keep poll ultra-lean
      if (frameCount % 20 === 0) {
        syncConnectedList();
      }

      if (!disabledRef.current) {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];

        const state: Record<GamepadAction, boolean> = {
          left: false,
          right: false,
          up: false,
          down: false,
          confirm: false,
          back: false,
          edit: false,
          menu: false,
          shoulderLeft: false,
          shoulderRight: false,
        };

        for (let p = 0; p < pads.length; p++) {
          const pad = pads[p];
          if (!pad || !pad.connected) continue;
          const b = pad.buttons;
          const ax = pad.axes;

          const pressed = (idx: number) => Boolean(b[idx]?.pressed || (b[idx]?.value ?? 0) > 0.5);

          if (pressed(14) || (ax[0] ?? 0) < -AXIS_DEADZONE) state.left = true;
          if (pressed(15) || (ax[0] ?? 0) > AXIS_DEADZONE) state.right = true;
          if (pressed(12) || (ax[1] ?? 0) < -AXIS_DEADZONE) state.up = true;
          if (pressed(13) || (ax[1] ?? 0) > AXIS_DEADZONE) state.down = true;

          if (pressed(0)) state.confirm = true;
          if (pressed(1)) state.back = true;
          if (pressed(2)) state.edit = true;
          if (pressed(9)) state.menu = true;
          if (pressed(4)) state.shoulderLeft = true;
          if (pressed(5)) state.shoulderRight = true;
        }

        for (let i = 0; i < actionKeys.length; i++) {
          const action = actionKeys[i];
          const isDown = state[action];
          const wasDown = prevPressedRef.current[action];

          if (isDown && !wasDown) {
            if (trackLastBtnRef.current) setLastActiveButton(action);
            onActionRef.current(action);
            repeatTimersRef.current[action] = { heldSince: now, lastFired: now };
          } else if (isDown && wasDown && repeatable.has(action)) {
            const timer = repeatTimersRef.current[action];
            if (
              timer &&
              now - timer.heldSince >= INITIAL_REPEAT_MS &&
              now - timer.lastFired >= FAST_REPEAT_MS
            ) {
              timer.lastFired = now;
              onActionRef.current(action);
            }
          } else if (!isDown && wasDown) {
            delete repeatTimersRef.current[action];
          }

          prevPressedRef.current[action] = isDown;
        }
      }

      rafId = requestAnimationFrame(poll);
    };

    rafId = requestAnimationFrame(poll);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('gamepadconnected', handleConnected);
      window.removeEventListener('gamepaddisconnected', handleDisconnected);
      window.removeEventListener('focus', handleFocusSync);
      document.removeEventListener('visibilitychange', handleFocusSync);
    };
  }, []);

  const primaryBrand: ControllerBrand = controllers[0]?.brand ?? 'playstation';

  return {
    controllers,
    primaryBrand,
    hasController: controllers.length > 0,
    lastActiveButton,
  };
}
