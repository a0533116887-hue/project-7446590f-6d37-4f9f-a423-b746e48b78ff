import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ChunkStore } from "../game/chunkStore";
import { laneOffset, type RoadChunk } from "../game/chunks";
import { along } from "../game/highway";
import { collideReal } from "../game/realMap";
import { highwayStage, ROADS } from "../game/routes";

const road = ROADS["444"]!;
const store = new ChunkStore(road, async (_r, id) => JSON.parse(readFileSync(`public/roads/444/${id}.json`, "utf8")) as RoadChunk);

describe("Route 444 as a streamed road", () => {
  it("runs about 23 km south to north in kilometre chunks", () => {
    expect(road.id).toBe("444");
    expect(road.chunks.length).toBe(24);
    expect(road.length).toBeGreaterThan(23000);
    expect(road.axis[0]![1]).toBeGreaterThan(road.axis.at(-1)![1]); // the data runs south to north
  });

  it("has a stage that starts at the southern end and drives north", () => {
    const stage = highwayStage("north", "444");
    expect(stage.name).toBe("כביש 444");
    expect(stage.road?.id).toBe("444");
    expect(stage.start.z).toBeGreaterThan(13000);
    expect(highwayStage("south", "444").start.z).toBeLessThan(-6000);
  });

  it("chains the chunks end to start without a gap", () => {
    const pts = (id: number) => (JSON.parse(readFileSync(`public/roads/444/${id}.json`, "utf8")) as RoadChunk).pts;
    for (let id = 1; id < road.chunks.length; id++) {
      const prev = pts(id - 1), next = pts(id);
      expect(Math.hypot(prev.at(-1)![0] - next[0]![0], prev.at(-1)![1] - next[0]![1])).toBeLessThan(0.01);
    }
  });

  it("keeps the car on the carriageway all the way, loading and releasing chunks", async () => {
    let hits = 0, most = 0, checked = 0;
    for (let id = 0; id < road.chunks.length; id++) {
      const chunk = JSON.parse(readFileSync(`public/roads/444/${id}.json`, "utf8")) as RoadChunk;
      for (const f of along(chunk.pts, 20, 0)) {
        const car = { x: f.x + f.nx * laneOffset(1), z: f.z + f.nz * laneOffset(1), y: 0, heading: f.heading };
        store.update(car);
        await new Promise((r) => setTimeout(r, 0));
        if (collideReal(car, store.segments)) hits++;
        expect(car.y).toBe(0);
        most = Math.max(most, store.loaded.size);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(900);
    expect(hits).toBe(0);
    expect(most).toBeLessThanOrEqual(7); // 2 km ahead, kept 3 km behind: at most 7 one-km chunks loaded
  });

  it("meets Route 471 where 471 ends", () => {
    const road471 = ROADS["471"]!;
    const end = road471.axis.at(-1)!;
    let best = Infinity;
    for (let id = 0; id < road.chunks.length; id++) {
      const chunk = JSON.parse(readFileSync(`public/roads/444/${id}.json`, "utf8")) as RoadChunk;
      for (const p of chunk.pts) best = Math.min(best, Math.hypot(p[0] - end[0], p[1] - end[1]));
    }
    expect(best).toBeLessThan(20); // 471's eastern end sits on 444
  });
});
