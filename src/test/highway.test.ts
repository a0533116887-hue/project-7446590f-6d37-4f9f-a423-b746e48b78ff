import { describe, expect, it } from "vitest";
import { along, carriagewaySegments, laneMarkings, LAMP_SPACING, WALL_HALF } from "../game/highway";
import { collideReal } from "../game/realMap";

const straight = { id: 0, pts: [[0, 0], [0, -500], [0, -1000]] as [number, number][] };

describe("highway cross-section", () => {
  it("paints dashes between lanes, a solid white edge line and a yellow line by the wall", () => {
    const three = laneMarkings(3), four = laneMarkings(4);
    expect(three.filter((m) => m.kind === "dashed").map((m) => m.offset)).toEqual([4.6, 8.2]);
    expect(four.filter((m) => m.kind === "dashed")).toHaveLength(3);
    expect(three.at(-1)).toEqual({ offset: 11.8, kind: "solid" });
    expect(four.at(-1)!.offset).toBeCloseTo(15.4);
    expect(three[0]).toEqual({ offset: 0.8, kind: "yellow" });
  });
  it("stands a lamp post about every 40 metres", () => {
    const lamps = along(straight.pts, LAMP_SPACING);
    expect(lamps).toHaveLength(25);
    expect(lamps[1]!.z - lamps[0]!.z).toBeCloseTo(-40);
  });
  it("stops a car at the concrete wall instead of letting it into oncoming traffic", () => {
    const segs = carriagewaySegments(straight, 3, "t");
    const car = { x: 5, z: -300 };
    let hit = false;
    for (let i = 0; i < 60; i++) { car.x -= 0.2; hit = collideReal(car, segs) || hit; }
    expect(hit).toBe(true);
    expect(car.x).toBeGreaterThan(WALL_HALF + 0.8);
  });
  it("stops a car at the guardrail on the outer edge", () => {
    const car = { x: 10, z: -300 };
    for (let i = 0; i < 60; i++) { car.x += 0.2; collideReal(car, carriagewaySegments(straight, 3, "t")); }
    expect(car.x).toBeLessThan(14.3);
  });
});
