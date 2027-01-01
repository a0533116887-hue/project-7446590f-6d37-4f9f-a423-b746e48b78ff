import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RoadChunk } from "../game/chunks";
import { REAL_MAPS, streetRoute } from "../game/realMap";
import { ROADS } from "../game/routes";

const map = REAL_MAPS.elad;
const has = (street: string) => map.roads.some((r) => r.name === street);

describe("Elad map from real OpenStreetMap data", () => {
  it("sits at its real place, next to Route 4711 rather than beside Bnei Brak", () => {
    const xs = map.roads.flatMap((r) => r.pts.map((p) => p[0]));
    expect(Math.min(...xs)).toBeGreaterThan(7000); // 4711 ends at x ≈ 12179
    expect(Math.max(...xs)).toBeLessThan(14000);
  });

  it("has the whole city, including the eastern streets", () => {
    for (const street of ["יהודה הנשיא", "רבן יוחנן בן זכאי", "רבי מאיר", "אבן גבירול", 'רשב"י', "רבי שמעון בן שטח"]) {
      expect(has(street), street).toBe(true);
    }
    expect(map.roads.length).toBeGreaterThan(300);
    expect(map.buildings.length).toBeGreaterThan(900);
  });

  it("starts the city drive at the entrance where Route 4711 ends", () => {
    const route = streetRoute(map.roads, "רבן יוחנן בן זכאי");
    expect(route).not.toBeNull();
    const end = ROADS["4711"]!.axis.at(-1)!;
    expect(Math.hypot(route!.start.x - end[0], route!.start.z - end[1])).toBeLessThan(60);
  });

  it("meets the last metre of Route 4711 without a gap", () => {
    const chunk = JSON.parse(readFileSync(`public/roads/4711/${ROADS["4711"]!.chunks.length - 1}.json`, "utf8")) as RoadChunk;
    const end = chunk.pts.at(-1)!;
    const best = Math.min(...map.roads.flatMap((r) => r.pts.map((p) => Math.hypot(p[0] - end[0], p[1] - end[1]))));
    expect(best).toBeLessThan(10);
  });
});
