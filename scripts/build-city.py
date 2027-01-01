#!/usr/bin/env python3
"""One-off: turns OpenStreetMap extracts of a city into the compact map the game drives on (ODbL).

Input : an Overpass `out geom` JSON of the city's roads and traffic signals, and one of its buildings.
Output: src/game/data/<id>.json — roads {name, w, pts}, buildings {h, pts}, signals.
Usage : python3 scripts/build-city.py elad /tmp/osm/elad-roads.json /tmp/osm/elad-buildings.json

Env:
  LAT0, LON0     origin of the game's map, so the city lines up with the streamed highways
  BBOX           lat_min,lon_min,lat_max,lon_max — ways whose middle is outside are dropped
  EXCLUDE_REFS   comma-separated route numbers (e.g. 4711,444) that are streamed roads, not city streets
"""
import json, math, os, sys, collections

CITY, ROADS_SRC, BUILDINGS_SRC = sys.argv[1], sys.argv[2], sys.argv[3]
LAT0, LON0 = float(os.environ.get("LAT0", "32.0835")), float(os.environ.get("LON0", "34.8385"))
R = 111320.0
lat0, lon0, lat1, lon1 = (float(v) for v in os.environ["BBOX"].split(","))
EXCLUDE = {r.strip() for r in os.environ.get("EXCLUDE_REFS", "").split(",") if r.strip()}

def xz(p): return [round((p["lon"] - LON0) * R * math.cos(math.radians(LAT0)), 1), round(-(p["lat"] - LAT0) * R, 1)]

def middle(geom):
    return sum(p["lat"] for p in geom) / len(geom), sum(p["lon"] for p in geom) / len(geom)

def inside(geom):
    lat, lon = middle(geom)
    return lat0 <= lat <= lat1 and lon0 <= lon <= lon1

# Street width in metres by the road's class: city arteries, residential streets, service lanes.
WIDTH = {"trunk": 10, "primary": 10, "secondary": 10, "tertiary": 7.5, "unclassified": 7.5, "residential": 7.5, "living_street": 6, "service": 6}

ways = [e for e in json.load(open(ROADS_SRC))["elements"] if e["type"] == "way"]
roads = []
for w in ways:
    t = w["tags"]
    if t.get("highway") not in WIDTH or t.get("ref") in EXCLUDE or t.get("area") == "yes": continue
    geom = w["geometry"]
    if len(geom) < 2 or not inside(geom): continue
    pts = [xz(p) for p in geom]
    if len(pts) > 1 and math.dist(pts[0], pts[-1]) < 0.5: pts = pts[:-1]  # a loop, drawn from its own points
    if len(pts) < 2: continue
    roads.append({"name": t.get("name", ""), "w": WIDTH[t["highway"]], "pts": pts})

buildings = []
for w in (e for e in json.load(open(BUILDINGS_SRC))["elements"] if e["type"] == "way"):
    geom = w["geometry"]
    if len(geom) < 4 or not inside(geom): continue
    pts = [xz(p) for p in geom]
    if math.dist(pts[0], pts[-1]) < 0.5: pts = pts[:-1]
    if len(pts) < 3: continue
    levels = w["tags"].get("building:levels")
    h = min(30, max(9, 3 * int(levels))) if levels and levels.isdigit() else 9
    buildings.append({"h": h, "pts": pts})

# Every traffic signal node becomes the four corner lights of its junction, as the grid city does.
signals = []
nodes = [e for e in json.load(open(ROADS_SRC))["elements"] if e["type"] == "node" and e["tags"].get("highway") == "traffic_signals"]
for i, n in enumerate(nodes):
    if not (lat0 <= n["lat"] <= lat1 and lon0 <= n["lon"] <= lon1): continue
    x, z = xz(n)
    offset = (i * 3 + 20) % 4
    side = 3.5
    signals += [
        {"x": round(x + side, 1), "z": round(z + side, 1), "rotation": 0, "axis": "NS", "offset": offset},
        {"x": round(x - side, 1), "z": round(z - side, 1), "rotation": math.pi, "axis": "NS", "offset": offset},
        {"x": round(x + side, 1), "z": round(z - side, 1), "rotation": math.pi / 2, "axis": "EW", "offset": offset},
        {"x": round(x - side, 1), "z": round(z + side, 1), "rotation": -math.pi / 2, "axis": "EW", "offset": offset},
    ]

json.dump({"roads": roads, "buildings": buildings, "signals": signals}, open(f"src/game/data/{CITY}.json", "w"), ensure_ascii=False, separators=(",", ":"))
xs = [p[0] for r in roads for p in r["pts"]]
zs = [p[1] for r in roads for p in r["pts"]]
named = len({r["name"] for r in roads if r["name"]})
print(f"{len(roads)} roads ({named} named), {len(buildings)} buildings, {len(signals)} signals; x {min(xs):.0f}..{max(xs):.0f}, z {min(zs):.0f}..{max(zs):.0f}")
