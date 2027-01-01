#!/usr/bin/env python3
"""One-off: turns an OpenStreetMap extract of a highway into 1 km chunks the game streams.

Input : an Overpass `out geom tags` JSON of the road's one-way carriageways (ODbL).
Output: src/game/data/road-<id>.json (small manifest, bundled) and public/roads/<id>/<n>.json (fetched while driving).
Usage : python3 scripts/build-road.py 4 "כביש 4" /tmp/osm/r4.json
"""
import json, math, sys, collections, os

ROAD, NAME, SRC = sys.argv[1], sys.argv[2], sys.argv[3]
# Origin of the Bnei Brak map, so the highway lines up with the city streets.
LAT0, LON0 = float(os.environ.get("LAT0", "32.0835")), float(os.environ.get("LON0", "34.8385"))
R = 111320.0
CHUNK, STEP, OFFSET = 1000.0, 20.0, 9.5  # chunk length, point spacing, carriageway centre -> median
DEFAULT_LANES = int(os.environ.get("DEFAULT_LANES", "3"))  # lanes per direction when the map has no lanes tag

def xz(p): return ((p["lon"] - LON0) * R * math.cos(math.radians(LAT0)), -(p["lat"] - LAT0) * R)

ways = [w for w in json.load(open(SRC))["elements"] if w["type"] == "way"]
main = [w for w in ways if not w["tags"].get("highway", "").endswith("_link")]
key = lambda p: (round(p["lat"], 7), round(p["lon"], 7))
lats = [p["lat"] for w in main for p in w["geometry"]]
lons = [p["lon"] for w in main for p in w["geometry"]]
# The road runs mostly north-south or mostly east-west: follow the axis it spans further.
axis_key = "lat" if max(lats) - min(lats) > max(lons) - min(lons) else "lon"
one_way = [w for w in main if w["geometry"][-1][axis_key] > w["geometry"][0][axis_key]]
by_start = {key(w["geometry"][0]): w for w in one_way}
ends = {key(w["geometry"][-1]) for w in one_way}
# Longest chain of carriageway ways joined end to start.
best = []
for w in one_way:
    if key(w["geometry"][0]) in ends: continue
    chain, seen = [], set()
    while w and w["id"] not in seen:
        seen.add(w["id"]); chain.append(w); w = by_start.get(key(w["geometry"][-1]))
    if len(chain) > len(best): best = chain

line, tags = [], []  # tags[i] = (lanes, limit) of the way that point i belongs to
for w in best:
    t = (int(w["tags"].get("lanes", DEFAULT_LANES)), int(w["tags"].get("maxspeed", 90)))
    for p in w["geometry"][(1 if line else 0):]:
        line.append(xz(p)); tags.append(t)

def resample(pts, meta, step):
    out, om, acc = [pts[0]], [meta[0]], 0.0
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]; d = math.dist(a, b); pos = step - acc
        while pos <= d:
            t = pos / d; out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)); om.append(meta[i]); pos += step
        acc = (acc + d) % step
    return out, om

line, tags = resample(line, tags, STEP)
# Shift from the northbound carriageway to the median: left of the direction of travel.
axis = []
for i, p in enumerate(line):
    a, b = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]
    dx, dz = b[0] - a[0], b[1] - a[1]; n = math.hypot(dx, dz) or 1
    axis.append((round(p[0] + dz / n * OFFSET, 1), round(p[1] - dx / n * OFFSET, 1)))

per = int(CHUNK / STEP)
os.makedirs(f"public/roads/{ROAD}", exist_ok=True)
chunks, bounds = [], [axis[0]]
for n, i in enumerate(range(0, len(axis) - 1, per)):
    pts = axis[i:i + per + 1]
    if len(pts) < 2: break
    t = collections.Counter(tags[i:i + per + 1]).most_common(1)[0][0]
    length = sum(math.dist(pts[k], pts[k + 1]) for k in range(len(pts) - 1))
    chunks.append({"length": round(length, 1), "lanes": t[0], "limit": t[1]})
    bounds.append(pts[-1])
    json.dump({"id": n, "pts": pts}, open(f"public/roads/{ROAD}/{n}.json", "w"), separators=(",", ":"))
manifest = {"id": ROAD, "name": NAME, "length": round(sum(c["length"] for c in chunks), 1), "axis": bounds, "chunks": chunks}
json.dump(manifest, open(f"src/game/data/road-{ROAD}.json", "w"), ensure_ascii=False, separators=(",", ":"))
print(len(best), "ways,", len(chunks), "chunks,", manifest["length"], "m")
