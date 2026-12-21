// Car models and tuning: turns a chosen car (power, drive, feel) into the numbers the physics uses. Pure rules only.
export const ROLL = 0.12; // rolling resistance, m/s^2
export const DRAG = 0.0003; // air drag per (m/s)^2
const G = 9.81, HP_TO_W = 745.7;

export type Drive = "FWD" | "RWD" | "AWD";
export type Feel = "comfort" | "sport";
export type EngineKind = "petrol" | "electric" | "turbo";
export type ModelId = "toyota" | "tesla" | "mercedes";
export const HP_MIN = 100, HP_MAX = 650;

export interface CarSpec { model: ModelId; hp: number; drive: Drive; feel: Feel; color: string }
export interface CarModel { name: string; tagline: string; engine: EngineKind; mass: number; preset: Omit<CarSpec, "model"> }

export const COLORS = [
  { name: "לבן", hex: "#f1f1ee" }, { name: "שחור", hex: "#121315" }, { name: "אפור מטאלי", hex: "#7c8188" },
  { name: "כחול", hex: "#1d4e9e" }, { name: "אדום", hex: "#b4161b" },
];

export const MODELS: Record<ModelId, CarModel> = {
  toyota: { name: "טויוטה קורולה", tagline: "משפחתית אמינה, רכה ונוחה לעיר", engine: "petrol", mass: 1400, preset: { hp: 140, drive: "FWD", feel: "comfort", color: "#f1f1ee" } },
  tesla: { name: "טסלה מודל 3", tagline: "חשמלית כפולת מנועים עם מומנט מיידי", engine: "electric", mass: 1850, preset: { hp: 450, drive: "AWD", feel: "sport", color: "#b4161b" } },
  mercedes: { name: "מרצדס ספורט-סלון", tagline: "טורבו חד, אחיזה הדוקה וצליל עמוק", engine: "turbo", mass: 1700, preset: { hp: 300, drive: "RWD", feel: "sport", color: "#121315" } },
};
export const MODEL_IDS = Object.keys(MODELS) as ModelId[];
export const presetSpec = (model: ModelId): CarSpec => ({ model, ...MODELS[model].preset });

/** Restores a saved car choice, falling back to the Toyota preset for anything invalid. */
export function sanitizeSpec(stored: unknown): CarSpec {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<CarSpec>;
  const base = presetSpec(s.model && s.model in MODELS ? s.model : "toyota");
  return {
    model: base.model,
    hp: typeof s.hp === "number" && Number.isFinite(s.hp) ? Math.min(HP_MAX, Math.max(HP_MIN, Math.round(s.hp))) : base.hp,
    drive: s.drive === "FWD" || s.drive === "RWD" || s.drive === "AWD" ? s.drive : base.drive,
    feel: s.feel === "comfort" || s.feel === "sport" ? s.feel : base.feel,
    color: COLORS.some((c) => c.hex === s.color) ? s.color! : base.color,
  };
}

export interface CarTune {
  power: number; // W per kg reaching the wheels
  traction: number; // strongest launch acceleration the driven wheels can hold, m/s^2
  topSpeed: number; // m/s
  grip: number; // cornering limit, m/s^2
  steerRate: number; // how fast the wheels follow the steering input
  steerFade: number; // how much steering lock is reduced with speed
  response: number; // how fast engine output follows the gas pedal
  regen: number; // deceleration when lifting off the gas (electric), m/s^2
  brake: number; // m/s^2 at full brake
  drive: Drive;
  electric: boolean;
}

const TRACTION: Record<Drive, number> = { FWD: 0.55, RWD: 0.65, AWD: 0.95 };

export function tuneOf(spec: CarSpec): CarTune {
  const model = MODELS[spec.model], electric = model.engine === "electric", sport = spec.feel === "sport";
  const power = (spec.hp * HP_TO_W * (electric ? 0.9 : 0.8)) / model.mass;
  // Top speed is where engine power equals rolling resistance plus air drag.
  let lo = 5, hi = 150;
  for (let i = 0; i < 40; i++) { const v = (lo + hi) / 2; if (power / v > ROLL + DRAG * v * v) lo = v; else hi = v; }
  return {
    power, topSpeed: lo, drive: spec.drive, electric,
    traction: G * TRACTION[spec.drive],
    grip: (sport ? 9.4 : 7.8) + (spec.drive === "AWD" ? 0.4 : 0),
    steerRate: sport ? 9 : 5,
    steerFade: sport ? 0.035 : 0.045,
    response: (electric ? 20 : model.engine === "turbo" ? 10 : 4) * (sport ? 1.25 : 1),
    regen: electric ? 1.8 : 0,
    brake: sport ? 12 : 11,
  };
}

/** Forward pull in m/s^2 at speed v with the gas fully down: limited by tyre traction, then by engine power. */
export const pullAt = (t: CarTune, v: number) => Math.min(t.traction, t.power / Math.max(Math.abs(v), 1));

/** Figures shown on the car cards. */
export function carStats(spec: CarSpec): { hp: number; zeroTo100: number; topKmh: number } {
  const t = tuneOf(spec);
  let v = 0, time = 0;
  while (v < 100 / 3.6 && time < 60) { v += (pullAt(t, v) - ROLL - DRAG * v * v) * 0.01; time += 0.01; }
  return { hp: spec.hp, zeroTo100: Math.round(time * 10) / 10, topKmh: Math.round((t.topSpeed * 3.6) / 5) * 5 };
}

export const DEFAULT_TUNE = tuneOf(presetSpec("toyota"));
