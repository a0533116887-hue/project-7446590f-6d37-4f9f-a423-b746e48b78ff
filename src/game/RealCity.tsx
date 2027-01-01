import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TrafficLights } from "./TrafficLights";
import { REAL_MAPS, type RealMapId, type Segment } from "./realMap";

const COLORS = ["#e6dfd0", "#d8d4cb", "#cfc3ae", "#ece8de", "#bfb7a8"];

/** Jerusalem-stone style facade with balconies and windows; UVs are metres, so one tile is 24 m. */
function facade(color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = color; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  for (let y = 0; y < 256; y += 32) for (let x = 6; x < 256; x += 32) {
    g.fillStyle = "#2b3a44"; g.fillRect(x, y + 8, 18, 16);
    g.fillStyle = "rgba(200,220,230,0.25)"; g.fillRect(x, y + 8, 18, 6);
    g.fillStyle = "rgba(70,70,65,0.55)"; g.fillRect(x - 3, y + 24, 24, 3);
    if ((x + y) % 96 === 6) { g.fillStyle = "#e9e5da"; g.fillRect(x - 2, y + 18, 22, 6); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 24, 1 / 24); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function Ribbons({ segments, extra, color, y }: { segments: Segment[]; extra: number; color: string; y: number }) {
  const seg = useRef<THREE.InstancedMesh>(null);
  const joint = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    segments.forEach((s, i) => {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      o.position.set((s.ax + s.bx) / 2, y, (s.az + s.bz) / 2);
      o.rotation.set(0, Math.atan2(s.bx - s.ax, s.bz - s.az), 0);
      o.scale.set(s.half * 2 + extra, 1, len);
      o.updateMatrix(); seg.current!.setMatrixAt(i, o.matrix);
      o.position.set(s.ax, y, s.az); o.rotation.set(0, 0, 0); o.scale.set(s.half + extra / 2, 1, s.half + extra / 2);
      o.updateMatrix(); joint.current!.setMatrixAt(i, o.matrix);
    });
    seg.current!.instanceMatrix.needsUpdate = true;
    joint.current!.instanceMatrix.needsUpdate = true;
  }, [segments, extra, y]);
  return (
    <>
      <instancedMesh ref={seg} args={[undefined, undefined, segments.length]} receiveShadow>
        <boxGeometry args={[1, 0.02, 1]} />
        <meshStandardMaterial color={color} roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={joint} args={[undefined, undefined, segments.length]} receiveShadow>
        <cylinderGeometry args={[1, 1, 0.02, 20]} />
        <meshStandardMaterial color={color} roughness={0.9} />
      </instancedMesh>
    </>
  );
}

function CenterLines({ segments }: { segments: Segment[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dashes = useMemo(() => segments.filter((s) => s.half >= 5).flatMap((s) => {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    const n = Math.floor(len / 6);
    return Array.from({ length: n }, (_, k) => ({ x: s.ax + ((s.bx - s.ax) * (k + 0.5)) / n, z: s.az + ((s.bz - s.az) * (k + 0.5)) / n, r: Math.atan2(s.bx - s.ax, s.bz - s.az) }));
  }), [segments]);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    dashes.forEach((d, i) => { o.position.set(d.x, 0.05, d.z); o.rotation.set(0, d.r, 0); o.updateMatrix(); mesh.current!.setMatrixAt(i, o.matrix); });
    mesh.current!.instanceMatrix.needsUpdate = true;
  }, [dashes]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, dashes.length]}>
      <boxGeometry args={[0.18, 0.01, 2.6]} />
      <meshStandardMaterial color="#e8e6dc" roughness={0.8} />
    </instancedMesh>
  );
}

export function RealCity({ id }: { id: RealMapId }) {
  const { segments, buildings: realBuildings, signals } = REAL_MAPS[id];
  const mid = useMemo(() => {
    const xs = segments.flatMap((s) => [s.ax, s.bx]), zs = segments.flatMap((s) => [s.az, s.bz]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  }, [segments]);
  const buildings = useMemo(() => COLORS.map((_, c) => {
    const geos = realBuildings.filter((_, i) => i % COLORS.length === c).map((b) => {
      const shape = new THREE.Shape(b.pts.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      return g;
    });
    return geos.length ? mergeGeometries(geos) : null;
  }), [realBuildings]);
  const textures = useMemo(() => COLORS.map(facade), []);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[mid[0] ?? 0, -0.08, mid[1] ?? 0]} receiveShadow>
        <planeGeometry args={[4000, 4000]} />
        <meshStandardMaterial color="#b9b6ac" roughness={1} />
      </mesh>
      <Ribbons segments={segments} extra={6} color="#c9c6bd" y={0.0} />
      <Ribbons segments={segments} extra={0} color="#3a3c3e" y={0.02} />
      <CenterLines segments={segments} />
      {signals.length > 0 && <TrafficLights placed={signals} />}
      {buildings.map((g, i) => g && (
        <mesh key={i} geometry={g} castShadow receiveShadow>
          <meshStandardMaterial map={textures[i] ?? null} roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}
