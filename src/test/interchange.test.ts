import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { ChunkStore } from "../game/chunkStore";
import { along, besideRamp, railOffset } from "../game/highway";
import { stationOf } from "../game/chunks";
import { collideReal, LEVEL_GAP, nearestRoad, REAL_MAPS } from "../game/realMap";
import { highwayStage, ROADS } from "../game/routes";
import type { Ramp, RoadChunk } from "../game/chunks";

const road = ROADS["4"];
const store = new ChunkStore(road, async (_r, id) => JSON.parse(readFileSync(`public/roads/4/${id}.json`, "utf8")) as RoadChunk, REAL_MAPS["bnei-brak"].segments);
const STREET = "הרב כהנמן";
const STEP = 0.25; // metres of height the car may gain in half a metre: more would feel like a kerb

/** The ramp pieces from the city street to the carriageway, joined end to start. */
function chain(name: string): Ramp[] {
  const out = [store.ramps.find((r) => r.name === STREET)!];
  for (;;) {
    const end = out.at(-1)!.pts.at(-1)!;
    const next = store.ramps.find((r) => r.name === name && !out.includes(r) && r.pts[0]![0] === end[0] && r.pts[0]![1] === end[1]);
    if (!next) return out;
    out.push(next);
  }
}

/** Drives the centre line of the pieces in half-metre steps, the way the game moves the car. */
function drive(pieces: Ramp[]) {
  const car = { x: pieces[0]!.pts[0]![0], z: pieces[0]!.pts[0]![1], y: 0 };
  let hits = 0, step = 0, top = 0;
  for (const piece of pieces) for (let i = 1; i < piece.pts.length; i++) {
    const a = piece.pts[i - 1]!, b = piece.pts[i]!, n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
    for (let k = 1; k <= n; k++) {
      const was = car.y;
      car.x = a[0] + ((b[0] - a[0]) * k) / n; car.z = a[1] + ((b[1] - a[1]) * k) / n;
      if (collideReal(car, store.segments)) hits++;
      step = Math.max(step, Math.abs(car.y - was)); top = Math.max(top, car.y);
    }
  }
  return { car, hits, step, top };
}

/** Metres to the right of the road's direction (the data runs south to north): positive is the northbound side. */
function sideOfRoad(p: { x: number; z: number }) {
  let best = { dist: Infinity, side: 0 };
  for (const c of store.loaded.values()) for (let i = 1; i < c.pts.length; i++) {
    const a = c.pts[i - 1]!, b = c.pts[i]!, dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (len * len)));
    const dist = Math.hypot(p.x - a[0] - dx * t, p.z - a[1] - dz * t);
    if (dist < best.dist) best = { dist, side: ((p.x - a[0]) * -dz + (p.z - a[1]) * dx) / len };
  }
  return best.side;
}

beforeAll(async () => {
  store.update(highwayStage("city-north").start);
  await new Promise((r) => setTimeout(r, 30));
});

