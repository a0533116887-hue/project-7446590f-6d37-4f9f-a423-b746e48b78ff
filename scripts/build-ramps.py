#!/usr/bin/env python3
"""One-off: adds ramps, bridges, interchange names and the way in from Bnei Brak to the chunks of a road built by build-road.py.

Input : two Overpass `out geom tags` JSON files (ODbL): the links, bridges and motorway_junction nodes along the road,
        and every drivable way around the interchange used to leave the city.
Usage : python3 scripts/build-ramps.py 4 /tmp/osm/links.json /tmp/osm/local.json
"""
import json, math, sys, heapq, collections

ROAD, LINKS, LOCAL = sys.argv[1], sys.argv[2], sys.argv[3]
LAT0, LON0, R = 32.0835, 34.8385, 111320.0
START = (345, 631)  # south end of Rabbi Kahaneman street on the Bnei Brak map
DECK, SLOPE, STEP, PIECE = 6.5, 90.0, 10.0, 300.0
LANE, SHOULDER, MEDIAN = 3.6, 2.5, 1.0  # as in src/game/chunks.ts
def xz(p): return ((p["lon"] - LON0) * R * math.cos(math.radians(LAT0)), -(p["lat"] - LAT0) * R)

man_path = f"src/game/data/road-{ROAD}.json"
man = json.load(open(man_path))
chunks = [json.load(open(f"public/roads/{ROAD}/{i}.json")) for i in range(len(man["chunks"]))]
axis, owner = [], []
for c in chunks:
    for p in c["pts"][(1 if axis else 0):]: axis.append(p); owner.append(c["id"])
cum = [0.0]
for i in range(1, len(axis)): cum.append(cum[-1] + math.dist(axis[i - 1], axis[i]))
starts = [0.0]
for c in man["chunks"]: starts.append(starts[-1] + c["length"])
def half_width(s):
    i = max(0, min(len(man["chunks"]) - 1, sum(1 for b in starts[1:] if b < s)))
    return man["chunks"][i]["lanes"] * LANE + SHOULDER + MEDIAN

def project(p):
    """(distance, station, signed offset: + is right of the road's direction)"""
    best = (1e9, 0.0, 0.0)
    for i in range(1, len(axis)):
        a, b = axis[i - 1], axis[i]; dx, dz = b[0] - a[0], b[1] - a[1]; l2 = dx * dx + dz * dz
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2))
        d = math.dist(p, (a[0] + dx * t, a[1] + dz * t))
        if d < best[0]: best = (d, cum[i - 1] + t * math.sqrt(l2), math.copysign(d, (p[0] - a[0]) * -dz + (p[1] - a[1]) * dx))
    return best
def at(s, off):
    s = max(0, min(cum[-1], s)); i = max(1, min(len(axis) - 1, next((k for k, c in enumerate(cum) if c >= s), len(axis) - 1)))
    a, b = axis[i - 1], axis[i]; l = cum[i] - cum[i - 1]; t = (s - cum[i - 1]) / l; dx, dz = (b[0] - a[0]) / l, (b[1] - a[1]) / l
    return (a[0] + (b[0] - a[0]) * t - dz * off, a[1] + (b[1] - a[1]) * t + dx * off)

def resample(pts, flags):
    out, of = [pts[0]], [flags[0]]
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]; d = math.dist(a, b); n = max(1, round(d / STEP))
        for k in range(1, n + 1): out.append((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)); of.append(flags[i] and flags[i - 1] if k < n else flags[i])
    return out, of
def width(t): return max(7.0, int(t.get("lanes", 1)) * LANE + 2.5) if t["highway"].endswith("_link") else max(9.0, int(t.get("lanes", 2)) * 3.3 + 2)

def merge_ends(pts):
    """Drops points that sit on the median and leads a ramp that stops short of the carriageway into its middle lane."""
    for end in (0, -1):
        while len(pts) > 2 and abs(project(pts[end])[2]) < 5: pts.pop(end)
        _, s, off = project(pts[end]); sgn = 1 if off > 0 else -1
        if 8 < abs(off) <= half_width(s) + 3:
            p = at(s + sgn * 60 * (1 if end else -1), sgn * 7)
            pts.append(p) if end else pts.insert(0, p)
    return pts

ramps = []  # {name, w, drive, pts, span}
def add(name, w, drive, pts, span):
    pts, span = resample(pts, span)
    ramps.append({"name": name, "w": round(w, 1), "drive": drive, "pts": pts, "span": span})

