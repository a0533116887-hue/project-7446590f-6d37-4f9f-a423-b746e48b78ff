// Loads the road chunks around the car, and releases the far ones. No rendering here.
import { neededChunks, staleChunks, stationOf, travelSign, type Ramp, type RoadChunk, type RoadManifest } from "./chunks";
import { carriagewaySegments, rampKey, rampSegments } from "./highway";
import type { RoadPoint } from "./routes";
import type { Segment } from "./realMap";

export type ChunkFetcher = (road: string, id: number) => Promise<RoadChunk>;
const fetchChunk: ChunkFetcher = async (road, id) => {
  const res = await fetch(`/roads/${road}/${id}.json`);
  if (!res.ok) throw new Error(`road ${road} chunk ${id}: ${res.status}`);
  return (await res.json()) as RoadChunk;
};

export class ChunkStore {
  readonly loaded = new Map<number, RoadChunk>();
  /** Collision and street-name segments: the city beside the road (when there is one) and the loaded chunks only. */
  segments: Segment[];
  /** Ramps and bridges of the loaded chunks, each piece once. */
  ramps: Ramp[] = [];
  piers: [number, number, number][] = [];
  version = 0;
  station = 0;
  private pending = new Set<number>();
  private generation = 0;
  private listeners = new Set<() => void>();

  constructor(readonly manifest: RoadManifest, private fetcher: ChunkFetcher = fetchChunk, private base: Segment[] = [], private pieces: (c: RoadChunk) => RoadChunk[] = (c) => [c]) {
    this.segments = base;
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;

  clear() {
    this.generation++;
    this.pending.clear();
    if (!this.loaded.size) return;
    this.loaded.clear();
    this.changed();
  }

  /** Call a few times a second with the car: requests what is ahead, drops what is far behind. */
  update(car: RoadPoint & { heading: number }) {
    const m = this.manifest;
    this.station = stationOf(m, car).s;
    for (const id of neededChunks(m, this.station, travelSign(m, car))) {
      if (this.loaded.has(id) || this.pending.has(id)) continue;
      this.pending.add(id);
      const generation = this.generation;
      this.fetcher(m.id, id)
        .then((chunk) => { if (generation === this.generation) { this.loaded.set(id, chunk); this.changed(); } })
        .catch(() => { /* retried on a later update */ })
        .finally(() => { if (generation === this.generation) this.pending.delete(id); });
    }
    const stale = staleChunks(m, [...this.loaded.keys()], this.station);
    if (stale.length) { for (const id of stale) this.loaded.delete(id); this.changed(); }
  }

  private changed() {
    const m = this.manifest;
    const chunks = [...this.loaded.values()];
    const ramps = new Map<string, Ramp>();
    for (const c of chunks) for (const r of c.ramps ?? []) ramps.set(rampKey(r), r);
    this.ramps = [...ramps.values()];
    this.piers = [...new Map(chunks.flatMap((c) => c.piers ?? []).map((p) => [p.join(), p])).values()];
    this.segments = [
      ...this.base,
      ...chunks.flatMap((c) => this.pieces(c).flatMap((p) => carriagewaySegments(p, m.chunks[c.id]?.lanes ?? 3, m.name, m.chunks[c.id]?.limit, m.undivided))),
      ...this.ramps.flatMap(rampSegments),
    ];
    this.version++;
    this.listeners.forEach((fn) => fn());
  }
}
