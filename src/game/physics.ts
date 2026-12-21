// Plain-TS vehicle model: no React / three imports.
import { DEFAULT_TUNE, DRAG, pullAt, ROLL, type CarTune } from "./vehicles";

export const MAX_STEER = 0.6; // rad
export const WHEELBASE = 2.7; // m
export const MAX_REVERSE = 8;
export const REVERSE_PULL = 3.75; // m/s^2
export const GEAR_TOPS = [0, 12, 21, 30, 39, 48, 60];
export const IDLE_RPM = 800;
export const MAX_RPM = 6800;
export const REVERSE_HOLD_SECONDS = 0.7;
const REVERSE_ENGAGE_SPEED = 0.2;
/** How far the clutch pedal must be pressed before the H-shifter will take a gear. */
export const CLUTCH_SHIFT = 0.6;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export type Gear = "P" | "R" | "N" | "D";

export interface Input {
  throttle: number;
  brake: number;
  steer: number; // -1 left .. 1 right
  handbrake: boolean;
  clutch?: number; // 0 released .. 1 pressed; only used with the manual gearbox
}

export interface CarState {
  x: number;
  z: number;
  y: number; // height of the road under the car: 0 on the ground, more on a ramp or bridge
  heading: number; // three.js rotation.y; forward = (-sin h, -cos h)
  speed: number;
  steerAngle: number;
  gear: Gear;
  autoGear: number;
  rpm: number;
  odometer: number;
  brakeHold: number;
  reverseAssist: boolean;
  autoReverse: boolean; // reverse was engaged by holding the brake, so the gas returns to drive
  braking: boolean;
  tune: CarTune; // the chosen car's performance
  pedal: number; // engine output 0..1, following the gas pedal at the car's response rate
  manual: boolean; // gears come from the H-shifter; autoGear holds the selected gear
  grind: number; // seconds left of gear grinding after a shift without the clutch
  slip: number; // 0..1 how much the tyres are sliding
}

export const createCar = (): CarState => ({
  x: 0, z: 0, y: 0, heading: 0, speed: 0, steerAngle: 0, gear: "P", autoGear: 1, rpm: IDLE_RPM, odometer: 0,
  brakeHold: 0, reverseAssist: false, autoReverse: false, braking: false,
  tune: DEFAULT_TUNE, pedal: 0, manual: false, grind: 0, slip: 0,
});

/** Top speed of gear i: the gear ladder is stretched to the car's own top speed. */
const top = (c: CarState, i: number) => ((GEAR_TOPS[i] ?? 60) / 60) * c.tune.topSpeed;

export function selectGear(c: CarState, gear: Gear) {
  c.gear = gear;
  c.brakeHold = 0;
  c.reverseAssist = false;
  c.autoReverse = false;
}

/** Moves the H-shifter to `requested` (1-6, -1 reverse, 0 neutral). Without the clutch the gear grinds and stays out. */
export function shiftManual(c: CarState, requested: number, clutch: number, clutchRequired = true) {
  c.manual = true;
  const current = c.gear === "D" ? c.autoGear : c.gear === "R" ? -1 : 0;
  if (requested === current) return;
  c.brakeHold = 0;
  c.reverseAssist = false;
  c.autoReverse = false;
  const wrongWay = (requested < 0 && c.speed > 1) || (requested > 0 && c.speed < -1);
  if (requested !== 0 && ((clutchRequired && clutch < CLUTCH_SHIFT) || wrongWay)) {
    c.gear = "N";
    c.autoGear = 1;
    c.grind = 0.3;
    return;
  }
  c.gear = requested > 0 ? "D" : requested < 0 ? "R" : "N";
  c.autoGear = requested > 0 ? requested : 1;
}

