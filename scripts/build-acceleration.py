#!/usr/bin/env python3
"""Add the southbound acceleration lane after fix-ramps.py. Re-runnable.

Uses the existing Route 4 centreline, not a surveyed lane layout. The 150 m
parallel run and 100 m eased taper are simulator design values.
"""
import json
import math

paths = [f"public/roads/4/{i}.json" for i in range(18)]
chunks = [json.load(open(p)) for p in paths]
for c in chunks:
    c["ramps"] = [r for r in c.get("ramps", []) if not r.get("merge")]
axis = []
for c in chunks:
    axis.extend(c["pts"][1 if axis else 0:])
dist = [0.0]
for a, b in zip(axis, axis[1:]):
    dist.append(dist[-1] + math.dist(a, b))
name = "עלייה לכביש 4 דרום"
ramps = [r for c in chunks for r in c["ramps"] if r["name"] == name]
end = ramps[0]["pts"][-1]
best = (float("inf"), 0, 0)
for i, (a, b) in enumerate(zip(axis, axis[1:])):
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dz)
    t = max(0, min(1, ((end[0] - a[0]) * dx + (end[1] - a[1]) * dz) / length**2))
    x, z = a[0] + t * dx, a[1] + t * dz
    d = math.hypot(end[0] - x, end[1] - z)
    if d < best[0]:
        best = (d, dist[i] + t * length, ((end[0] - x) * -dz + (end[1] - z) * dx) / length)
def at(s, offset):
    i = next(i for i in range(len(dist) - 1) if dist[i + 1] >= s)
    a, b = axis[i], axis[i + 1]
    length = dist[i + 1] - dist[i]
    t = (s - dist[i]) / length
    dx, dz = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    return [round(a[0] + (b[0] - a[0]) * t - dz * offset, 1), round(a[1] + (b[1] - a[1]) * t + dx * offset, 1)]
pts, widths = [end[:2]], [ramps[0]["w"]]
for d in range(10, 251, 10):
    t = max(0, (d - 150) / 100)
    ease = t * t * (3 - 2 * t)
    pts.append(at(best[1] - d, best[2] + (-10 - best[2]) * ease))
    widths.append(round(7 + (3.6 - 7) * ease if d >= 30 else 11.9 + (7 - 11.9) * d / 30, 2))
ramp = dict(name=name, w=11.9, drive=True, merge=True, pts=pts, widths=widths, free=[0]*len(pts), span=[0]*len(pts), caps=[0, 0])
for c, path in zip(chunks, paths):
    if any(math.dist(p, q) < 300 for p in pts for q in c["pts"]):
        c["ramps"].append(ramp)
    with open(path, "w") as f:
        json.dump(c, f, ensure_ascii=False, separators=(",", ":"))
path = "src/game/data/road-4.json"
man = json.load(open(path))
access = man["access"]["south"]
# Keep the original approach, replacing only an earlier generated extension.
join = next(i for i, p in enumerate(access) if p == end[:2])
man["access"]["south"] = access[:join + 1] + pts[3::3] + ([pts[-1]] if pts[-1] != pts[3::3][-1] else [])
with open(path, "w") as f:
    json.dump(man, f, ensure_ascii=False, separators=(",", ":"))
print("Southbound: 150 m acceleration lane + 100 m taper into the right lane")