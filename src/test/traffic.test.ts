import { describe, expect, it } from "vitest";
import { trafficPhase } from "@/game/traffic";

describe("Israeli traffic-signal cycle", () => {
  it("uses red and amber together before green", () => {
    expect(trafficPhase(23, "NS")).toBe("red-amber");
    expect(trafficPhase(0, "NS")).toBe("green");
    expect(trafficPhase(8, "NS")).toBe("amber");
    expect(trafficPhase(10, "NS")).toBe("red");
  });

  it("never gives both road directions green at once", () => {
    for (let time = 0; time < 48; time += 0.25) {
      const ns = trafficPhase(time, "NS");
      const ew = trafficPhase(time, "EW");
      expect(ns === "green" && ew === "green").toBe(false);
      expect(ns === "amber" && ew === "green").toBe(false);
      expect(ns === "green" && ew === "amber").toBe(false);
    }
  });
});
