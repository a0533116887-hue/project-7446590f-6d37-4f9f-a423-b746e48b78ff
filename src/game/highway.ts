// Cross-section of a divided highway: where lane lines, the concrete wall, guardrails and lamp posts go. Pure rules only.
import { halfWidth, LANE, MEDIAN, undividedHalf, type Ramp, type RampPoint, type RoadChunk } from "./chunks";
import type { Segment } from "./realMap";

export const WALL_HALF = 0.3; // half the base width of the New Jersey wall on the median
export const CAR_HALF = 0.9; // half the width of the car body
export const LAMP_SPACING = 40;
export const POST_SPACING = 4;
/** Distance from the median to the guardrail at the outer edge of the shoulder. */
export const railOffset = (lanes: number) => halfWidth(lanes) - 0.2;

export type LineKind = "yellow" | "dashed" | "solid";
/** Painted lines of one carriageway, as distances from the median: yellow by the wall, dashes between lanes, solid white at the shoulder. */
export function laneMarkings(lanes: number): { offset: number; kind: LineKind }[] {
  const out: { offset: number; kind: LineKind }[] = [{ offset: MEDIAN - 0.2, kind: "yellow" }];
  for (let k = 1; k < lanes; k++) out.push({ offset: MEDIAN + k * LANE, kind: "dashed" });
  out.push({ offset: MEDIAN + lanes * LANE, kind: "solid" });
  return out;
}

/** Painted lines of a two-way road, as distances from its centre line: dashed centre line and solid white edges. */
export function undividedMarkings(): { offset: number; kind: LineKind }[] {
  return [{ offset: 0, kind: "dashed" }, { offset: LANE, kind: "solid" }, { offset: -LANE, kind: "solid" }];
}

/** The strip the car's centre may occupy on one carriageway: its body stops at the wall and at the guardrail. */
export function carriageway(lanes: number) {
  const inner = WALL_HALF + CAR_HALF, outer = railOffset(lanes) - CAR_HALF;
  return { centre: (inner + outer) / 2, half: (outer - inner) / 2 };
}

export interface Frame { x: number; z: number; nx: number; nz: number; y?: number }
/** Each point of a line with the unit vector pointing to the right of its direction, and its height on a ramp. */
export function frames(pts: RampPoint[]): (Frame & { y: number })[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], n = Math.hypot(dx, dz) || 1;
    return { x: p[0], z: p[1], nx: -dz / n, nz: dx / n, y: p[2] ?? 0 };
  });
}

/** Collision strips of a chunk: one per direction, so the wall between them cannot be crossed. */
export function carriagewaySegments(chunk: RoadChunk, lanes: number, name: string, limit?: number, undivided = false): Segment[] {
  const f = frames(chunk.pts);
  if (undivided) {
    // One strip across the whole road: the two directions share it and may cross the centre line.
    const half = undividedHalf - CAR_HALF;
    return f.slice(1).map((b, i) => {
      const a = f[i]!;
      return { ax: a.x, az: a.z, bx: b.x, bz: b.z, half, name, ...(limit ? { limit } : {}) };
    });
  }
  const { centre, half } = carriageway(lanes);
  return [1, -1].flatMap((side) => f.slice(1).map((b, i) => {
    const a = f[i]!, o = centre * side;
    return { ax: a.x + a.nx * o, az: a.z + a.nz * o, bx: b.x + b.nx * o, bz: b.z + b.nz * o, half, name, ...(limit ? { limit } : {}) };
  }));
}

export const RAMP_LIMIT = 60; // km/h on interchange ramps
/** The same ramp piece is stored with every chunk it runs beside; this tells the copies apart from other pieces. */
export const rampKey = (r: Ramp) => `${r.pts[0]?.join()}|${r.pts.at(-1)?.join()}|${r.pts.length}`;

export const rampWidth = (r: Ramp, i: number) => r.widths?.[i] ?? r.w;

/** Collision strip of a drivable ramp, with the height of each end so a bridge and the road under it stay apart. */
export function rampSegments(r: Ramp): Segment[] {
  if (!r.drive) return [];
  const half = Math.max(1.5, r.w / 2 - CAR_HALF);
  return r.pts.slice(1).map((b, i) => {
    const a = r.pts[i]!;
    const width = Math.min(rampWidth(r, i), rampWidth(r, i + 1));
    return { ax: a[0], az: a[1], bx: b[0], bz: b[1], half: r.widths ? Math.max(0.5, width / 2 - CAR_HALF) : half, name: r.name, ay: a[2] ?? 0, by: b[2] ?? 0, limit: RAMP_LIMIT };
  });
}

/** True where a ground-level ramp joins or leaves the carriageway at this spot, so no guardrail stands across it. */
export function besideRamp(x: number, z: number, ramps: Ramp[]): boolean {
  for (const r of ramps) {
    if (!r.drive) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1]!, b = r.pts[i]!;
      if ((r.free[i - 1] && r.free[i]) || (a[2] ?? 0) > 1 || (b[2] ?? 0) > 1) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const width = rampWidth(r, i - 1) + (rampWidth(r, i) - rampWidth(r, i - 1)) * t;
      if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < width / 2 + 0.6) return true;
    }
  }
  return false;
}

/** Evenly spaced spots along a line, `first` metres in and then every `spacing` metres. */
export function along(pts: [number, number][], spacing: number, first = spacing / 2) {
  const out: (Frame & { heading: number })[] = [];
  let next = first, acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) continue;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    for (; next <= acc + len; next += spacing) {
      const t = next - acc;
      out.push({ x: a[0] + dx * t, z: a[1] + dz * t, nx: -dz, nz: dx, heading: Math.atan2(-dx, -dz) });
    }
    acc += len;
  }
  return out;
}
