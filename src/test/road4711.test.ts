import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ChunkStore } from "../game/chunkStore";
import { laneCentre, undividedHalf, type RoadChunk } from "../game/chunks";
import { along } from "../game/highway";
import { collideReal } from "../game/realMap";
import { highwayStage, ROADS } from "../game/routes";

const road = ROADS["4711"]!;
const chunkOf = (id: number) => JSON.parse(readFileSync(`public/roads/4711/${id}.json`, "utf8")) as RoadChunk;
const store = new ChunkStore(road, async (_r, id) => chunkOf(id));

describe("Derech Maran (4711) as a two-way streamed road", () => {
  it("runs about 3 km from Route 444 into Elad as a single carriageway", () => {
    expect(road.id).toBe("4711");
    expect(road.undivided).toBe(true);
    expect(road.chunks.length).toBe(3);
    expect(road.length).toBeGreaterThan(2900);
    expect(road.chunks.every((c) => c.lanes === 1)).toBe(true);
    expect(road.axis[0]![0]).toBeLessThan(road.axis.at(-1)![0]); // the data runs west to east
  });

  it("has a stage that starts at the Route 444 end and drives into Elad", () => {
    const stage = highwayStage("east", "4711");
    expect(stage.name).toBe("דרך מרן (4711)");
    expect(stage.road?.id).toBe("4711");
    expect(stage.start.x).toBeLessThan(10100);
    expect(highwayStage("west", "4711").start.x).toBeGreaterThan(12000);
    expect(laneCentre(road)).toBeLessThan(undividedHalf); // the start sits inside the road, not off its edge
  });

  it("chains the chunks end to start without a gap", () => {
    for (let id = 1; id < road.chunks.length; id++) {
      const prev = chunkOf(id - 1).pts, next = chunkOf(id).pts;
      expect(Math.hypot(prev.at(-1)![0] - next[0]![0], prev.at(-1)![1] - next[0]![1])).toBeLessThan(0.01);
    }
  });

  it("starts where Route 444 runs", () => {
    const start = road.axis[0]!;
    let best = Infinity;
    for (let id = 0; id < ROADS["444"]!.chunks.length; id++) {
      const chunk = JSON.parse(readFileSync(`public/roads/444/${id}.json`, "utf8")) as RoadChunk;
      for (const p of chunk.pts) best = Math.min(best, Math.hypot(p[0] - start[0], p[1] - start[1]));
    }
    expect(best).toBeLessThan(20);
  });

  it("lets the car drive the whole road in its own lane, and across the centre line", async () => {
    let hits = 0, crossings = 0, checked = 0;
    for (let id = 0; id < road.chunks.length; id++) {
      for (const f of along(chunkOf(id).pts, 20, 0)) {
        const own = { x: f.x + f.nx * laneCentre(road), z: f.z + f.nz * laneCentre(road), y: 0, heading: f.heading };
        const opposite = { x: f.x - f.nx * laneCentre(road), z: f.z - f.nz * laneCentre(road), y: 0, heading: f.heading };
        store.update(own);
        await new Promise((r) => setTimeout(r, 0));
        if (collideReal(own, store.segments)) hits++;
        if (!collideReal(opposite, store.segments)) crossings++;
        expect(own.y).toBe(0);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(140);
    expect(hits).toBe(0);
    expect(crossings).toBe(checked); // no wall between the two directions
  });
});
