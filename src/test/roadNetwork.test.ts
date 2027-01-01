import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RoadNetwork, junctionPieces } from "../game/roadNetwork";
import { ROADS } from "../game/routes";
import { collideReal, nearestRoad, REAL_MAPS, streetRoute } from "../game/realMap";
import { along } from "../game/highway";
import type { RoadChunk } from "../game/chunks";
import { ChunkStore } from "../game/chunkStore";

const fetcher = async (road: string, id: number) => JSON.parse(readFileSync(`public/roads/${road}/${id}.json`, "utf8")) as RoadChunk;
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const carAt = (x: number, z: number) => ({ x, z, y: 0, heading: -Math.PI / 2 });

describe("shared real-road corridor", () => {
  it("loads two different roads at the junction without confusing their chunk IDs", async () => {
    const network = new RoadNetwork(Object.values(ROADS), fetcher);
    const car = carAt(9980, 1750);
    network.update(car); await settle();
    expect(network.stores.find((s) => s.manifest.id === "444")!.loaded.size).toBeGreaterThan(0);
    expect(network.stores.find((s) => s.manifest.id === "4711")!.loaded.has(0)).toBe(true);
    expect(network.stores.find((s) => s.manifest.id === "4")!.loaded.size).toBe(0);
    network.dispose();
  });
  it("releases inactive roads, and ignores late responses from an earlier location", async () => {
    let release!: (value: RoadChunk) => void;
    const store = new ChunkStore(ROADS["4711"], () => new Promise((resolve) => { release = resolve; }));
    store.update(carAt(10000, 1800)); store.clear();
    release({ id: 0, pts: [[10000, 1800], [10010, 1800]] }); await settle();
    expect(store.loaded.size).toBe(0);
    const network = new RoadNetwork(Object.values(ROADS), fetcher);
    network.update(carAt(9980, 1750)); await settle();
    network.update(carAt(350, 640)); await settle();
    expect(network.stores.find((s) => s.manifest.id === "4711")!.loaded.size).toBe(0);
    network.dispose();
  });
  it("places all of Elad near the real end of 4711, including Rabbi Meir and the eastern streets", async () => {
    const city = REAL_MAPS.elad;
    expect(city.roads.some((r) => r.name === "רבי מאיר")).toBe(true);
    expect(city.roads.some((r) => r.name === "אבן גבירול")).toBe(true);
    expect(city.roads.some((r) => r.name === 'רשב"י')).toBe(true);
    expect(city.roads.length).toBeGreaterThan(200);
    const end = ROADS["4711"].axis.at(-1)!;
    expect(nearestRoad({ x: end[0], z: end[1] }, city.segments).margin).toBeGreaterThan(-15);
    const network = new RoadNetwork(Object.values(ROADS), fetcher);
    const start = streetRoute(city.roads, "רבי מאיר")!.start;
    network.update(start); await settle();
    expect(network.cities).toContain("elad");
    expect(network.cities).not.toContain("bnei-brak");
    expect(network.ready(start)).toBe(true);
    expect(collideReal({ ...start, y: 0 }, network.segments)).toBe(false);
    network.dispose();
  });
  it("removes the synthetic median from the mapped 471/444 junction", () => {
    const c: RoadChunk = { id: 0, pts: [[9990, 1500], [9990, 1580], [9990, 1680], [9990, 1780], [9990, 1880], [9990, 1990]] };
    const pieces = junctionPieces(c, "444");
    expect(pieces).toHaveLength(2);
    expect(pieces.flatMap((p) => p.pts).some((p) => p[1] === 1680)).toBe(false);
    expect(junctionPieces(c, "4")).toEqual([c]);
  });
  it("keeps every mapped connecting way drivable without a step or a collision", async () => {
    const network = new RoadNetwork(Object.values(ROADS), fetcher);
    const connections = (await fetcher("connections", 0)).ramps!;
    expect(connections.length).toBeGreaterThan(20);
    let checked = 0;
    for (const r of connections) for (const p of along(r.pts.map(([x, z]) => [x, z]), 10, 0)) {
      const car = { x: p.x, z: p.z, y: 0, heading: p.heading };
      network.update(car); await settle();
      expect(network.ready(car), r.name).toBe(true);
      expect(collideReal(car, network.segments), r.name).toBe(false);
      expect(car.y).toBe(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(400);
    network.dispose();
  });
});