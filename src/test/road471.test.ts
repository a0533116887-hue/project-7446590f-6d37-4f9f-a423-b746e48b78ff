import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ChunkStore } from "../game/chunkStore";
import { laneOffset, type RoadChunk } from "../game/chunks";
import { along } from "../game/highway";
import { collideReal } from "../game/realMap";
import { highwayStage, ROADS } from "../game/routes";

const road = ROADS["471"]!;
const store = new ChunkStore(road, async (_r, id) => JSON.parse(readFileSync(`public/roads/471/${id}.json`, "utf8")) as RoadChunk);

describe("Route 471 (Maccabit) as a streamed road", () => {
  it("runs about 10 km west to east in kilometre chunks", () => {
    expect(road.id).toBe("471");
    expect(road.chunks.length).toBe(10);
    expect(road.length).toBeGreaterThan(9000);
    expect(road.axis[0]![0]).toBeLessThan(road.axis.at(-1)![0]); // the data runs west to east
  });

  it("has a stage that starts at the western end and drives east", () => {
    const stage = highwayStage("east", "471");
    expect(stage.name).toBe("כביש 471");
    expect(stage.road?.id).toBe("471");
    expect(stage.start.x).toBeLessThan(700);
    expect(highwayStage("west", "471").start.x).toBeGreaterThan(9000);
  });

  it("chains the chunks end to start without a gap", () => {
    const pts = (id: number) => (JSON.parse(readFileSync(`public/roads/471/${id}.json`, "utf8")) as RoadChunk).pts;
    for (let id = 1; id < road.chunks.length; id++) {
      const prev = pts(id - 1), next = pts(id);
      expect(Math.hypot(prev.at(-1)![0] - next[0]![0], prev.at(-1)![1] - next[0]![1])).toBeLessThan(0.01);
    }
  });

  it("keeps the car on the carriageway all the way, loading and releasing chunks", async () => {
    let hits = 0, most = 0, checked = 0;
    for (let id = 0; id < road.chunks.length; id++) {
      const chunk = JSON.parse(readFileSync(`public/roads/471/${id}.json`, "utf8")) as RoadChunk;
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
    expect(checked).toBeGreaterThan(400);
    expect(hits).toBe(0);
    expect(most).toBeLessThanOrEqual(6); // 2 km ahead + 0.5 km behind, released past 3 km
  });
});
