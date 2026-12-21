import { describe, expect, it } from "vitest";
import { instructionFor, maneuverAt, navigate, signalAhead } from "@/game/navigation";

describe("navigation guidance", () => {
  it("names left, right, straight and arrival turns", () => {
    const from = { x: 0, z: 0 }, at = { x: 0, z: -50 };
    expect(maneuverAt(from, at, { x: -50, z: -50 })).toBe("left");
    expect(maneuverAt(from, at, { x: 50, z: -50 })).toBe("right");
    expect(maneuverAt(from, at, { x: 0, z: -100 })).toBe("straight");
    expect(maneuverAt(from, at, undefined)).toBe("arrive");
  });

  it("gives Hebrew instructions with rounded distances", () => {
    expect(instructionFor("right", 83)).toBe("בעוד 80 מ׳ פנה ימינה");
    expect(instructionFor("arrive", 10)).toBe("הגעת ליעד");
  });

  it("adds remaining route legs to the total distance", () => {
    const nav = navigate({ x: 0, z: 0, heading: 0, speed: 0 }, { x: 0, z: 20 }, [{ x: 0, z: -50 }, { x: -50, z: -50 }], 0);
    expect(nav?.distance).toBe(50);
    expect(nav?.remaining).toBe(100);
    expect(nav?.maneuver).toBe("left");
  });

  it("warns about a traffic light only when one is ahead", () => {
    expect(signalAhead({ x: 3, z: 30, heading: 0 })).toBe(true);
    expect(signalAhead({ x: 3, z: 110, heading: Math.PI })).toBe(false);
  });

  it("on real streets warns only near a junction that really has a light", () => {
    const lights = [{ x: 4, z: -40 }];
    expect(signalAhead({ x: 0, z: 0, heading: 0 }, 60, lights)).toBe(true);
    expect(signalAhead({ x: 0, z: 0, heading: 0 }, 60, [])).toBe(false);
    expect(signalAhead({ x: 0, z: -200, heading: 0 }, 60, lights)).toBe(false);
  });
});
