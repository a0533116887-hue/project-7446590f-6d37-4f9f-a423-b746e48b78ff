// Pure racing-wheel rules: calibration, steering range, pedals, H-shifter and vibration levels. No DOM, React or three.
export interface AxisCal { axis: number; released: number; pressed: number }
export interface SteerCal { axis: number; center: number; right: number }
/** padId "" means the steering wheel itself; otherwise the id of a separate shifter device. */
export interface ButtonBind { padId: string; button: number }

export interface WheelSettings {
  padId: string; // "" = first connected device
  steer: SteerCal;
  throttle: AxisCal | null; // null = automatic detection
  brake: AxisCal | null;
  clutch: AxisCal | null; // null = no clutch pedal
  rotation: number; // degrees lock to lock of the physical wheel
  deadzone: number; // 0..0.2 of full lock
  linearity: number; // 1 = linear, above 1 = gentler around the centre
  vibration: number; // 0..1
  manual: boolean;
  clutchRequired: boolean;
  shifter: Record<string, ButtonBind>; // "1".."6" and "-1" for reverse
}

export const SHIFT_GEARS = [1, 2, 3, 4, 5, 6, -1];
export const ROTATIONS = [270, 360, 540, 900, 1080];
/** A real car turns about 2.5 wheel revolutions lock to lock. */
export const CAR_LOCK_DEGREES = 900;

// Logitech G29/G920 H-shifter buttons: gears 1-6 on 12-17, reverse on 18.
export const DEFAULT_WHEEL: WheelSettings = {
  padId: "", steer: { axis: 0, center: 0, right: 1 }, throttle: null, brake: null, clutch: null,
  rotation: 900, deadzone: 0.02, linearity: 1, vibration: 0.7, manual: false, clutchRequired: true,
  shifter: Object.fromEntries(SHIFT_GEARS.map((g, i) => [String(g), { padId: "", button: 12 + i }])),
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);

/** Merges stored settings over the defaults and clamps every number to its allowed range. */
export function sanitizeSettings(stored: unknown): WheelSettings {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<WheelSettings>;
  const d = DEFAULT_WHEEL;
  return {
    ...d, ...s,
    padId: typeof s.padId === "string" ? s.padId : "",
    steer: { ...d.steer, ...s.steer },
    rotation: num(s.rotation, d.rotation, 180, 1440),
    deadzone: num(s.deadzone, d.deadzone, 0, 0.2),
    linearity: num(s.linearity, d.linearity, 0.5, 2),
    vibration: num(s.vibration, d.vibration, 0, 1),
    manual: !!s.manual,
    clutchRequired: s.clutchRequired !== false,
    shifter: { ...d.shifter, ...s.shifter },
  };
}

/** Angle of the physical wheel in degrees, positive to the right. */
export function wheelDegrees(raw: number, s: WheelSettings): number {
  const span = s.steer.right - s.steer.center;
  return clamp(span === 0 ? 0 : (raw - s.steer.center) / span, -1, 1) * (s.rotation / 2);
}

/** Steering input -1..1: the car reaches full lock at 450° (or at the wheel's own limit if it turns less). */
export function steerValue(raw: number, s: WheelSettings): number {
  const lock = Math.min(s.rotation, CAR_LOCK_DEGREES) / 2;
  const v = clamp(wheelDegrees(raw, s) / lock, -1, 1);
  const a = Math.abs(v);
  if (a <= s.deadzone) return 0;
  return Math.sign(v) * Math.pow((a - s.deadzone) / (1 - s.deadzone), s.linearity);
}

export function pedalValue(raw: number, cal: AxisCal): number {
  const span = cal.pressed - cal.released;
  return span === 0 ? 0 : clamp((raw - cal.released) / span, 0, 1);
}

// --- Calibration: watch every axis for a few seconds while the driver moves one control and holds it. ---
export interface Detect { first: number[]; last: number[]; min: number[]; max: number[] }
export const startDetect = (axes: readonly number[]): Detect => ({ first: [...axes], last: [...axes], min: [...axes], max: [...axes] });
export function trackDetect(d: Detect, axes: readonly number[]) {
  axes.forEach((a, i) => {
    d.last[i] = a;
    d.min[i] = Math.min(d.min[i] ?? a, a);
    d.max[i] = Math.max(d.max[i] ?? a, a);
    d.first[i] ??= a;
  });
}
function movedAxis(d: Detect): number {
  let best = -1, range = 0.3;
  d.min.forEach((lo, i) => { const r = (d.max[i] ?? lo) - lo; if (r > range) { range = r; best = i; } });
  return best;
}
/** The pedal is the axis that moved most; pressed is where it is held, released is the far end it came from. */
export function detectPedal(d: Detect): AxisCal | null {
  const axis = movedAxis(d);
  if (axis < 0) return null;
  const pressed = d.last[axis] ?? 0, lo = d.min[axis] ?? 0, hi = d.max[axis] ?? 0;
  const released = Math.abs(hi - pressed) > Math.abs(lo - pressed) ? hi : lo;
  return Math.abs(released - pressed) < 0.3 ? null : { axis, released, pressed };
}
/** The wheel starts centred and is held at full right lock. */
export function detectSteer(d: Detect): SteerCal | null {
  const axis = movedAxis(d);
  if (axis < 0) return null;
  const center = d.first[axis] ?? 0, right = d.last[axis] ?? 0;
  return Math.abs(right - center) < 0.3 ? null : { axis, center, right };
}

/** First button that is pressed now and was not pressed before, across all devices. */
export function newlyPressed(before: boolean[][], now: boolean[][]): { pad: number; button: number } | null {
  for (let p = 0; p < now.length; p++) {
    const button = (now[p] ?? []).findIndex((on, b) => on && !before[p]?.[b]);
    if (button >= 0) return { pad: p, button };
  }
  return null;
}

/** Gear the H-shifter lever sits in: 1-6, -1 for reverse, 0 for neutral (no gear button held). */
export function requestedGear(s: WheelSettings, wheelId: string, pads: { id: string; buttons: boolean[] }[]): number {
  for (const gear of SHIFT_GEARS) {
    const bind = s.shifter[String(gear)];
    if (!bind) continue;
    const pad = pads.find((p) => p.id === (bind.padId || wheelId));
    if (pad?.buttons[bind.button]) return gear;
  }
  return 0;
}

// --- Vibration ---
export type PulseKind = "hump" | "pothole" | "crash";
/** One-off jolt strength 0..1 for driving over something at `speed` m/s. */
export function bumpPulse(kind: PulseKind, speed: number): number {
  const s = Math.abs(speed);
  if (kind === "crash") return clamp(0.5 + s / 10, 0, 1);
  return kind === "hump" ? clamp(0.35 + s / 15, 0, 1) : clamp(0.3 + s / 20, 0, 1);
}
export interface FeedbackState { pulse: number; curb: boolean; slip: number; grind: boolean; speed: number }
/** Rumble motor levels: strong = jolts and curb, weak = tyre slip and gear grinding. Zero when vibration is off. */
export function rumbleLevel(f: FeedbackState, strength: number): { strong: number; weak: number } {
  const moving = Math.abs(f.speed) > 0.5;
  const curb = f.curb && moving ? clamp(0.25 + Math.abs(f.speed) / 30, 0, 1) : 0;
  const strong = Math.max(f.pulse, curb * 0.8);
  const weak = Math.max(f.slip * 0.8, curb * 0.5, f.pulse * 0.6, f.grind ? 0.7 : 0);
  return { strong: clamp(strong * strength, 0, 1), weak: clamp(weak * strength, 0, 1) };
}