# 1. The way in from Bnei Brak: shortest legal drive from Kahaneman street to each carriageway.
ways = [w for w in json.load(open(LOCAL))["elements"] if w["type"] == "way"]
key = lambda p: (round(p["lat"], 7), round(p["lon"], 7))
G, pos, W, targets = collections.defaultdict(list), {}, {}, {"north": set(), "south": set()}
for w in ways:
    t, g = w["tags"], w["geometry"]; W[w["id"]] = w
    one = t.get("oneway") == "yes" or t["highway"] in ("motorway", "motorway_link", "trunk_link") or t.get("junction") == "roundabout"
    for i in range(len(g) - 1):
        a, b = key(g[i]), key(g[i + 1]); pos[a], pos[b] = xz(g[i]), xz(g[i + 1]); d = math.dist(pos[a], pos[b])
        G[a].append((b, d, w["id"]))
        if not one: G[b].append((a, d, w["id"]))
    if t.get("ref") == ROAD and t["highway"] in ("trunk", "motorway"):
        targets["north" if g[-1]["lat"] > g[0]["lat"] else "south"].update(key(p) for p in g)
def route(src, goal):
    dist, prev, pq = {src: 0}, {}, [(0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18): continue
        if u in goal:
            path = [(u, None)]
            while u in prev: u, wid = prev[u]; path.append((u, wid))
            return path[::-1]
        for v, l, wid in G[u]:
            if d + l < dist.get(v, 1e18): dist[v] = d + l; prev[v] = (u, wid); heapq.heappush(pq, (d + l, v))
src = min(pos, key=lambda k: math.dist(pos[k], START))
paths = {k: route(src, targets[k]) for k in targets}
used = {wid for p in paths.values() for _, wid in p if wid}
shared = 0
while all(len(p) > shared + 1 for p in paths.values()) and len({p[shared + 1][0] for p in paths.values()}) == 1: shared += 1
def leg(path, a, b, name, merge):
    nodes = path[a:b + 1]
    pts = [pos[n] for n, _ in nodes]
    # a node is on the bridge when the way leaving it or reaching it is one
    br = [bool(W[w]["tags"].get("bridge")) if w else False for _, w in nodes]
    span = [br[i] or (i > 0 and br[i - 1]) for i in range(len(nodes))]
    w = max(width(W[wid]["tags"]) for _, wid in nodes[:-1])
    if merge:
        n = len(pts); pts = merge_ends(pts); span = span[:len(pts)] + [False] * max(0, len(pts) - n)
    add(name, w, True, pts, span)
access = {}
any_path = next(iter(paths.values()))
if shared: leg(any_path, 0, shared, "הרב כהנמן", False)
for k, p in paths.items():
    leg(p, shared, len(p) - 1, "עלייה לכביש " + ROAD + (" צפון" if k == "north" else " דרום"), True)

# 2. Ramps that touch the road, and roads that cross over it.
for e in json.load(open(LINKS))["elements"]:
    if e["type"] != "way" or e["id"] in used: continue
    t, pts = e["tags"], [xz(p) for p in e["geometry"]]
    pr = [project(p) for p in pts]; offs = [p[2] for p in pr]
    crosses = min(offs) < -5 and max(offs) > 5
    if t["highway"].endswith("_link"):
        if min(pr[0][0], pr[-1][0]) > 25: continue
        if crosses: add("", width(t), False, pts, [True] * len(pts)); continue
        name = "יציאה: " + " · ".join(x for x in t["destination"].split(";") if any("\u0590" <= ch <= "\u05ff" for ch in x)) if t.get("destination") else "רמפה"
        add(name, width(t), True, merge_ends(pts), [False] * (len(pts) + 2))
    elif t.get("bridge") and t.get("ref") != ROAD and crosses and min(abs(o) for o in offs) < 40:
        add(t.get("name", ""), width(t), False, pts, [True] * len(pts))

# 3. Heights, free-standing flags, end caps, piers.
def seg_dist(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; l2 = dx * dx + dz * dz or 1
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)); return math.dist(p, (a[0] + dx * t, a[1] + dz * t))
def near_other(p, me, y):
    for o in ramps:
        if o is me or not o["drive"]: continue
        for i in range(1, len(o["pts"])):
            if abs(o["y"][i] - y) < 2 and seg_dist(p, o["pts"][i - 1], o["pts"][i]) < (o["w"] + me["w"]) / 2: return True
    return False
