#!/usr/bin/env python3
"""One-off, run after build-ramps.py: ends the northbound ramp of Route 4 in the right lane, not the middle one.

build-ramps.py leads a ramp that stops short of the carriageway 60 m on into the middle lane (offset 7 m).
The Givat Shmuel northbound ramp (from Rabbi Kahaneman street) already reaches the middle of the rightmost
lane in the map data, so that tail carried it across into the middle lane. This drops the tail.
"""
import json
import math

LANE, MEDIAN = 3.6, 1.0
RIGHT_LANE = MEDIAN + 2.5 * LANE  # 10 m from the median: middle of the rightmost of three lanes
NAME = "עלייה לכביש 4 צפון"

man = json.load(open("src/game/data/road-4.json"))
paths = [f"public/roads/4/{i}.json" for i in range(len(man["chunks"]))]
chunks = [json.load(open(p)) for p in paths]
axis = []
for c in chunks:
    axis.extend(c["pts"][1 if axis else 0:])


def offset(p):
    best = (float("inf"), 0.0)
    for a, b in zip(axis, axis[1:]):
        dx, dz = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dz)
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length**2))
        x, z = a[0] + dx * t, a[1] + dz * t
        d = math.hypot(p[0] - x, p[1] - z)
        if d < best[0]:
            best = (d, ((p[0] - x) * -dz + (p[1] - z) * dx) / length)
    return best[1]


end = None
for c in chunks:
    for r in c["ramps"]:
        if r["name"] != NAME:
            continue
        if not 0 < offset(r["pts"][-1]) <= RIGHT_LANE:
            continue  # not a piece that ends inside the northbound carriageway
        cut = next(i for i, p in enumerate(r["pts"]) if 0 < offset(p) <= RIGHT_LANE)
        if cut == len(r["pts"]) - 1:
            continue
        r["pts"], r["free"], r["span"] = r["pts"][:cut + 1], r["free"][:cut + 1], r["span"][:cut + 1]
        end = r["pts"][-1][:2]
if end is None:
    raise SystemExit("no tail to drop")

for c, path in zip(chunks, paths):
    json.dump(c, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
access = man["access"]["north"]
stop = next(i for i, p in enumerate(access) if p == end)
man["access"]["north"] = access[:stop + 1]
json.dump(man, open("src/game/data/road-4.json", "w"), ensure_ascii=False, separators=(",", ":"))
print("Northbound ramp now ends in the right lane at", end)
