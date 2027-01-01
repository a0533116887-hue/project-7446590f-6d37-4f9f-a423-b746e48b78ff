import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ChunkStore } from "./chunkStore";
import { junctionPieces, type RoadNetwork } from "./roadNetwork";
import { halfWidth, undividedHalf, type Ramp, type RoadChunk } from "./chunks";
import { along, besideRamp, frames, laneMarkings, LAMP_SPACING, POST_SPACING, railOffset, rampWidth, undividedMarkings, WALL_HALF, type Frame } from "./highway";

const WHITE = new THREE.Color("#e9e9e4"), YELLOW = new THREE.Color("#e2b21c"), CONCRETE = new THREE.Color("#b9b6ae"), STEEL = new THREE.Color("#9aa0a6");
const LINE = 0.15; // painted line width
type Profile = [offset: number, y: number][];
const WALL: Profile = [[-WALL_HALF, 0], [-0.15, 0.3], [-0.08, 0.9], [0.08, 0.9], [0.15, 0.3], [WALL_HALF, 0]];

/** Collects coloured quads into one geometry, so a whole chunk's lines or barriers are a single draw. */
class Builder {
  private pos: number[] = []; private col: number[] = []; private idx: number[] = [];
  vert(f: Frame, offset: number, y: number, c: THREE.Color) {
    this.pos.push(f.x + f.nx * offset, y + (f.y ?? 0), f.z + f.nz * offset);
    this.col.push(c.r, c.g, c.b);
    return this.pos.length / 3 - 1;
  }
  /** Drags a cross-section along the line; a function gives each point of the line its own section. */
  sweep(line: Frame[], section: Profile | ((i: number) => Profile), c: THREE.Color, closed = false) {
    let prev: number[] = [];
    line.forEach((f, i) => {
      const profile = typeof section === "function" ? section(i) : section;
      const ring = profile.map(([o, y]) => this.vert(f, o, y, c));
      for (let j = 0; i > 0 && j < profile.length - (closed ? 0 : 1); j++) {
        const k = (j + 1) % profile.length;
        this.idx.push(prev[j]!, prev[k]!, ring[k]!, prev[j]!, ring[k]!, ring[j]!);
      }
      prev = ring;
    });
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const mix = (a: Frame, b: Frame, t: number): Frame => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx: a.nx + (b.nx - a.nx) * t, nz: a.nz + (b.nz - a.nz) * t });

function markings(line: Frame[], lanes: number, ramps: Ramp[], undivided = false) {
  const b = new Builder(), y = 0.035;
  const list = undivided ? undividedMarkings().map((m) => ({ m, side: 1 as const })) : [1, -1].flatMap((side) => laneMarkings(lanes).map((m) => ({ m, side })));
  for (const { m, side } of list) {
    const strip: Profile = [[(m.offset - LINE / 2) * side, y], [(m.offset + LINE / 2) * side, y]];
    if (m.kind === "solid") {
      line.slice(1).forEach((to, i) => {
        const from = line[i]!, mid = mix(from, to, 0.5);
        const merging = besideRamp(mid.x + mid.nx * m.offset * side, mid.z + mid.nz * m.offset * side, ramps.filter((r) => r.merge));
        if (merging) for (const t of [0.05, 0.55]) b.sweep([mix(from, to, t), mix(from, to, t + 0.15)], strip, WHITE);
        else b.sweep([from, to], strip, WHITE);
      });
      continue;
    }
    if (m.kind !== "dashed") { b.sweep(line, strip, YELLOW); continue; }
    // Two 3 m dashes in every 20 m between road points.
    line.slice(1).forEach((to, i) => { for (const t of [0.05, 0.55]) b.sweep([mix(line[i]!, to, t), mix(line[i]!, to, t + 0.15)], strip, WHITE); });
  }
  return b.build();
}

const rail = (r: number): Profile => [[r - 0.04, 0.45], [r - 0.04, 0.78], [r + 0.04, 0.78], [r + 0.04, 0.45]];

/** The median wall and both guardrails; a guardrail is left open where a ramp joins or leaves the road. */
function barriers(chunk: RoadChunk, lanes: number, undivided = false) {
  const b = new Builder(), r = railOffset(lanes), ramps = chunk.ramps ?? [];
  if (undivided) return b.build(); // a two-way road has no median wall and no guardrails
  b.sweep(frames(chunk.pts), WALL, CONCRETE);
  const fine: Frame[] = [...along(chunk.pts, POST_SPACING, 0), ...frames(chunk.pts).slice(-1)];
  for (const side of [1, -1]) {
    let run: Frame[] = [];
    const flush = () => { if (run.length > 1) b.sweep(run, rail(r * side), STEEL, true); run = []; };
    for (const f of fine) { if (besideRamp(f.x + f.nx * r * side, f.z + f.nz * r * side, ramps)) flush(); else run.push(f); }
    flush();
  }
  return b.build();
}

