import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { blocks, CELL, GRID, ROAD_HALF } from "./world";

function makeTex(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 256, repeat = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function noise(g: CanvasRenderingContext2D, size: number, base: string, amount: number) {
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 5000; i++) {
    const shade = Math.random() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * amount})`;
    g.fillRect(Math.random() * size, Math.random() * size, 1.5, 1.5);
  }
}

function StreetTrees() {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const positions = useMemo(() => blocks.flatMap((block) => {
    const w = CELL - ROAD_HALF * 2;
    return [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({
      x: block.cx + sx * (w / 2 - 1.5),
      z: block.cz + sz * (w / 2 - 1.5),
      scale: 0.85 + ((Math.abs(block.cx + block.cz + sx * 7 + sz * 11) % 10) / 35),
    })));
  }), []);

  useLayoutEffect(() => {
    if (!trunks.current || !crowns.current) return;
    const transform = new THREE.Object3D();
    positions.forEach((position, index) => {
      transform.position.set(position.x, 1.2 * position.scale, position.z);
      transform.scale.setScalar(position.scale);
      transform.updateMatrix();
      trunks.current!.setMatrixAt(index, transform.matrix);
      transform.position.y = 3.15 * position.scale;
      transform.rotation.y = index * 1.7;
      transform.updateMatrix();
      crowns.current!.setMatrixAt(index, transform.matrix);
      const shade = 0.82 + (index % 5) * 0.055;
      crowns.current!.setColorAt(index, new THREE.Color("#587c43").multiplyScalar(shade));
    });
    trunks.current.instanceMatrix.needsUpdate = true;
    crowns.current.instanceMatrix.needsUpdate = true;
    if (crowns.current.instanceColor) crowns.current.instanceColor.needsUpdate = true;
  }, [positions]);

  return (
    <>
      <instancedMesh ref={trunks} args={[undefined, undefined, positions.length]} castShadow>
        <cylinderGeometry args={[0.15, 0.23, 2.4, 8]} />
        <meshStandardMaterial color="#594738" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, positions.length]} castShadow>
        <icosahedronGeometry args={[1.45, 2]} />
        <meshStandardMaterial color="#ffffff" roughness={0.95} />
      </instancedMesh>
    </>
  );
}

function Crosswalks() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const stopLines = useRef<THREE.InstancedMesh>(null);
  const stripes = useMemo(() => {
    const result: { x: number; z: number; rotation: number }[] = [];
    for (let i = -GRID + 1; i < GRID; i++) for (let j = -GRID + 1; j < GRID; j++) {
      for (const side of [-1, 1]) for (let stripe = -5; stripe <= 5; stripe++) {
        result.push({ x: i * CELL + stripe * 1.05, z: j * CELL + side * 9.2, rotation: 0 });
        result.push({ x: i * CELL + side * 9.2, z: j * CELL + stripe * 1.05, rotation: Math.PI / 2 });
      }
    }
    return result;
  }, []);
  const stops = useMemo(() => {
    const result: { x: number; z: number; rotation: number }[] = [];
    for (let i = -GRID + 1; i < GRID; i++) for (let j = -GRID + 1; j < GRID; j++) {
      const x = i * CELL, z = j * CELL;
      result.push(
        { x: x + 3.2, z: z + 11.4, rotation: 0 },
        { x: x - 3.2, z: z - 11.4, rotation: 0 },
        { x: x + 11.4, z: z - 3.2, rotation: Math.PI / 2 },
        { x: x - 11.4, z: z + 3.2, rotation: Math.PI / 2 },
      );
    }
    return result;
  }, []);

  useLayoutEffect(() => {
    const transform = new THREE.Object3D();
    if (mesh.current) {
      stripes.forEach((stripe, index) => {
        transform.position.set(stripe.x, 0.035, stripe.z);
        transform.rotation.set(0, stripe.rotation, 0);
        transform.updateMatrix();
        mesh.current!.setMatrixAt(index, transform.matrix);
      });
      mesh.current.instanceMatrix.needsUpdate = true;
    }
    if (stopLines.current) {
      stops.forEach((stop, index) => {
        transform.position.set(stop.x, 0.038, stop.z);
        transform.rotation.set(0, stop.rotation, 0);
        transform.updateMatrix();
        stopLines.current!.setMatrixAt(index, transform.matrix);
      });
      stopLines.current.instanceMatrix.needsUpdate = true;
    }
  }, [stops, stripes]);

  return (
    <>
      <instancedMesh ref={mesh} args={[undefined, undefined, stripes.length]} receiveShadow>
        <boxGeometry args={[0.48, 0.018, 2.8]} />
        <meshStandardMaterial color="#dddcd2" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={stopLines} args={[undefined, undefined, stops.length]} receiveShadow>
        <boxGeometry args={[5.8, 0.02, 0.34]} />
        <meshStandardMaterial color="#e4e3da" roughness={0.88} />
      </instancedMesh>
    </>
  );
}

export function City() {
  const span = GRID * CELL * 2;
  const { roadX, roadZ, ground, sidewalk, walls } = useMemo(() => {
    const road = (vertical: boolean) => makeTex((g, s) => {
      noise(g, s, "#343638", 0.1);
      g.fillStyle = "#d8d8cf";
      if (vertical) { g.fillRect(8, 0, 3, s); g.fillRect(s - 11, 0, 3, s); }
      else { g.fillRect(0, 8, s, 3); g.fillRect(0, s - 11, s, 3); }
      g.fillStyle = "#d8d8cf";
      for (let i = 0; i < s; i += 64) vertical ? g.fillRect(s / 2 - 2, i, 4, 34) : g.fillRect(i, s / 2 - 2, 34, 4);
      g.strokeStyle = "rgba(10,12,13,0.18)";
      g.lineWidth = 1;
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        const x = Math.random() * s, y = Math.random() * s;
        g.moveTo(x, y); g.lineTo(x + Math.random() * 20 - 10, y + Math.random() * 35); g.stroke();
      }
    }, 512);
    const roadX = road(true); roadX.repeat.set(1, span / 14);
    const roadZ = road(false); roadZ.repeat.set(span / 14, 1);
    const ground = makeTex((g, s) => noise(g, s, "#7d8575", 0.07), 256, 60);
    const sidewalk = makeTex((g, s) => {
      noise(g, s, "#aaa9a2", 0.06);
      g.strokeStyle = "rgba(65,65,62,0.3)"; g.lineWidth = 2;
      for (let i = 0; i <= s; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(s, i); g.stroke(); }
    }, 256, 5);
    const palette = ["#c9bda9", "#a7aaa9", "#b78567", "#8796a0", "#d2cec2"];
    const walls = palette.map((color) => makeTex((g, s) => {
      noise(g, s, color, 0.045);
      for (let y = 14; y < s; y += 48) for (let x = 14; x < s; x += 48) {
        g.fillStyle = "rgba(235,232,215,0.65)"; g.fillRect(x - 3, y - 3, 28, 34);
        g.fillStyle = Math.random() > 0.82 ? "#d9c58e" : "#263844"; g.fillRect(x, y, 22, 27);
        const glass = g.createLinearGradient(x, y, x + 22, y + 27);
        glass.addColorStop(0, "rgba(210,230,238,0.4)"); glass.addColorStop(0.5, "rgba(70,100,116,0.12)"); glass.addColorStop(1, "rgba(10,25,34,0.35)");
        g.fillStyle = glass; g.fillRect(x, y, 22, 27);
        g.fillStyle = "rgba(220,225,220,0.5)"; g.fillRect(x + 10, y, 2, 27); g.fillRect(x, y + 13, 22, 2);
        g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(x - 3, y + 31, 28, 3);
      }
    }, 512));
    return { roadX, roadZ, ground, sidewalk, walls };
  }, [span]);

  const lines = Array.from({ length: GRID * 2 + 1 }, (_, i) => (i - GRID) * CELL);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow position-y={-0.02}>
        <planeGeometry args={[span + 200, span + 200]} />
        <meshStandardMaterial map={ground} roughness={1} />
      </mesh>
      {lines.map((p) => (
        <group key={p}>
          <mesh rotation-x={-Math.PI / 2} position={[p, 0.01, 0]} receiveShadow>
            <planeGeometry args={[ROAD_HALF * 2, span + ROAD_HALF * 2]} />
            <meshStandardMaterial map={roadX} roughness={0.86} metalness={0.04} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.015, p]} receiveShadow>
            <planeGeometry args={[span + ROAD_HALF * 2, ROAD_HALF * 2]} />
            <meshStandardMaterial map={roadZ} roughness={0.86} metalness={0.04} />
          </mesh>
        </group>
      ))}
      <Crosswalks />
      {blocks.map((block, i) => {
        const w = CELL - ROAD_HALF * 2;
        const bw = w - 8;
        return (
          <group key={i} position={[block.cx, 0, block.cz]}>
            <mesh position-y={0.12} receiveShadow>
              <boxGeometry args={[w, 0.24, w]} />
              <meshStandardMaterial map={sidewalk} roughness={0.96} />
            </mesh>
            <mesh position-y={block.h / 2 + 0.24} castShadow receiveShadow>
              <boxGeometry args={[bw, block.h, bw]} />
              <meshStandardMaterial map={walls[block.color] ?? null} roughness={0.76} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} position-y={block.h + 0.25}>
              <planeGeometry args={[bw, bw]} />
              <meshStandardMaterial color="#626461" roughness={0.98} />
            </mesh>
          </group>
        );
      })}
      <StreetTrees />
    </group>
  );
}
