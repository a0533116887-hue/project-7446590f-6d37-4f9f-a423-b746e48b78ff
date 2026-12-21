import { describe, expect, it } from "vitest";
import { collideReal, nearestRoad, type Segment } from "../game/realMap";

const road: Segment[] = [{ ax: 0, az: 0, bx: 100, bz: 0, half: 5, name: "דיזנגוף" }];

describe("real streets", () => {
  it("lets the car drive on the road", () => {
    const p = { x: 50, z: 3 };
    expect(collideReal(p, road)).toBe(false);
    expect(nearestRoad(p, road).name).toBe("דיזנגוף");
  });
  it("stops the car at the curb when it leaves the road", () => {
    const p = { x: 50, z: 12 };
    expect(collideReal(p, road)).toBe(true);
    expect(p.z).toBeCloseTo(5);
  });
});

import { curbSignals, REAL_MAPS, streetRoute } from "../game/realMap";
import { STAGES } from "../game/routes";
it("the drive starts in Bnei Brak on Kahaneman street", () => {
  expect(STAGES[0]!.map).toBe("bnei-brak");
  expect(REAL_MAPS["bnei-brak"].streets[0]).toBe("הרב כהנמן");
  const start = STAGES[0]!.start;
  expect(nearestRoad(start, REAL_MAPS["bnei-brak"].segments).name).toBe("הרב כהנמן");
});
it("every offered start street gives a route on that street", () => {
  for (const m of Object.values(REAL_MAPS)) for (const street of m.streets) {
    const r = streetRoute(m.roads, street)!;
    expect(r.checkpoints.length).toBeGreaterThan(0);
    expect(nearestRoad(r.start, m.segments).margin).toBeGreaterThan(0);
  }
});
it("traffic lights stand beside the road, never on it and never doubled", () => {
  const kept = curbSignals([{ x: 50, z: 5.8 }, { x: 50, z: 6.5 }, { x: 50, z: 1 }, { x: 80, z: -5.8 }], road);
  expect(kept).toEqual([{ x: 50, z: 5.8 }, { x: 80, z: -5.8 }]);
  for (const m of Object.values(REAL_MAPS)) for (const s of m.signals) expect(nearestRoad(s, m.segments).margin).toBeLessThan(0);
});