const DECK = 1; // thickness of a bridge deck
const PARAPET = 0.12;
/** Asphalt, edge lines and structure of every loaded ramp and bridge, as three geometries. */
function rampGeometry(ramps: Ramp[]) {
  const road = new Builder(), lines = new Builder(), solid = new Builder();
  const posts: { x: number; z: number; heading: number }[] = [];
  for (const r of ramps) {
    const f = frames(r.pts), h = r.w / 2;
    road.sweep(f, (i) => [[-rampWidth(r, i) / 2, 0.04], [rampWidth(r, i) / 2, 0.04]], WHITE);
    // Under a raised stretch: a deck on a bridge, a filled embankment on the way up to it.
    const under = (i: number) => (r.span[i] ? -DECK : -(f[i]?.y ?? 0));
    solid.sweep(f, (i) => { const w = rampWidth(r, i) / 2; return [[-w, 0.03], [-w, under(i)], [w, under(i)], [w, 0.03]]; }, CONCRETE);
    for (let i = 1; i < f.length; i++) {
      const a = f[i - 1]!, b = f[i]!, pair = [a, b];
      if (r.merge) {
        // Data follows southbound travel: its right edge is the outside of the highway.
        lines.sweep(pair, (k) => { const edge = rampWidth(r, i - 1 + k) / 2 - 0.15; return [[edge - LINE / 2, 0.06], [edge + LINE / 2, 0.06]]; }, WHITE);
        continue;
      }
      if (r.drive && !(r.free[i - 1] && r.free[i])) continue; // merging with the road or another ramp: no edges
      const raised = !r.drive || a.y > 0.3 || b.y > 0.3;
      for (const side of [1, -1]) {
        lines.sweep(pair, [[(h - 0.5) * side - LINE / 2, 0.06], [(h - 0.5) * side + LINE / 2, 0.06]], WHITE);
        const e = (h - PARAPET) * side;
        if (raised) solid.sweep(pair, [[e - PARAPET, 0.04], [e - PARAPET, 0.9], [e + PARAPET, 0.9], [e + PARAPET, 0.04]], CONCRETE, true);
        else {
          solid.sweep(pair, rail((h - 0.1) * side), STEEL, true);
          for (const t of [0, 0.5]) { const p = mix(a, b, t); posts.push({ x: p.x + p.nx * (h - 0.1) * side, z: p.z + p.nz * (h - 0.1) * side, heading: 0 }); }
        }
      }
    }
    // A wall across an end that leads nowhere.
    r.caps.forEach((cap, end) => {
      const p = f.at(end ? -1 : 0);
      if (!cap || !p) return;
      const across = [-h, h].map((o) => ({ x: p.x + p.nx * o, z: p.z + p.nz * o, nx: p.nz, nz: -p.nx, y: p.y }));
      solid.sweep(across, WALL, CONCRETE);
    });
  }
  return { road: road.build(), lines: lines.build(), solid: solid.build(), posts };
}

// One lamp: a pole on the median wall with an arm and a head over each carriageway.
const part = (g: THREE.BufferGeometry, x: number, y: number) => g.translate(x, y, 0);
const LAMP = mergeGeometries([
  part(new THREE.CylinderGeometry(0.09, 0.12, 10, 8), 0, 5),
  part(new THREE.BoxGeometry(5.4, 0.1, 0.1), 0, 10),
  part(new THREE.BoxGeometry(0.9, 0.14, 0.36), 2.7, 9.95),
  part(new THREE.BoxGeometry(0.9, 0.14, 0.36), -2.7, 9.95),
]);
const POST = part(new THREE.BoxGeometry(0.1, 0.75, 0.1), 0, 0.375);
const PIER = part(new THREE.CylinderGeometry(0.7, 0.7, 1, 14), 0, 0.5); // one metre tall, stretched to each bridge

