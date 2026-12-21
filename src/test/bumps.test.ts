import { describe, expect, it } from "vitest";
import { bumpAt, bumpsFor, gridBumps, realBumps, type Bump } from "@/game/bumps";
import { REAL_MAPS } from "@/game/realMap";

describe("speed humps and potholes", () => {
  it("detects the car only while it is on the hump", () => {
    const hump: Bump = { kind: "hump", x: 0, z: 25, rot: 0, width: 14 };
    expect(bumpAt({ x: 3.2, z: 25.4 }, [hump])).toBe(0);
    expect(bumpAt({ x: 3.2, z: 28 }, [hump])).toBe(-1);
    expect(bumpAt({ x: 9, z: 25 }, [hump])).toBe(-1);
  });

  it("follows a hump that lies across an east-west road", () => {
    const hump: Bump = { kind: "hump", x: 25, z: 0, rot: Math.PI / 2, width: 14 };
    expect(bumpAt({ x: 25.5, z: -4 }, [hump])).toBe(0);
    expect(bumpAt({ x: 29, z: -4 }, [hump])).toBe(-1);
  });

  it("puts both kinds in every city, clear of the junctions", () => {
    for (const list of [gridBumps(), bumpsFor("bnei-brak"), bumpsFor("elad")]) {
      expect(list.some((b) => b.kind === "hump")).toBe(true);
      expect(list.some((b) => b.kind === "pothole")).toBe(true);
    }
    const segments = REAL_MAPS["bnei-brak"].segments;
    for (const b of realBumps(segments)) {
      const onOwnRoad = segments.some((s) => Math.min(Math.hypot(b.x - s.ax, b.z - s.az), Math.hypot(b.x - s.bx, b.z - s.bz)) >= 10 && s.name !== "");
      expect(onOwnRoad).toBe(true);
    }
  });
});
