import { describe, expect, it } from "vitest";
import { ChunkStore } from "../game/chunkStore";
import { neededChunks, placeOnRoad, staleChunks, stationOf, travelSign, type RoadManifest } from "../game/chunks";
import { highwayStage, ROADS } from "../game/routes";
import { nearestRoad } from "../game/realMap";

// A straight 10 km road running north (-z), in ten 1 km chunks.
const road: RoadManifest = {
  id: "t", name: "כביש בדיקה", length: 10000,
  axis: Array.from({ length: 11 }, (_, i) => [0, -i * 1000] as [number, number]),
  chunks: Array.from({ length: 10 }, () => ({ length: 1000, lanes: 3, limit: 90 })),
};
const fetcher = async (_: string, id: number) => ({ id, pts: [[0, -id * 1000], [0, -(id + 1) * 1000]] as [number, number][] });
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("road chunks around the car", () => {
  it("loads about 2 km ahead of the car and half a kilometre behind it", () => {
    expect(neededChunks(road, 3200, 1)).toEqual([2, 3, 4, 5]);
    expect(neededChunks(road, 3200, -1)).toEqual([1, 2, 3]);
  });
  it("releases chunks more than 3 km away", () => {
    expect(staleChunks(road, [0, 1, 2, 3, 4], 4500)).toEqual([0]);
    expect(staleChunks(road, [0, 1, 2, 3, 4], 3900)).toEqual([]);
  });
  it("knows how far along the road the car is and which way it faces", () => {
    expect(stationOf(road, { x: 4, z: -3200 }).s).toBeCloseTo(3200);
    expect(travelSign(road, { x: 4, z: -3200, heading: 0 })).toBe(1);
    expect(travelSign(road, { x: -4, z: -3200, heading: Math.PI })).toBe(-1);
  });
  it("keeps the number of loaded chunks bounded over a whole drive, with road under the car", async () => {
    const store = new ChunkStore(road, fetcher);
    let most = 0;
    for (let z = -50; z > -9950; z -= 100) {
      const car = { x: 5, z, heading: 0 };
      store.update(car);
      await settle();
      most = Math.max(most, store.loaded.size);
      expect(nearestRoad(car, store.segments).margin).toBeGreaterThan(0);
    }
    expect(most).toBeLessThanOrEqual(6);
    expect(store.loaded.has(0)).toBe(false);
  });
});

describe("route 4", () => {
  const m = ROADS["4"];
  it("starts northbound on the right-hand side of the median, and southbound on the other side", () => {
    const north = highwayStage("north").start, south = highwayStage("south").start;
    expect(travelSign(m, north)).toBe(1);
    expect(travelSign(m, south)).toBe(-1);
    const a = placeOnRoad(m, 60, 0, 1);
    // Right of a northbound car is east of the median at the southern end, which runs north-east.
    expect(Math.hypot(north.x - a.x, north.z - a.z)).toBeCloseTo(6.4, 1);
    expect(stationOf(m, south).s).toBeGreaterThan(m.length - 100);
  });
});
