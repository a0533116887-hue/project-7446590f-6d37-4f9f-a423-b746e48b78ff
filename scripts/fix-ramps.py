#!/usr/bin/env python3
"""One-off, run after build-ramps.py and build-exits.py: makes the ramps of a road drivable from the city map beside it.

- Evens out the height where an elevated ramp starts at a fork, so the climb begins at the fork's own height.
- Opens the end of a ramp that meets a city street or another ramp (no end wall there).
- Drops bridge piers that would stand on a ground-level ramp.
- Removes city roads and buildings that lie on the road's own carriageways.
Usage : python3 scripts/fix-ramps.py 4 bnei-brak
"""
import json, math, sys

ROAD, CITY = sys.argv[1], sys.argv[2]
GRADE, JOIN, CORRIDOR = 0.115, 12.0, 16.0
man = json.load(open(f"src/game/data/road-{ROAD}.json"))
chunks = [json.load(open(f"public/roads/{ROAD}/{i}.json")) for i in range(len(man["chunks"]))]
city_path = f"src/game/data/{CITY}.json"
city = json.load(open(city_path))
dump = lambda o, p: json.dump(o, open(p, "w"), ensure_ascii=False, separators=(",", ":"))

def seg_dist(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; l2 = dx * dx + dz * dz or 1
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)); return math.dist(p[:2], (a[0] + dx * t, a[1] + dz * t))
def line_dist(p, line): return min(seg_dist(p, line[i - 1], line[i]) for i in range(1, len(line)))
height = lambda p: p[2] if len(p) > 2 else 0

# The same piece is stored in every chunk it runs beside: fix each copy the same way.
pieces = [r for c in chunks for r in c["ramps"]]
ends, shared = {}, {}
for r in {(tuple(map(tuple, r["pts"]))): r for r in pieces if r["drive"]}.values():
    for e in (0, -1):
        k = tuple(r["pts"][e][:2]); ends[k] = min(ends.get(k, 1e9), height(r["pts"][e])); shared[k] = shared.get(k, 0) + 1
fixed = opened = 0
for r in pieces:
    if not r["drive"]: continue
    for e in (0, -1):
        base = ends[tuple(r["pts"][e][:2])]
        if height(r["pts"][e]) > base:
            order = range(len(r["pts"])) if e == 0 else range(len(r["pts"]) - 1, -1, -1)
            d, prev = 0.0, None
            for i in order:
                p = r["pts"][i]
                if prev is not None: d += math.dist(p[:2], prev[:2])
                prev = p
                y = round(min(height(p), base + d * GRADE), 2)
                r["pts"][i] = p[:2] + ([y] if y else [])
            fixed += 1
        if r["caps"][e] and (shared[tuple(r["pts"][e][:2])] > 1 or any(line_dist(r["pts"][e], s["pts"]) < JOIN for s in city["roads"])): r["caps"][e] = 0; opened += 1

ground = [r for r in pieces if r["drive"]]
dropped = 0
for c in chunks:
    keep = []
    for x, z, y in c["piers"]:
        on_ramp = any(height(r["pts"][i]) < 2 and seg_dist((x, z), r["pts"][i - 1], r["pts"][i]) < r["w"] / 2 + 0.8 for r in ground for i in range(1, len(r["pts"])))
        if on_ramp: dropped += 1
        else: keep.append([x, z, y])
    c["piers"] = keep
    dump(c, f"public/roads/{ROAD}/{c['id']}.json")

axis = []
for c in chunks: axis += c["pts"][(1 if axis else 0):]
roads = [r for r in city["roads"] if min(line_dist(p, axis) for p in r["pts"]) > CORRIDOR]
buildings = [b for b in city["buildings"] if min(line_dist(p, axis) for p in b["pts"]) > CORRIDOR + 2]
print("heights evened:", fixed, "ends opened:", opened, "piers dropped:", dropped, "city roads removed:", len(city["roads"]) - len(roads), "buildings removed:", len(city["buildings"]) - len(buildings))
city["roads"], city["buildings"] = roads, buildings
dump(city, city_path)