export function stepCar(c: CarState, inp: Input, dt: number) {
  const t = c.tune;
  const speedFactor = 1 / (1 + Math.abs(c.speed) * t.steerFade);
  const target = inp.steer * MAX_STEER * speedFactor;
  c.steerAngle += (target - c.steerAngle) * Math.min(1, dt * t.steerRate);
  c.pedal += (inp.throttle - c.pedal) * Math.min(1, dt * t.response);
  if (inp.throttle < 0.02 && c.pedal < 0.02) c.pedal = 0;

  const brakeHeld = inp.brake > 0.5 && inp.throttle < 0.1;
  const assistAvailable = !c.manual && (c.gear === "D" || c.gear === "R");
  // Clutch bite: fully engaged up to a quarter of pedal travel, fully open from 85%.
  const bite = c.manual ? clamp01((0.85 - (inp.clutch ?? 0)) / 0.6) : 1;
  if (assistAvailable && brakeHeld && Math.abs(c.speed) <= REVERSE_ENGAGE_SPEED) c.brakeHold += dt;
  else if (!brakeHeld || !assistAvailable) c.brakeHold = 0;
  if (assistAvailable && c.brakeHold >= REVERSE_HOLD_SECONDS) {
    c.gear = "R";
    c.reverseAssist = true;
    c.autoReverse = true;
  }
  if (!brakeHeld || c.gear !== "R") c.reverseAssist = false;
  const reverseThrottle = c.reverseAssist ? inp.brake : 0;
  // After a held-brake reverse, the gas stops the car and puts it back in drive.
  let returnBrake = 0;
  if (c.autoReverse && c.gear === "R" && !brakeHeld && inp.throttle > 0.1) {
    if (Math.abs(c.speed) <= REVERSE_ENGAGE_SPEED) selectGear(c, "D");
    else returnBrake = inp.throttle;
  }
  const s0 = Math.abs(c.speed);
  // Electric cars slow down on their own when the gas is released.
  const regen = t.regen > 0 && c.gear === "D" && inp.throttle < 0.05 && s0 > 1.5 ? t.regen : 0;
  c.braking = (inp.brake > 0.05 && reverseThrottle === 0) || returnBrake > 0 || regen > 0;

  const pull = pullAt(t, s0);
  let acc = 0;
  if (c.gear === "D" && c.manual) {
    // A fixed gear: no pull past its top speed, and weak pull when the speed is too low for it.
    const g = c.autoGear;
    const torque = g > 1 ? Math.min(1, Math.max(0.2, s0 / (top(c, g - 1) * 0.6))) : 1;
    if (s0 < top(c, g)) acc = c.pedal * pull * torque * bite;
  } else if (c.gear === "D" && s0 < t.topSpeed) acc = c.pedal * pull;
  if (c.gear === "R" && c.speed > -MAX_REVERSE) acc = returnBrake > 0 ? 0 : -Math.max(inp.throttle, reverseThrottle) * Math.min(pull, REVERSE_PULL) * bite;
  let decel = (reverseThrottle > 0 ? 0 : Math.max(inp.brake, returnBrake) * t.brake) + ROLL + DRAG * c.speed * c.speed + regen;
  if (inp.handbrake || c.gear === "P") decel += t.brake * 1.2;
  if (c.manual && inp.throttle < 0.05 && (c.gear === "D" || c.gear === "R")) decel += bite * (1.3 - c.autoGear * 0.15); // engine braking
  let v = c.speed + acc * dt;
  const dv = decel * dt;
  if (Math.abs(v) <= dv) v = 0;
  else v -= Math.sign(v) * dv;
  if (c.gear === "D" && v < 0) v = 0;
  if (c.gear === "R" && v > 0) v = 0;
  c.speed = v;

  // Cornering is limited by tyre grip: past the limit the car runs wide instead of turning tighter.
  let yawRate = (c.speed / WHEELBASE) * Math.tan(c.steerAngle);
  const powerOn = c.gear === "D" ? c.pedal : 0;
  const grip = t.grip * (t.drive === "FWD" ? 1 - 0.25 * powerOn : 1); // front-drive pushes wide under power
  const lateral = Math.abs(c.speed * yawRate);
  let over = 0;
  if (lateral > grip) { over = clamp01((lateral - grip) / grip); yawRate *= grip / lateral; }
  if (t.drive === "RWD" && Math.abs(c.speed) > 3) yawRate *= 1 + 0.2 * powerOn * clamp01(lateral / grip); // rear-drive tightens the turn under power
  c.heading -= yawRate * dt;
  c.x += -Math.sin(c.heading) * c.speed * dt;
  c.z += -Math.cos(c.heading) * c.speed * dt;
  c.odometer += Math.abs(c.speed * dt);

  const s = Math.abs(c.speed);
  const wheelspin = c.gear === "D" && c.pedal > 0.9 && bite > 0.5 && s > 0.1 && s < 8 && t.power / Math.max(s, 1) > t.traction * 1.15;
  c.slip = Math.max(
    inp.handbrake && s > 2 ? Math.min(1, s / 10) : 0,
    inp.brake > 0.9 && s > 10 ? 0.6 : 0,
    Math.min(1, over * 1.5),
    wheelspin ? 0.35 : 0,
  );
  c.grind = Math.max(0, c.grind - dt);
  if (t.electric) {
    // One gear: motor speed simply follows road speed.
    c.autoGear = 1;
    c.rpm = IDLE_RPM + (s / t.topSpeed) * (MAX_RPM - IDLE_RPM);
  } else if (c.gear === "D" && c.manual) {
    const tgt = bite > 0.5 ? IDLE_RPM + (s / top(c, c.autoGear)) * (MAX_RPM - IDLE_RPM) : IDLE_RPM + inp.throttle * 5000;
    c.rpm += (tgt - c.rpm) * Math.min(1, dt * 8);
  } else if (c.gear === "D") {
    if (c.autoGear < 6 && s > top(c, c.autoGear) * 0.92) c.autoGear++;
    else if (c.autoGear > 1 && s < top(c, c.autoGear - 1) * 0.7) c.autoGear--;
    const lo = top(c, c.autoGear - 1) * 0.6;
    const r = (s - lo) / (top(c, c.autoGear) - lo);
    c.rpm = IDLE_RPM + Math.max(0, r) * (MAX_RPM - IDLE_RPM) * 0.9 + inp.throttle * 400;
  } else {
    c.autoGear = 1;
    const tgt = c.gear === "R" ? IDLE_RPM + (s / MAX_REVERSE) * 3000 : IDLE_RPM + inp.throttle * 5000;
    c.rpm += (tgt - c.rpm) * Math.min(1, dt * 5);
  }
  c.rpm = Math.min(MAX_RPM, Math.max(IDLE_RPM, c.rpm));
}

export const kmh = (c: CarState) => Math.round(Math.abs(c.speed) * 3.6);