describe("Givat Shmuel interchange: from Kahnaman street onto Route 4", () => {
  it("names the drive after the real interchange, not Geha", () => {
    expect(highwayStage("north").name).toContain("גבעת שמואל");
    expect(highwayStage("north").name).not.toContain("גהה");
  });
  it("starts on Kahnaman street itself and leads to the ramps", () => {
    const stage = highwayStage("city-north"), first = chain("עלייה לכביש 4 צפון")[0]!.pts[0]!;
    expect(nearestRoad(stage.start, REAL_MAPS["bnei-brak"].segments).name).toBe(STREET);
    expect(stage.checkpoints.some((c) => Math.hypot(c.x - first[0], c.z - first[1]) < 40)).toBe(true);
  });
  it("climbs over the road on the bridge and merges northbound without a wall or a drop", () => {
    const r = drive(chain("עלייה לכביש 4 צפון"));
    expect(r.hits).toBe(0);
    expect(r.step).toBeLessThan(STEP);
    expect(r.top).toBeGreaterThan(5);
    expect(r.car.y).toBe(0);
    expect(sideOfRoad(r.car)).toBeGreaterThan(2);
    expect(sideOfRoad(r.car)).toBeLessThan(railOffset(3) + 2);
  });
  it("merges northbound into the right lane, not the middle one", () => {
    const merge = chain("עלייה לכביש 4 צפון").at(-1)!, sides = merge.pts.map(([x, z]) => sideOfRoad({ x, z }));
    expect(Math.abs(sides.at(-1)! - 10)).toBeLessThan(1); // middle of the rightmost of three 3.6 m lanes
    for (let i = 1; i < sides.length; i++) expect(sides[i]!).toBeLessThanOrEqual(sides[i - 1]! + 0.15); // only ever eases inward
  });
  it("keeps the right lane clear for 300 m after the northbound merge", () => {
    const end = chain("עלייה לכביש 4 צפון").at(-1)!.pts.at(-1)!;
    const s0 = stationOf(road, { x: end[0], z: end[1] }).s;
    let checked = 0;
    for (const c of store.loaded.values()) for (const f of along(c.pts, 2, 0)) {
      const s = stationOf(road, f).s;
      if (s < s0 || s > s0 + 300) continue;
      const car = { x: f.x + f.nx * 10, z: f.z + f.nz * 10, y: 0 };
      expect(collideReal(car, store.segments)).toBe(false);
      expect(car.y).toBe(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
  it("leaves Kahnaman street for the ramp with no step in the road, in any part of the lane", () => {
    // Rounded through the fork the way a car turns, then driven 10 cm at a time on the centre line and to either side of it.
    const pieces = chain("עלייה לכביש 4 צפון");
    let line: [number, number][] = [...pieces[0]!.pts.slice(-4), ...pieces[1]!.pts.slice(1, 8)].map((p) => [p[0], p[1]]);
    for (let round = 0; round < 3; round++) line = [line[0]!, ...line.slice(1).flatMap((b, i): [number, number][] => {
      const a = line[i]!;
      return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]];
    }), line.at(-1)!];
    for (const side of [0, -1.5, 1.5]) {
      const car = { x: line[0]![0], z: line[0]![1], y: 0 };
      let jump = 0, hits = 0;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!, b = line[i]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(len / 0.1);
        for (let k = 1; k <= n; k++) {
          const was = car.y;
          car.x = a[0] + ((b[0] - a[0]) * k) / n - ((b[1] - a[1]) / len) * side; car.z = a[1] + ((b[1] - a[1]) * k) / n + ((b[0] - a[0]) / len) * side;
          if (collideReal(car, store.segments)) hits++;
          if (i > 1 || k > 1) jump = Math.max(jump, Math.abs(car.y - was));
        }
      }
      expect(hits).toBe(0);
      expect(jump).toBeLessThan(0.03); // the old step was 0.17 m; a 9% climb is 0.009 m per 10 cm
      expect(car.y).toBeGreaterThan(1.5); // and it is really on the way up by the end
    }
  });
  it("keeps the ramp level until it has left the street, then climbs no steeper than 10%", () => {
    const ramp = chain("עלייה לכביש 4 צפון")[1]!, others = store.ramps.filter((r) => r !== ramp && r.drive);
    let steepest = 0, level = 0;
    for (let i = 1; i < ramp.pts.length; i++) {
      const a = ramp.pts[i - 1]!, b = ramp.pts[i]!, y = b[2] ?? 0;
      steepest = Math.max(steepest, Math.abs(y - (a[2] ?? 0)) / Math.hypot(b[0] - a[0], b[1] - a[1]));
      // Still within reach of a ground-level road beside it: it must be at ground level itself.
      const touching = others.some((o) => o.pts.some((q) => (q[2] ?? 0) < 2 && Math.hypot(q[0] - b[0], q[1] - b[1]) < (o.w + ramp.w) / 2));
      if (touching && y < LEVEL_GAP) { expect(y).toBe(0); level++; }
    }
    expect(level).toBeGreaterThan(0);
    expect(steepest).toBeLessThan(0.1);
  });
  it("stays on the ground and merges southbound", () => {
    const pieces = chain("עלייה לכביש 4 דרום"), r = drive(pieces);
    expect(r.hits).toBe(0);
    expect(r.top).toBe(0);
    expect(sideOfRoad(r.car)).toBeLessThan(-2);
    // The end of the ramp overlaps the outer lane, so the car can move over without leaving the asphalt.
    expect(sideOfRoad(r.car)).toBeGreaterThan(-railOffset(3) - pieces.at(-1)!.w / 2);
  });
  it("accelerates parallel to Route 4 south before tapering smoothly into its right lane", () => {
    const pieces = chain("עלייה לכביש 4 דרום"), merge = pieces.at(-1)!;
    expect(merge.merge).toBe(true);
    expect(merge.pts.length).toBe(26);
    const sides = merge.pts.map(([x, z]) => sideOfRoad({ x, z }));
    for (const side of sides.slice(0, 16)) expect(Math.abs(side - sides[0]!)).toBeLessThan(0.15);
    expect(sides.at(-1)).toBeCloseTo(-10, 0); // middle of the rightmost of three 3.6 m lanes
    expect(merge.widths?.at(-1)).toBe(3.6);
    for (let i = 16; i < sides.length; i++) {
      expect(sides[i]!).toBeGreaterThan(sides[i - 1]! - 0.15);
      expect(sides[i]! - sides[i - 1]!).toBeLessThan(1.4);
    }
    const result = drive(pieces);
    expect(result.hits).toBe(0);
    expect(result.top).toBe(0);
    expect(result.step).toBe(0);
    const target = highwayStage("city-south").checkpoints.at(-1)!;
    expect(Math.hypot(target.x - result.car.x, target.z - result.car.z)).toBeLessThan(0.1);
  });
  it("keeps the highway guardrail open throughout the southbound merging area", () => {
    const merge = chain("עלייה לכביש 4 דרום").at(-1)!;
    for (const [x, z] of merge.pts.slice(0, 21)) {
      // Move from the acceleration lane towards the highway's outside guardrail.
      const f = store.loaded.get(6)!;
      const near = along(f.pts, 1, 0).reduce((a, b) => Math.hypot(a.x-x, a.z-z) < Math.hypot(b.x-x, b.z-z) ? a : b);
      expect(besideRamp(near.x - near.nx * railOffset(3), near.z - near.nz * railOffset(3), store.ramps)).toBe(true);
    }
  });
  it("leaves the guardrail open where each ramp joins the road", () => {
    for (const name of ["עלייה לכביש 4 צפון", "עלייה לכביש 4 דרום"]) {
      const end = chain(name).at(-1)!.pts.at(-1)!;
      expect(besideRamp(end[0], end[1], store.ramps)).toBe(true);
    }
  });
  it("keeps a car on the road below at ground level under the bridge", () => {
    const bridge = chain("עלייה לכביש 4 צפון")[1]!, top = bridge.pts.reduce((a, b) => (Math.abs(sideOfRoad({ x: b[0], z: b[1] }) - 7) < Math.abs(sideOfRoad({ x: a[0], z: a[1] }) - 7) ? b : a));
    const below = { x: top[0], z: top[1], y: 0 }, above = { x: top[0], z: top[1], y: top[2] ?? 0 };
    collideReal(below, store.segments); collideReal(above, store.segments);
    expect(below.y).toBe(0);
    expect(above.y).toBeGreaterThan(5);
  });
  it("does not lift a car in the outer lane onto the ramp that comes down beside it", () => {
    let lifted = 0;
    for (const c of store.loaded.values()) for (const side of [1, -1]) for (const f of along(c.pts, 2, 0)) {
      const car = { x: f.x + f.nx * 12.5 * side, z: f.z + f.nz * 12.5 * side, y: 0 };
      collideReal(car, store.segments);
      lifted = Math.max(lifted, car.y);
    }
    expect(lifted).toBeLessThan(STEP);
  });
});


