// Shared local road network: keyed stores keep chunk IDs from different roads apart.
import { ChunkStore, type ChunkFetcher } from "./chunkStore";
import { stationOf, type Ramp, type RoadChunk, type RoadManifest } from "./chunks";
import { rampKey, rampSegments } from "./highway";
import { nearestRoad, REAL_MAPS, type RealMapId, type Segment } from "./realMap";
import type { RoadPoint } from "./routes";

export const JUNCTION = { x: 9990, z: 1730, radius: 145 };
/** Cut only the synthetic divided-road cross-section where mapped junction roads replace it. */
export function junctionPieces(chunk: RoadChunk, id: string): RoadChunk[] {
  if (id !== "444" && id !== "471") return [chunk];
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  const flush = () => { if (run.length > 1) runs.push(run); run = []; };
  for (const p of chunk.pts) {
    if (Math.hypot(p[0] - JUNCTION.x, p[1] - JUNCTION.z) < JUNCTION.radius) flush();
    else run.push(p);
  }
  flush();
  return runs.map((pts) => ({ ...chunk, pts }));
}

function closeTo(p: RoadPoint, s: Segment, radius: number) {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((p.x - s.ax) * dx + (p.z - s.az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - s.ax - t * dx, p.z - s.az - t * dz) < radius;
}

export class RoadNetwork {
  readonly stores: ChunkStore[];
  segments: Segment[] = [];
  ramps: Ramp[] = [];
  cities: RealMapId[] = [];
  version = 0;
  private links: Ramp[] = [];
  private linksPending = false;
  private linksLoaded = false;
  private alive = true;
  private car = { x: 0, z: 0, heading: 0 };
  private listeners = new Set<() => void>();
  private stops: (() => void)[];
  constructor(manifests: RoadManifest[], private fetcher?: ChunkFetcher) {
    this.stores = manifests.map((m) => new ChunkStore(m, fetcher, [], (c) => junctionPieces(c, m.id)));
    this.stops = this.stores.map((s) => s.subscribe(() => this.changed()));
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  dispose() { this.alive = false; this.stops.forEach((s) => s()); this.stores.forEach((s) => s.clear()); }
  update(car: RoadPoint & { heading: number }) {
    this.car = { x: car.x, z: car.z, heading: car.heading };
    for (const s of this.stores) {
      if (stationOf(s.manifest, car).dist < 2100) s.update(car);
      else s.clear();
    }
    if (!this.linksLoaded && !this.linksPending) {
      this.linksPending = true;
      const load = this.fetcher ? this.fetcher("connections", 0) : fetch("/roads/connections/0.json").then((r) => {
        if (!r.ok) throw new Error("Connection data unavailable");
        return r.json() as Promise<RoadChunk>;
      });
      load.then((c) => { if (this.alive) { this.links = c.ramps ?? []; this.linksLoaded = true; this.changed(); } })
        .catch(() => { /* Retry on the next update; do not drive across an unloaded junction. */ })
        .finally(() => { this.linksPending = false; });
    }
    this.changed();
  }
  /** Freeze motion until the local road surface has arrived, rather than snapping to a distant road. */
  ready(car: RoadPoint & { y?: number }) {
    if (!this.linksLoaded) return false;
    return nearestRoad(car, this.segments).margin > -2;
  }
  private changed() {
    if (!this.alive) return;
    const cities = (Object.keys(REAL_MAPS) as RealMapId[]).filter((id) => REAL_MAPS[id].segments.some((s) => closeTo(this.car, s, 1800)));
    this.cities = cities;
    this.ramps = this.links.filter((r) => rampSegments(r).some((s) => closeTo(this.car, s, 2200)));
    this.segments = [
      ...cities.flatMap((id) => REAL_MAPS[id].segments),
      ...this.stores.flatMap((s) => s.segments),
      ...this.ramps.flatMap(rampSegments),
    ];
    this.version++;
    this.listeners.forEach((fn) => fn());
  }
  allRamps() {
    return [...new Map([...this.stores.flatMap((s) => s.ramps), ...this.ramps].map((r) => [rampKey(r), r])).values()];
  }
}