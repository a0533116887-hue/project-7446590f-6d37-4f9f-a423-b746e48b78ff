import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Bump } from "./bumps";

/** Draws speed humps (yellow raised strips) and potholes (dark patches). */
export function Bumps({ list }: { list: Bump[] }) {
  const humps = useMemo(() => list.filter((b) => b.kind === "hump"), [list]);
  const holes = useMemo(() => list.filter((b) => b.kind === "pothole"), [list]);
  const humpMesh = useRef<THREE.InstancedMesh>(null);
  const holeMesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    humps.forEach((b, i) => { o.position.set(b.x, 0.06, b.z); o.rotation.set(0, b.rot, 0); o.scale.set(b.width, 1, 1); o.updateMatrix(); humpMesh.current?.setMatrixAt(i, o.matrix); });
    holes.forEach((b, i) => { o.position.set(b.x, 0.045, b.z); o.rotation.set(0, i * 1.3, 0); o.scale.set(1, 1, 0.75); o.updateMatrix(); holeMesh.current?.setMatrixAt(i, o.matrix); });
    if (humpMesh.current) humpMesh.current.instanceMatrix.needsUpdate = true;
    if (holeMesh.current) holeMesh.current.instanceMatrix.needsUpdate = true;
  }, [humps, holes]);
  return (
    <>
      {humps.length > 0 && (
        <instancedMesh ref={humpMesh} args={[undefined, undefined, humps.length]} receiveShadow>
          <boxGeometry args={[1, 0.1, 1.6]} />
          <meshStandardMaterial color="#d9a514" roughness={0.85} />
        </instancedMesh>
      )}
      {holes.length > 0 && (
        <instancedMesh ref={holeMesh} args={[undefined, undefined, holes.length]}>
          <cylinderGeometry args={[0.8, 0.8, 0.012, 14]} />
          <meshStandardMaterial color="#17181a" roughness={1} />
        </instancedMesh>
      )}
    </>
  );
}
