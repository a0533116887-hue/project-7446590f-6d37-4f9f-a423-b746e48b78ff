import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { CarState } from "./physics";

function normalize(scene: THREE.Group, removeDisplayCloth = false) {
  const clone = scene.clone(true);
  if (removeDisplayCloth) clone.getObjectByName("Fabric")?.removeFromParent();
  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());
  const scale = 4.4 / Math.max(size.x, size.z);
  clone.scale.setScalar(scale);
  const scaledBox = new THREE.Box3().setFromObject(clone);
  const center = scaledBox.getCenter(new THREE.Vector3());
  clone.position.set(-center.x, -scaledBox.min.y, -center.z);
  clone.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = true;
    object.receiveShadow = true;
    const materials = (Array.isArray(object.material) ? object.material : [object.material]).map((material) => material.clone());
    object.material = Array.isArray(object.material) ? materials : materials[0]!;
    materials.forEach((material) => {
      if (material instanceof THREE.MeshStandardMaterial) material.envMapIntensity = 1.15;
    });
  });
  return clone;
}

/** Repaints the body panels of the car's colour texture (its right half and top strip), leaving wheels, lights and seats. */
function paintBody(map: THREE.Texture, color: string): THREE.Texture {
  const image = map.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  canvas.width = image.width; canvas.height = image.height;
  const g = canvas.getContext("2d")!;
  g.drawImage(image, 0, 0);
  g.fillStyle = color;
  g.fillRect(canvas.width / 2, 0, canvas.width / 2, canvas.height);
  g.fillRect(canvas.width / 4, 0, canvas.width / 4, canvas.height / 4);
  const painted = map.clone();
  painted.image = canvas;
  painted.needsUpdate = true;
  return painted;
}

function DetailedCarModel({ car, color }: { car: CarState; color: string }) {
  const { scene } = useGLTF("/models/car.glb");
  const model = useMemo(() => normalize(scene, true), [scene]);
  const emissiveMaterials = useMemo(() => {
    const materials = new Set<THREE.MeshStandardMaterial>();
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const list = Array.isArray(object.material) ? object.material : [object.material];
      list.forEach((material) => { if (material instanceof THREE.MeshStandardMaterial && material.emissiveMap) materials.add(material); });
    });
    return Array.from(materials);
  }, [model]);
  useEffect(() => {
    const bodies: THREE.MeshStandardMaterial[] = [];
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const list = Array.isArray(object.material) ? object.material : [object.material];
      list.forEach((material) => { if (material instanceof THREE.MeshStandardMaterial && material.name === "ToyCar") bodies.push(material); });
    });
    const body = bodies[0];
    if (!body?.map) return;
    const original = (body.userData["originalMap"] ??= body.map) as THREE.Texture;
    const painted = paintBody(original, color);
    body.map = painted;
    body.needsUpdate = true;
    return () => painted.dispose();
  }, [model, color]);
  useFrame(() => {
    emissiveMaterials.forEach((material) => { material.emissiveIntensity = car.braking ? 2.8 : 0.8; });
  });
  // The model faces +Z; the simulation's forward is -Z.
  return <group rotation-y={Math.PI}><primitive object={model} /></group>;
}

function FallbackCarModel({ car }: { car: CarState }) {
  const { scene } = useGLTF("/models/fallback-car.glb");
  const model = useMemo(() => normalize(scene), [scene]);
  const wheels = useMemo(() => ({
    frontLeft: model.getObjectByName("wheel-front-left"),
    frontRight: model.getObjectByName("wheel-front-right"),
    backLeft: model.getObjectByName("wheel-back-left"),
    backRight: model.getObjectByName("wheel-back-right"),
  }), [model]);
  const spin = useRef(0);
  const brakeMaterials = useRef<THREE.MeshStandardMaterial[]>([]);

  useFrame((_, delta) => {
    spin.current += (car.speed * Math.min(delta, 0.05)) / 0.38;
    brakeMaterials.current.forEach((material) => { material.emissiveIntensity = car.braking ? 3 : 0.4; });
    for (const wheel of [wheels.backLeft, wheels.backRight]) {
      if (wheel) wheel.rotation.x = spin.current;
    }
    for (const wheel of [wheels.frontLeft, wheels.frontRight]) {
      if (!wheel) continue;
      wheel.rotation.y = car.steerAngle;
      wheel.rotation.x = spin.current;
    }
  });

  return (
    <group>
      <group rotation-y={Math.PI}><primitive object={model} /></group>
      {[-0.62, 0.62].map((x) => (
        <mesh key={x} position={[x, 0.82, 2.12]}>
          <boxGeometry args={[0.3, 0.18, 0.06]} />
          <meshStandardMaterial ref={(material) => { if (material && !brakeMaterials.current.includes(material)) brakeMaterials.current.push(material); }} color="#9b130d" emissive="#ff2114" emissiveIntensity={0.4} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

// Still renders a complete, drivable car if the local model request is blocked.
function DrawnCar({ color }: { color: string }) {
  return (
    <group>
      <mesh position-y={0.72} castShadow><boxGeometry args={[1.95, 0.65, 4.25]} /><meshStandardMaterial color={color} metalness={0.65} roughness={0.25} /></mesh>
      <mesh position={[0, 1.28, 0.15]} castShadow><boxGeometry args={[1.7, 0.62, 2.15]} /><meshStandardMaterial color="#14232d" metalness={0.45} roughness={0.16} /></mesh>
      {[-0.96, 0.96].map((x) => [-1.35, 1.35].map((z) => (
        <mesh key={`${x}${z}`} position={[x, 0.4, z]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.39, 0.39, 0.3, 24]} /><meshStandardMaterial color="#111214" roughness={0.85} /></mesh>
      )))}
    </group>
  );
}

class ModelBoundary extends Component<{ children: React.ReactNode; fallback: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function Vehicle({ car, color }: { car: CarState; color: string }) {
  const fallback = (
    <ModelBoundary fallback={<DrawnCar color={color} />}>
      <Suspense fallback={<DrawnCar color={color} />}><FallbackCarModel car={car} /></Suspense>
    </ModelBoundary>
  );

  return (
    <ModelBoundary fallback={fallback}>
      <Suspense fallback={fallback}><DetailedCarModel car={car} color={color} /></Suspense>
    </ModelBoundary>
  );
}
