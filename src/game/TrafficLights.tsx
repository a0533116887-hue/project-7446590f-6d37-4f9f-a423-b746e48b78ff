import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CELL, ROAD_HALF } from "./world";
import { trafficPhase, type TrafficAxis, type TrafficPhase } from "./traffic";

export interface Signal { x: number; z: number; rotation: number; axis: TrafficAxis; offset: number }
type LampColor = "red" | "amber" | "green";

const LAMP_COLORS: LampColor[] = ["red", "amber", "green"];
const BRIGHT = { red: "#ff321d", amber: "#ffd229", green: "#2ff58a" };
const DARK = { red: "#35110e", amber: "#383016", green: "#103326" };
const LAMP_Y = { red: 4.2, amber: 3.85, green: 3.5 };

function isLit(phase: TrafficPhase, color: LampColor) {
  return phase === color || (phase === "red-amber" && (color === "red" || color === "amber"));
}

function setSignalMatrix(mesh: THREE.InstancedMesh, index: number, signal: Signal, y: number, forward = 0, scaleZ = 1) {
  const transform = new THREE.Object3D();
  transform.position.set(signal.x + Math.sin(signal.rotation) * forward, y, signal.z + Math.cos(signal.rotation) * forward);
  transform.rotation.y = signal.rotation;
  transform.scale.z = scaleZ;
  transform.updateMatrix();
  mesh.setMatrixAt(index, transform.matrix);
}

export function TrafficLights({ placed }: { placed?: Signal[] } = {}) {
  const poles = useRef<THREE.InstancedMesh>(null);
  const housings = useRef<THREE.InstancedMesh>(null);
  const lampMeshes = useRef<THREE.InstancedMesh[]>([]);
  const lastUpdate = useRef(-1);
  const signals = useMemo<Signal[]>(() => {
    if (placed) return placed;
    const result: Signal[] = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const x = i * CELL, z = j * CELL, side = ROAD_HALF + 0.8;
      const offset = (i * 3 + j * 5 + 20) % 4;
      result.push(
        { x: x + side, z: z + side, rotation: 0, axis: "NS", offset },
        { x: x - side, z: z - side, rotation: Math.PI, axis: "NS", offset },
        { x: x + side, z: z - side, rotation: Math.PI / 2, axis: "EW", offset },
        { x: x - side, z: z + side, rotation: -Math.PI / 2, axis: "EW", offset },
      );
    }
    return result;
  }, [placed]);
  const lampGroups = useMemo(() => (["NS", "EW"] as TrafficAxis[]).flatMap((axis) =>
    LAMP_COLORS.map((color) => ({ axis, color, signals: signals.filter((signal) => signal.axis === axis) })),
  ), [signals]);

  useLayoutEffect(() => {
    signals.forEach((signal, index) => {
      if (poles.current) setSignalMatrix(poles.current, index, signal, 1.65);
      if (housings.current) setSignalMatrix(housings.current, index, signal, 3.85);
    });
    if (poles.current) poles.current.instanceMatrix.needsUpdate = true;
    if (housings.current) housings.current.instanceMatrix.needsUpdate = true;
    lampGroups.forEach((group, groupIndex) => {
      const mesh = lampMeshes.current[groupIndex];
      if (!mesh) return;
      group.signals.forEach((signal, index) => setSignalMatrix(mesh, index, signal, LAMP_Y[group.color], 0.23, 0.35));
      mesh.instanceMatrix.needsUpdate = true;
    });
  }, [lampGroups, signals]);

  useFrame(({ clock }) => {
    if (clock.elapsedTime - lastUpdate.current < 0.1) return;
    lastUpdate.current = clock.elapsedTime;
    lampGroups.forEach((group, groupIndex) => {
      const mesh = lampMeshes.current[groupIndex];
      if (!mesh) return;
      group.signals.forEach((signal, index) => {
        const phase = trafficPhase(clock.elapsedTime, signal.axis, signal.offset);
        mesh.setColorAt(index, new THREE.Color(isLit(phase, group.color) ? BRIGHT[group.color] : DARK[group.color]));
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  });

  return (
    <group>
      <instancedMesh ref={poles} args={[undefined, undefined, signals.length]} castShadow>
        <cylinderGeometry args={[0.08, 0.12, 3.3, 8]} />
        <meshStandardMaterial color="#565d5e" metalness={0.65} roughness={0.45} />
      </instancedMesh>
      <instancedMesh ref={housings} args={[undefined, undefined, signals.length]} castShadow>
        <boxGeometry args={[0.62, 1.58, 0.4]} />
        <meshStandardMaterial color="#202523" roughness={0.72} />
      </instancedMesh>
      {lampGroups.map((group, index) => (
        <instancedMesh
          key={`${group.axis}-${group.color}`}
          ref={(mesh) => { if (mesh) lampMeshes.current[index] = mesh; }}
          args={[undefined, undefined, group.signals.length]}
        >
          <sphereGeometry args={[0.2, 16, 10]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </instancedMesh>
      ))}
    </group>
  );
}
