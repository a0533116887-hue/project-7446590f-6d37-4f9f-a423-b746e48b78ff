// Speed humps and potholes: where they are and whether the car is on one. Pure rules only.
import { CELL, GRID } from "./world";
import { REAL_MAPS, type RealMapId, type Segment } from "./realMap";

export type BumpKind = "hump" | "pothole";
/** rot is a three.js rotation.y: local x runs across the road, local z along it. */
export interface Bump { kind: BumpKind; x: number; z: number; rot: number; width: number }

export function gridBumps(): Bump[] {
  const out: Bump[] = [];
  for (let i = -GRID + 1; i < GRID; i++)
    for (let j = -GRID; j < GRID; j++) {
      const k = (((i * 7 + j * 3) % 4) + 4) % 4, mid = j * CELL + CELL / 2;
      if (k === 0) out.push({ kind: "hump", x: i * CELL, z: mid, rot: 0, width: 14 });
      if (k === 2) out.push({ kind: "hump", x: mid, z: i * CELL, rot: Math.PI / 2, width: 14 });
      if (k === 1) out.push({ kind: "pothole", x: i * CELL + 3.2, z: mid + 8, rot: 0, width: 1.5 });
    }
  return out;
}

/** Humps on residential streets and potholes on the rest, mid-segment so junctions stay clear. */
export function realBumps(segments: Segment[]): Bump[] {
  const out: Bump[] = [];
  let k = 0;
  for (const s of segments) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    if (!s.name || Math.hypot(dx, dz) < 35) continue;
    k++;
    const rot = Math.atan2(dx, dz), side = s.half * 0.4;
    const at = (t: number, off: number) => ({ x: s.ax + dx * t + Math.cos(rot) * off, z: s.az + dz * t - Math.sin(rot) * off });
    if (k % 5 === 0 && s.half < 4.5) out.push({ kind: "hump", ...at(0.5, 0), rot, width: s.half * 2 });
    else if (k % 5 === 0 || k % 5 === 3) out.push({ kind: "pothole", ...at(0.35, side), rot, width: 1.5 });
  }
  return out;
}

/** Index of the bump under the car, or -1. */
export function bumpAt(p: { x: number; z: number }, bumps: Bump[]): number {
  return bumps.findIndex((b) => {
    const dx = p.x - b.x, dz = p.z - b.z;
    if (b.kind === "pothole") return Math.hypot(dx, dz) < 1.3;
    const across = dx * Math.cos(b.rot) - dz * Math.sin(b.rot), along = dx * Math.sin(b.rot) + dz * Math.cos(b.rot);
    return Math.abs(along) < 1 && Math.abs(across) < b.width / 2;
  });
}

const cache = new Map<string, Bump[]>();
export function bumpsFor(map: "grid" | RealMapId): Bump[] {
  let list = cache.get(map);
  if (!list) { list = map === "grid" ? gridBumps() : realBumps(REAL_MAPS[map].segments); cache.set(map, list); }
  return list;
}