for r in ramps:
    d, ys, acc = [0.0], [], 0.0
    for i in range(1, len(r["pts"])): d.append(d[-1] + math.dist(r["pts"][i - 1], r["pts"][i]))
    sp = [d[i] for i, s in enumerate(r["span"]) if s]
    r["y"] = [round(DECK * max(0, 1 - min((abs(x - s) for s in sp), default=1e9) / SLOPE), 2) for x in d]
    r["proj"] = [project(p) for p in r["pts"]]
piers = []
for r in ramps:
    free = []
    for p, y, pr in zip(r["pts"], r["y"], r["proj"]):
        clear = y > 1 or abs(pr[2]) > half_width(pr[1]) + r["w"] / 2 - 0.5
        free.append(int(r["drive"] and clear and not near_other(p, r, y)))
    r["free"] = free
    r["caps"] = [free[0] if r["drive"] else 0, free[-1] if r["drive"] else 0]
    idx = [i for i, s in enumerate(r["span"]) if s]
    if idx:
        marks = [idx[0], idx[-1]]
        for i in idx[1:]:
            a, b = r["proj"][i - 1], r["proj"][i]; hw = half_width(b[1]) + 1.5
            for line in (0, hw, -hw):
                if (a[2] - line) * (b[2] - line) < 0:
                    t = (line - a[2]) / (b[2] - a[2]); pa, pb = r["pts"][i - 1], r["pts"][i]
                    piers.append((pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, r["y"][i], b[1]))
        piers += [(*r["pts"][i], r["y"][i], r["proj"][i][1]) for i in marks]

# 4. Cut into short pieces and hand each to the chunks it runs beside.
for c in chunks: c["ramps"], c["piers"] = [], []
per = int(PIECE / STEP)
count = 0
for r in ramps:
    n = len(r["pts"])
    for a in range(0, n - 1, per):
        b = min(n - 1, a + per)
        if n - 1 - b < 3: b = n - 1
        piece = {"name": r["name"], "w": r["w"], "drive": r["drive"],
                 "pts": [[round(p[0], 1), round(p[1], 1)] + ([y] if y else []) for p, y in zip(r["pts"][a:b + 1], r["y"][a:b + 1])],
                 "free": r["free"][a:b + 1], "span": [int(s) for s in r["span"][a:b + 1]],
                 "caps": [r["caps"][0] if a == 0 else 0, r["caps"][1] if b == n - 1 else 0]}
        st = [p[1] for p in r["proj"][a:b + 1]]
        for i, c in enumerate(chunks):
            if min(st) - 30 < starts[i + 1] and max(st) + 30 > starts[i]: c["ramps"].append(piece); count += 1
        if b == n - 1: break
for x, z, y, s in piers:
    i = max(0, min(len(chunks) - 1, sum(1 for b in starts[1:] if b < s)))
    chunks[i]["piers"].append([round(x, 1), round(z, 1), y])
for c in chunks: json.dump(c, open(f"public/roads/{ROAD}/{c['id']}.json", "w"), ensure_ascii=False, separators=(",", ":"))

# 5. Manifest: interchange names for signs, and the drive in from the city.
names = collections.defaultdict(list)
for e in json.load(open(LINKS))["elements"]:
    if e["type"] == "node" and e.get("tags", {}).get("name"):
        d, s, _ = project(xz(e))
        if d < 60: names[e["tags"]["name"]].append((s, e["tags"].get("name:en", ""), e["tags"].get("name:ar", "")))
man["interchanges"] = sorted(({"name": k, "en": v[0][1], "ar": v[0][2], "s": round(sum(x[0] for x in v) / len(v))} for k, v in names.items()), key=lambda j: j["s"])
man["access"] = {}
for k, p in paths.items():
    pts, _ = resample([pos[n] for n, _ in p], [False] * len(p))
    pts = merge_ends(pts)
    man["access"][k] = [[round(x, 1), round(z, 1)] for x, z in pts[2::6]] + [[round(v, 1) for v in pts[-1]]]
json.dump(man, open(man_path, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(ramps), "ramps and bridges ->", count, "pieces;", len(piers), "piers;", len(man["interchanges"]), "interchanges")
for k, p in paths.items(): print(k, len(p), "nodes", [round(v) for v in pos[p[-1][0]]])
print([(j["name"], j["s"]) for j in man["interchanges"]])