function Instanced({ geometry, spots, color }: { geometry: THREE.BufferGeometry; spots: { x: number; z: number; heading: number; h?: number }[]; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current, o = new THREE.Object3D();
    if (!mesh) return;
    spots.forEach((s, i) => { o.position.set(s.x, 0, s.z); o.rotation.y = s.heading; o.scale.set(1, s.h ?? 1, 1); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [spots]);
  // The shared lamp and post shapes outlive the chunk, so they are not freed with it.
  return (
    <instancedMesh key={spots.length} ref={ref} args={[geometry, undefined, spots.length]} dispose={null}>
      <meshStandardMaterial color={color} roughness={0.55} metalness={0.5} />
    </instancedMesh>
  );
}

/** A flat ribbon `half` metres to each side of the chunk's line. */
function ribbon(line: Frame[], half: number, y: number) {
  const b = new Builder();
  b.sweep(line, [[-half, y], [half, y]], WHITE);
  return b.build();
}

/** One loaded stretch; its geometry is freed by three when the chunk is released and this unmounts. */
function ChunkMesh({ chunk, lanes, undivided = false }: { chunk: RoadChunk; lanes: number; undivided?: boolean }) {
  const g = useMemo(() => {
    const line = frames(chunk.pts), r = railOffset(lanes), ramps = chunk.ramps ?? [];
    return {
      asphalt: ribbon(line, undivided ? undividedHalf : halfWidth(lanes), 0.02), lines: markings(line, lanes, ramps, undivided), barriers: barriers(chunk, lanes, undivided),
      // A two-way road has no median for lamps, and no guardrail to carry posts.
      lamps: undivided ? [] : along(chunk.pts, LAMP_SPACING),
      posts: undivided ? [] : along(chunk.pts, POST_SPACING).flatMap((p) => [1, -1].map((s) => ({ x: p.x + p.nx * r * s, z: p.z + p.nz * r * s, heading: p.heading })))
        .filter((p) => !besideRamp(p.x, p.z, ramps)),
    };
  }, [chunk, lanes, undivided]);
  return (
    <group>
      <mesh geometry={g.asphalt} receiveShadow><meshStandardMaterial color="#3a3c3e" roughness={0.9} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={g.lines}><meshStandardMaterial vertexColors roughness={0.7} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} /></mesh>
      <mesh geometry={g.barriers} castShadow receiveShadow><meshStandardMaterial vertexColors flatShading roughness={0.75} metalness={0.1} side={THREE.DoubleSide} /></mesh>
      <Instanced geometry={LAMP} spots={g.lamps} color="#8d9399" />
      <Instanced geometry={POST} spots={g.posts} color="#8d9399" />
    </group>
  );
}

/** Ramps, bridges and their piers for all loaded chunks: one mesh set, rebuilt when a chunk comes or goes. */
function Ramps({ ramps, piers }: { ramps: Ramp[]; piers: [number, number, number][] }) {
  const g = useMemo(() => rampGeometry(ramps), [ramps]);
  // The geometry is replaced while this stays mounted, so the old one is freed here.
  useEffect(() => () => { g.road.dispose(); g.lines.dispose(); g.solid.dispose(); }, [g]);
  const columns = useMemo(() => piers.map(([x, z, y]) => ({ x, z, heading: 0, h: y - DECK })), [piers]);
  if (!ramps.length) return null;
  return (
    <group>
      <mesh geometry={g.road} receiveShadow><meshStandardMaterial color="#3f4143" roughness={0.9} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} /></mesh>
      <mesh geometry={g.lines}><meshStandardMaterial vertexColors roughness={0.7} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} /></mesh>
      <mesh geometry={g.solid} castShadow receiveShadow><meshStandardMaterial vertexColors flatShading roughness={0.75} metalness={0.1} side={THREE.DoubleSide} /></mesh>
      <Instanced geometry={POST} spots={g.posts} color="#8d9399" />
      <Instanced geometry={PIER} spots={columns} color="#aaa79f" />
    </group>
  );
}

/** `beside` is set when a city map is drawn too: its own ground then covers the city, and this one lies under it. */
export function Highway({ store, beside = false, ground = true, network = false }: { store: ChunkStore; beside?: boolean; ground?: boolean; network?: boolean }) {
  useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
  const mid = store.manifest.axis[Math.floor(store.manifest.axis.length / 2)] ?? [0, 0];
  return (
    <group>
      {ground && <mesh rotation-x={-Math.PI / 2} position={[mid[0], beside ? -0.3 : -0.02, mid[1]]} receiveShadow>
        <planeGeometry args={[40000, 40000]} />
        <meshStandardMaterial color="#b3ab8a" roughness={1} />
      </mesh>}
      {[...store.loaded.values()].flatMap((c) => (network ? junctionPieces(c, store.manifest.id) : [c]).map((p, i) => <ChunkMesh key={`${c.id}-${i}`} chunk={p} lanes={store.manifest.chunks[c.id]?.lanes ?? 3} undivided={store.manifest.undivided ?? false} />))}
      <Ramps ramps={store.ramps} piers={store.piers} />
    </group>
  );
}

export function NetworkHighways({ network }: { network: RoadNetwork }) {
  useSyncExternalStore(network.subscribe, network.getVersion, network.getVersion);
  return <group>
    <mesh rotation-x={-Math.PI / 2} position-y={-0.3} receiveShadow>
      <planeGeometry args={[60000, 60000]} /><meshStandardMaterial color="#b3ab8a" roughness={1} />
    </mesh>
    {network.stores.map((s) => <Highway key={s.manifest.id} store={s} ground={false} network />)}
    <Ramps ramps={network.ramps} piers={[]} />
  </group>;
}
