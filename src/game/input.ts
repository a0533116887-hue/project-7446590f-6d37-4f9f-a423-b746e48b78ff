import type { Input } from "./physics";
import { pedalValue, requestedGear, sanitizeSettings, steerValue, wheelDegrees, type AxisCal, type WheelSettings } from "./wheel";

const keys = new Set<string>();
let kbSteer = 0;
export function attachKeyboard(onKey: (code: string) => void) {
  const down = (e: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    if (!keys.has(e.code)) onKey(e.code);
    keys.add(e.code);
  };
  const up = (e: KeyboardEvent) => keys.delete(e.code);
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
}

// Wheel calibration is per computer, so it is kept in this browser.
const STORE_KEY = "wheel-settings-v1";
let settings: WheelSettings | null = null;
export function getWheelSettings(): WheelSettings {
  if (!settings) {
    try { settings = sanitizeSettings(JSON.parse(localStorage.getItem(STORE_KEY) ?? "null")); }
    catch { settings = sanitizeSettings(null); }
  }
  return settings;
}
export function saveWheelSettings(next: WheelSettings) {
  settings = next;
  armed.clear();
  try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* private mode: keep for this session */ }
}

export type Device = "keyboard" | "gamepad" | "wheel";
const armed = new Set<number>();
// A pedal counts only after it has reported its released value once (Chrome reports 0 until moved).
const pedal = (axes: readonly number[], i: number, used: Set<number>) => {
  const a = axes[i];
  if (a === undefined || used.has(i)) return 0;
  if (a > 0.9) armed.add(i);
  return armed.has(i) ? Math.max(0, Math.min(1, (1 - a) / 2)) : 0;
};
const calibrated = (axes: readonly number[], cal: AxisCal) => {
  const a = axes[cal.axis];
  if (a === undefined) return 0;
  const span = cal.pressed - cal.released;
  if (span !== 0 && (a - cal.released) / span < 0.08) armed.add(100 + cal.axis); // at or beyond the released end
  return armed.has(100 + cal.axis) ? pedalValue(a, cal) : 0;
};

export function connectedPads(): Gamepad[] {
  const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
  return Array.from(pads).filter((p): p is Gamepad => !!p && p.connected);
}
const wheelPad = (pads: Gamepad[], s: WheelSettings) => pads.find((p) => p.id === s.padId) ?? pads[0];

function readWheel(gp: Gamepad, s: WheelSettings) {
  const used = new Set([s.throttle, s.brake, s.clutch].flatMap((c) => (c ? [c.axis] : [])));
  const raw = gp.axes[s.steer.axis] ?? 0;
  return {
    degrees: wheelDegrees(raw, s),
    steer: steerValue(raw, s),
    throttle: s.throttle ? calibrated(gp.axes, s.throttle) : Math.max(pedal(gp.axes, 1, used), pedal(gp.axes, 2, used)),
    brake: s.brake ? calibrated(gp.axes, s.brake) : Math.max(pedal(gp.axes, 3, used), pedal(gp.axes, 5, used)),
    clutch: s.clutch ? calibrated(gp.axes, s.clutch) : 0,
  };
}
const shifterGear = (gp: Gamepad, pads: Gamepad[], s: WheelSettings) =>
  requestedGear(s, gp.id, pads.map((p) => ({ id: p.id, buttons: p.buttons.map((b) => b.pressed) })));

/** Reads keyboard plus the chosen gamepad or racing wheel. `shift` is the H-shifter gear, or null when not driving manual. */
export function readInput(dt: number): { input: Input; device: Device; buttons: boolean[]; shift: number | null } {
  const k = (c: string) => keys.has(c);
  const left = k("ArrowLeft") || k("KeyA"), right = k("ArrowRight") || k("KeyD");
  const target = (right ? 1 : 0) - (left ? 1 : 0);
  kbSteer += (target - kbSteer) * Math.min(1, dt * (target === 0 ? 8 : 3));
  const input: Input = {
    throttle: k("ArrowUp") || k("KeyW") ? 1 : 0,
    brake: k("ArrowDown") || k("KeyS") ? 1 : 0,
    steer: kbSteer,
    handbrake: k("Space"),
    clutch: 0,
  };
  let device: Device = "keyboard";
  let buttons: boolean[] = [];
  let shift: number | null = null;
  const s = getWheelSettings();
  const pads = connectedPads();
  const gp = wheelPad(pads, s);
  if (gp) {
    buttons = gp.buttons.map((b) => b.pressed);
    if (gp.mapping === "standard" && gp.id !== s.padId) {
      const steer = gp.axes[0] ?? 0;
      const t = gp.buttons[7]?.value ?? 0, b = gp.buttons[6]?.value ?? 0;
      if (Math.abs(steer) > 0.08 || t > 0.02 || b > 0.02) {
        device = "gamepad";
        input.steer = Math.abs(steer) > 0.08 ? steer : input.steer;
        input.throttle = Math.max(input.throttle, t);
        input.brake = Math.max(input.brake, b);
        input.handbrake ||= !!gp.buttons[0]?.pressed;
      }
    } else {
      const w = readWheel(gp, s);
      device = "wheel";
      input.steer = w.steer;
      input.throttle = Math.max(input.throttle, w.throttle);
      input.brake = Math.max(input.brake, w.brake);
      input.clutch = w.clutch;
      if (s.manual) shift = shifterGear(gp, pads, s);
    }
  }
  return { input, device, buttons, shift };
}

export interface WheelLive {
  pads: { id: string; index: number }[];
  id: string; // device in use, "" when nothing is connected
  axes: number[];
  degrees: number; steer: number; throttle: number; brake: number; clutch: number;
  gear: number;
  canRumble: boolean;
}
type Actuator = { playEffect?: (type: string, params: object) => Promise<unknown> } | null | undefined;
const actuator = (gp: Gamepad) => (gp as unknown as { vibrationActuator?: Actuator }).vibrationActuator;

/** Live readings for the calibration screen. */
export function readWheelLive(): WheelLive {
  const s = getWheelSettings();
  const pads = connectedPads();
  const gp = wheelPad(pads, s);
  const list = pads.map((p) => ({ id: p.id, index: p.index }));
  if (!gp) return { pads: list, id: "", axes: [], degrees: 0, steer: 0, throttle: 0, brake: 0, clutch: 0, gear: 0, canRumble: false };
  return { pads: list, id: gp.id, axes: [...gp.axes], ...readWheel(gp, s), gear: shifterGear(gp, pads, s), canRumble: pads.some((p) => !!actuator(p)?.playEffect) };
}

let lastRumble = 0, rumbling = false;
/** Sends vibration to every connected device that supports it; safe to call every frame. */
export function rumble(strong: number, weak: number, force = false) {
  const now = performance.now();
  const on = strong > 0.03 || weak > 0.03;
  if ((!on && !rumbling) || (!force && now - lastRumble < 70)) return;
  lastRumble = now;
  rumbling = on;
  if (!on) return; // the last short effect simply runs out
  for (const gp of connectedPads()) {
    void actuator(gp)?.playEffect?.("dual-rumble", { duration: force ? 400 : 140, strongMagnitude: strong, weakMagnitude: weak })?.catch(() => undefined);
  }
}
