// Which stretches of a long road must be loaded around the car. Pure rules only.
import type { RoadPoint } from "./routes";

export interface RoadManifest {
  id: string;
  name: string;
  length: number;
  /** Chunk boundary points along the median: chunk i runs from axis[i] to axis[i + 1]. */
  axis: [number, number][];
  chunks: { length: number; lanes: number; limit: number }[];
  /** The drive from the city street beside the road onto each carriageway, as points along the ramps. */
  access?: Partial<Record<"north" | "south", [number, number][]>>;
  /** A two-way single carriageway: one lane each way with no median wall; `axis` is its centre line. */
  undivided?: boolean;
}
/** A point of a ramp or bridge; the height is left out at ground level. */
export type RampPoint = [x: number, z: number, y?: number];
/** A piece of a ramp (drive) or of a bridge that only crosses over the road. */
export interface Ramp {
  name: string;
  w: number;
  /** Per-point asphalt width for a taper; omitted on constant-width ramps. */
  widths?: number[];
  /** Acceleration lane: open inner edge and continuous outer edge. */
  merge?: boolean;
  drive: boolean;
  pts: RampPoint[];
  /** 1 where the piece stands clear of the carriageway and of other ramps, so it has its own edges. */
  free: number[];
  /** 1 where the piece is a bridge deck. */
  span: number[];
  /** 1 for an end that leads nowhere. */
  caps: [number, number];
}
export interface RoadChunk { id: number; pts: [number, number][]; ramps?: Ramp[]; piers?: [number, number, number][] }

export const AHEAD = 2000; // metres loaded in front of the car
export const BEHIND = 500; // metres kept behind it
export const KEEP = 3000; // beyond this a loaded chunk is released

export const LANE = 3.6, SHOULDER = 2.5, MEDIAN = 1;
/** Half of the full road width (both carriageways) for a lane count per direction. */
export const halfWidth = (lanes: number) => lanes * LANE + SHOULDER + MEDIAN;
/** Distance from the median to the middle of lane `lane` (0 = fast lane, next to the median). */
export const laneOffset = (lane: number) => MEDIAN + (lane + 0.5) * LANE;
/** Narrow shoulder of a two-way road, outside each lane. */
export const UNDIVIDED_SHOULDER = 1.2;
/** Half the full width of a two-way road: one lane each way and the shoulder. */
export const undividedHalf = LANE + UNDIVIDED_SHOULDER;
/** Distance from the road's axis to the middle of the right-hand lane of a manifest's road. */
export const laneCentre = (m: RoadManifest) => (m.undivided ? LANE / 2 : laneOffset(1));
/** Half the full width of the road drawn for a chunk of that manifest. */
export const roadHalf = (m: RoadManifest, lanes: number) => (m.undivided ? undividedHalf : halfWidth(lanes));

/** Distance along the road (metres from its first point) of the spot nearest to p, and the road's direction there. */
export function stationOf(m: RoadManifest, p: RoadPoint) {
  let best = { s: 0, dist: Infinity, dx: 0, dz: -1, chunk: 0 };
  let start = 0;
  m.chunks.forEach((c, i) => {
    const a = m.axis[i]!, b = m.axis[i + 1]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / len2));
    const dist = Math.hypot(p.x - (a[0] + dx * t), p.z - (a[1] + dz * t));
    if (dist < best.dist) { const len = Math.sqrt(len2); best = { s: start + t * c.length, dist, dx: dx / len, dz: dz / len, chunk: i }; }
    start += c.length;
  });
  return best;
}

/** +1 when the car points towards the end of the road, -1 towards its start (forward is -z at heading 0). */
export function travelSign(m: RoadManifest, car: RoadPoint & { heading: number }): 1 | -1 {
  const at = stationOf(m, car);
  return -Math.sin(car.heading) * at.dx - Math.cos(car.heading) * at.dz >= 0 ? 1 : -1;
}

/** Chunks that overlap the window from BEHIND the car to AHEAD of it. */
export function neededChunks(m: RoadManifest, s: number, sign: 1 | -1): number[] {
  const from = sign > 0 ? s - BEHIND : s - AHEAD, to = sign > 0 ? s + AHEAD : s + BEHIND;
  const out: number[] = [];
  let start = 0;
  m.chunks.forEach((c, i) => {
    if (start < to && start + c.length > from) out.push(i);
    start += c.length;
  });
  return out;
}

/** Loaded chunks whose nearest end is more than KEEP metres from the car. */
export function staleChunks(m: RoadManifest, loaded: number[], s: number): number[] {
  const starts: number[] = [];
  let start = 0;
  for (const c of m.chunks) { starts.push(start); start += c.length; }
  return loaded.filter((i) => {
    const a = starts[i] ?? 0, b = a + (m.chunks[i]?.length ?? 0);
    return (s < a ? a - s : s > b ? s - b : 0) > KEEP;
  });
}

/** A point `offset` metres to the right of the road's direction at station s, facing along (sign +1) or against it. */
export function placeOnRoad(m: RoadManifest, s: number, offset: number, sign: 1 | -1) {
  let start = 0, i = 0;
  while (i < m.chunks.length - 1 && s > start + m.chunks[i]!.length) { start += m.chunks[i]!.length; i++; }
  const a = m.axis[i]!, b = m.axis[i + 1]!, t = Math.max(0, Math.min(1, (s - start) / m.chunks[i]!.length));
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const dx = ((b[0] - a[0]) / len) * sign, dz = ((b[1] - a[1]) / len) * sign;
  return { x: a[0] + (b[0] - a[0]) * t - dz * offset, z: a[1] + (b[1] - a[1]) * t + dx * offset, heading: Math.atan2(-dx, -dz) };
}
