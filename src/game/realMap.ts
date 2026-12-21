// Real streets of Elad and Bnei Brak (OpenStreetMap, ODbL). Pure rules only.
import elad from "./data/elad.json";
import bneiBrak from "./data/bnei-brak.json";
import type { RoadPoint } from "./routes";
import type { Signal } from "./TrafficLights";

export interface RealRoad { name: string; w: number; pts: [number, number][] }
export interface RealBuilding { h: number; pts: [number, number][] }
export type RealMapId = "elad" | "bnei-brak";
export interface RealRoute { street: string; start: RoadPoint & { heading: number }; checkpoints: RoadPoint[] }

const lengthOf = (pts: [number, number][]) => pts.slice(1).reduce((sum, b, i) => sum + Math.hypot(b[0] - pts[i]![0], b[1] - pts[i]![1]), 0);

/** Named streets to start from, longest first, with `first` (when present) at the top; at most 8. */
export function startStreets(roads: RealRoad[], first: string): string[] {
  const total = new Map<string, number>();
  for (const r of roads) if (r.name && r.w >= 7) total.set(r.name, (total.get(r.name) ?? 0) + lengthOf(r.pts));
  const sorted = [...total.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).filter((n) => n !== first);
  return [...(total.has(first) ? [first] : []), ...sorted].slice(0, 8);
}

/** Route along the longest stretch of `street`: start at its first point, a checkpoint about every 70 m. */
export function streetRoute(roads: RealRoad[], street: string): RealRoute | null {
  const ways = roads.filter((r) => r.name === street && r.pts.length > 1);
  if (!ways.length) return null;
  const pts = ways.reduce((a, b) => (lengthOf(b.pts) > lengthOf(a.pts) ? b : a)).pts;
  const checkpoints: RoadPoint[] = [];
  let acc = 0;
  pts.slice(1).forEach((b, i) => {
    acc += Math.hypot(b[0] - pts[i]![0], b[1] - pts[i]![1]);
    if (acc >= 70 || i === pts.length - 2) { checkpoints.push({ x: b[0], z: b[1] }); acc = 0; }
  });
  // Start 25 m into the street, clear of the junction it begins at, facing along it.
  let left = Math.min(25, lengthOf(pts) / 2), i = 0;
  while (i < pts.length - 2 && Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]) < left) {
    left -= Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]); i++;
  }
  const [a, b] = [pts[i]!, pts[i + 1]!];
  const dx = b[0] - a[0], dz = b[1] - a[1], t = left / (Math.hypot(dx, dz) || 1);
  return { street, start: { x: a[0] + dx * t, z: a[1] + dz * t, heading: Math.atan2(-dx, -dz) }, checkpoints };
}

/** A stretch of drivable road. Heights (ay, by) are set only on ramps and bridges; `limit` only where it differs from the city's. */
export interface Segment { ax: number; az: number; bx: number; bz: number; half: number; name: string; ay?: number; by?: number; limit?: number }
/** A road more than this far above or below the car is on another level (a bridge overhead, the road under it). */
export const LEVEL_GAP = 2.2;
function toSegments(roads: RealRoad[]): Segment[] {
  return roads.flatMap((r) => r.pts.slice(1).map((b, i) => {
  const a = r.pts[i]!;
    return { ax: a[0], az: a[1], bx: b[0], bz: b[1], half: r.w / 2, name: r.name };
  }));
}

/** Keeps only traffic lights that stand off every carriageway, one per spot (none in the middle of a road). */
export function curbSignals<T extends RoadPoint>(signals: T[], list: Segment[]): T[] {
  const kept: T[] = [];
  for (const s of signals) {
    if (nearestRoad(s, list).margin > -0.3) continue;
    if (kept.some((k) => Math.hypot(k.x - s.x, k.z - s.z) < 3)) continue;
    kept.push(s);
  }
  return kept;
}

function load(d: { roads: unknown; buildings: unknown; signals: unknown }, first: string) {
  const roads = d.roads as RealRoad[];
  const segments = toSegments(roads);
  return { roads, buildings: d.buildings as RealBuilding[], signals: curbSignals(d.signals as Signal[], segments), segments, streets: startStreets(roads, first) };
}
export const REAL_MAPS = { elad: load(elad, "רבן יוחנן בן זכאי"), "bnei-brak": load(bneiBrak, "הרב כהנמן") };

/** Closest road point to p, as the margin left before the curb (negative = off road). A point with a height only sees roads on its own level. */
export function nearestRoad(p: RoadPoint & { y?: number }, list: Segment[]) {
  let best: { margin: number; x: number; z: number; name: string; half: number; y: number; limit: number | undefined } = { margin: -Infinity, x: p.x, z: p.z, name: "", half: 0, y: 0, limit: undefined };
  for (const s of list) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = Math.max(0, Math.min(1, ((p.x - s.ax) * dx + (p.z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    const x = s.ax + dx * t, z = s.az + dz * t;
    const y = s.ay === undefined ? 0 : s.ay + ((s.by ?? s.ay) - s.ay) * t;
    if (p.y !== undefined && Math.abs(y - p.y) > LEVEL_GAP) continue;
    const margin = s.half - Math.hypot(p.x - x, p.z - z);
    if (margin > best.margin) best = { margin, x, z, name: s.name, half: s.half, y, limit: s.limit };
  }
  return best;
}

/** Keeps the car on the real streets (curb at road edge + 1 m) and on the surface of its own level; returns true on a hit. */
export function collideReal(p: RoadPoint & { y?: number }, list: Segment[], radius = 1): boolean {
  let near = nearestRoad(p, list);
  // Nothing on the car's level (it was moved by a restart or rewind): settle on whatever road is nearest.
  if (near.margin === -Infinity && p.y !== undefined) near = nearestRoad({ x: p.x, z: p.z }, list);
  if (p.y !== undefined && near.margin > -Infinity) p.y = near.y;
  const allowed = near.half + 1 - radius;
  const dx = p.x - near.x, dz = p.z - near.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= allowed) return false;
  p.x = near.x + (dx / dist) * allowed;
  p.z = near.z + (dz / dist) * allowed;
  return true;
}
