// City layout: road lines every CELL metres on X and Z, blocks between them.
export const CELL = 50;
export const ROAD_HALF = 7; // road + 0 margin
export const CURB = 9; // collision edge from road centre line
export const GRID = 5; // blocks from centre each way

export interface Block { cx: number; cz: number; h: number; color: number }

function rand(i: number) { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); }

export const blocks: Block[] = [];
for (let i = -GRID; i < GRID; i++)
  for (let j = -GRID; j < GRID; j++) {
    const r = rand(i * 31 + j * 7 + 3);
    blocks.push({ cx: i * CELL + CELL / 2, cz: j * CELL + CELL / 2, h: 8 + r * 40, color: Math.floor(rand(i + j * 13) * 5) });
  }

/** Pushes a point out of any block; returns true on collision. */
export function collide(p: { x: number; z: number }, radius = 1.2): boolean {
  const lim = GRID * CELL - ROAD_HALF;
  let hit = false;
  if (Math.abs(p.x) > lim) { p.x = Math.sign(p.x) * lim; hit = true; }
  if (Math.abs(p.z) > lim) { p.z = Math.sign(p.z) * lim; hit = true; }
  const half = CELL / 2 - CURB + radius;
  const bx = Math.floor(p.x / CELL) * CELL + CELL / 2;
  const bz = Math.floor(p.z / CELL) * CELL + CELL / 2;
  const dx = p.x - bx, dz = p.z - bz;
  if (Math.abs(dx) < half && Math.abs(dz) < half) {
    if (half - Math.abs(dx) < half - Math.abs(dz)) p.x = bx + Math.sign(dx) * half;
    else p.z = bz + Math.sign(dz) * half;
    hit = true;
  }
  return hit;
}

/** True when the car's outer wheels are up against the curb of the grid city's roads. */
export function onGridCurb(p: { x: number; z: number }): boolean {
  const off = (v: number) => Math.abs(v - Math.round(v / CELL) * CELL);
  return Math.min(off(p.x), off(p.z)) > ROAD_HALF - 0.9;
}
