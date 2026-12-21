import { describe, expect, it } from "vitest";
import { checkpointReached, selectRewindPoint, STAGES } from "@/game/routes";

describe("driving stages", () => {
  it("advances only when the car reaches the current checkpoint", () => {
    const stage = STAGES.find((s) => s.name === "מסלול ברחובות העיר")!;
    expect(checkpointReached({ x: 0, z: -50 }, stage, 0)).toBe(true);
    expect(checkpointReached({ x: 0, z: -70 }, stage, 0)).toBe(false);
    expect(checkpointReached({ x: 0, z: -50 }, stage, 1)).toBe(false);
  });

  it("rewinds about three seconds when enough history exists", () => {
    const points = Array.from({ length: 61 }, (_, i) => ({ x: i, z: 0, heading: 0 }));
    expect(selectRewindPoint(points)?.x).toBe(30);
  });

  it("uses the oldest safe position when the drive just started", () => {
    const points = [{ x: 1, z: 2, heading: 0 }, { x: 2, z: 3, heading: 0 }];
    expect(selectRewindPoint(points)).toEqual(points[0]);
    expect(selectRewindPoint([])).toBeNull();
  });
});
