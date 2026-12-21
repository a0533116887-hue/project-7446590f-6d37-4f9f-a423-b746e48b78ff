// Pure turn-by-turn navigation rules for the Waze-style guidance screen.
import type { RoadPoint } from "./routes";
import { CELL } from "./world";

export type Maneuver = "left" | "right" | "straight" | "arrive";

export interface NavInfo {
  maneuver: Maneuver;
  distance: number; // metres to the next manoeuvre
  remaining: number; // metres to the destination
  etaSeconds: number;
  instruction: string;
  signalAhead: boolean;
}

/** Turn at `at` when arriving from `from` and continuing to `to` (forward is -z, right is +x). */
export function maneuverAt(from: RoadPoint, at: RoadPoint, to: RoadPoint | undefined): Maneuver {
  if (!to) return "arrive";
  const ax = at.x - from.x, az = at.z - from.z, bx = to.x - at.x, bz = to.z - at.z;
  const cross = ax * bz - az * bx;
  const dot = ax * bx + az * bz;
  const len = Math.hypot(ax, az) * Math.hypot(bx, bz) || 1;
  if (Math.abs(cross) / len < 0.5 && dot > 0) return "straight";
  return cross > 0 ? "right" : "left";
}

export function roundDistance(m: number): number {
  if (m >= 1000) return Math.round(m / 100) * 100;
  if (m >= 100) return Math.round(m / 50) * 50;
  return Math.max(10, Math.round(m / 10) * 10);
}

export function formatDistance(m: number): string {
  const r = roundDistance(m);
  return r >= 1000 ? `${(r / 1000).toFixed(1)} ק״מ` : `${r} מ׳`;
}

export function instructionFor(maneuver: Maneuver, distance: number): string {
  const d = formatDistance(distance);
  if (maneuver === "arrive") return distance < 25 ? "הגעת ליעד" : `בעוד ${d} תגיע ליעד`;
  const verb = maneuver === "left" ? "פנה שמאלה" : maneuver === "right" ? "פנה ימינה" : "המשך ישר בצומת";
  return `בעוד ${d} ${verb}`;
}

const GRID_SIGNALS: RoadPoint[] = [-2, -1, 0, 1, 2].flatMap((i) => [-2, -1, 0, 1, 2].map((j) => ({ x: i * CELL, z: j * CELL })));

/** True when one of `signals` (default: the grid city's junctions) is ahead of the car in its lane. */
export function signalAhead(car: RoadPoint & { heading: number }, range = 60, signals: RoadPoint[] = GRID_SIGNALS): boolean {
  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
  for (const s of signals) {
    const dx = s.x - car.x, dz = s.z - car.z;
    const along = dx * fx + dz * fz;
    const side = Math.abs(dx * fz - dz * fx);
    if (along > 8 && along < range && side < 6) return true;
  }
  return false;
}

export function navigate(
  car: RoadPoint & { heading: number; speed: number },
  previous: RoadPoint,
  checkpoints: RoadPoint[],
  index: number,
): NavInfo | null {
  const target = checkpoints[index];
  if (!target) return null;
  const distance = Math.hypot(target.x - car.x, target.z - car.z);
  let remaining = distance;
  for (let i = index; i < checkpoints.length - 1; i++) {
    const a = checkpoints[i]!, b = checkpoints[i + 1]!;
    remaining += Math.hypot(b.x - a.x, b.z - a.z);
  }
  const maneuver = maneuverAt(previous, target, checkpoints[index + 1]);
  const pace = Math.max(Math.abs(car.speed), 30 / 3.6);
  return { maneuver, distance, remaining, etaSeconds: remaining / pace, instruction: instructionFor(maneuver, distance), signalAhead: signalAhead(car) };
}
