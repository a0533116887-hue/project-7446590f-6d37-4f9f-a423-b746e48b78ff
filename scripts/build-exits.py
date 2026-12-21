#!/usr/bin/env python3
"""One-off: lists the exits of a road built by build-road.py + build-ramps.py in its manifest, for signs and guidance.

An exit is a ramp that leaves a carriageway on its right-hand side and does not come back to it.
Each one is tied to the nearest named interchange and gets its destinations in Hebrew, English and Arabic.
Usage : python3 scripts/build-exits.py 4
"""
import json, math, sys

ROAD = sys.argv[1]
ON_ROAD, AWAY, PATH = 8.5, 15.0, 600.0
# Sign spellings of the places the ramps lead to (English as on Israeli road signs, Arabic transliterated).
PLACES = {
    "חיפה": ("Haifa", "حيفا"), "תל אביב": ("Tel Aviv", "تل أبيب"), "תל אביב-יפו": ("Tel Aviv-Yafo", "تل أبيب-يافا"),
    "ירושלים": ("Jerusalem", "القدس"), "אשדוד": ("Ashdod", "أسدود"), "פתח תקווה": ("Petah Tikva", "بيتح تكفا"),
    "פתח תקוה": ("Petah Tikva", "بيتح تكفا"), "בני ברק": ("Bnei Brak", "بني براك"), "גבעת שמואל": ("Giv'at Shmuel", "جفعات شموئيل"),
    "יהוד": ("Yehud", "يهود"), "קרית אונו": ("Kiryat Ono", "كريات أونو"), "קריית אונו": ("Kiryat Ono", "كريات أونو"),
    "בר אילן": ("Bar Ilan", "بار إيلان"), "אלוף שדה": ("Aluf Sade", "ألوف ساديه"), "אריאל": ("Ariel", "أريئيل"),
    "רעננה": ("Ra'anana", "رعنانا"), "חולון": ("Holon", "حولون"), "רמלה": ("Ramla", "الرملة"), "בת ים": ("Bat Yam", "بات يام"),
    "רמת אפעל": ("Ramat Ef'al", "رمات إفعال"), "שיבא": ("Sheba", "شيبا"),
    "גנות": ("Ganot", "جانوت"), "מסובים": ("Mesubim", "مسوبيم"), "גהה": ("Geha", "جيها"), "אם המושבות": ("Em HaMoshavot", "إم هموشفوت"), "מורשה": ("Morasha", "مورشا"),
}
def place(he):
    en, ar = PLACES.get(he, ("", ""))
    return {"he": he, "en": en, "ar": ar}

man_path = f"src/game/data/road-{ROAD}.json"
man = json.load(open(man_path))
chunks = [json.load(open(f"public/roads/{ROAD}/{i}.json")) for i in range(len(man["chunks"]))]
axis = []
for c in chunks:
    for p in c["pts"][(1 if axis else 0):]: axis.append(p)
cum = [0.0]
for i in range(1, len(axis)): cum.append(cum[-1] + math.dist(axis[i - 1], axis[i]))
def project(p):
    best = (1e9, 0.0, 0.0)
    for i in range(1, len(axis)):
        a, b = axis[i - 1], axis[i]; dx, dz = b[0] - a[0], b[1] - a[1]; l2 = dx * dx + dz * dz
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2))
        d = math.dist(p[:2], (a[0] + dx * t, a[1] + dz * t))
        if d < best[0]: best = (d, cum[i - 1] + t * math.sqrt(l2), math.copysign(d, (p[0] - a[0]) * -dz + (p[1] - a[1]) * dx))
    return best

# A ramp's destination tag says where it leads, whether it leaves the road or joins it.
pieces, seen = [], set()
for c in chunks:
    for r in c["ramps"]:
        r["name"] = r["name"].replace("יציאה: ", "לכיוון ")
        k = (tuple(r["pts"][0]), tuple(r["pts"][-1]))
        if r["drive"] and k not in seen: seen.add(k); pieces.append(r)
    json.dump(c, open(f"public/roads/{ROAD}/{c['id']}.json", "w"), ensure_ascii=False, separators=(",", ":"))

exits = []
for p in pieces:
    _, s0, off0 = project(p["pts"][0])
    if abs(off0) > ON_ROAD: continue
    side = 1 if off0 > 0 else -1
    path, names, cur, length, back = [q[:2] for q in p["pts"]], [p["name"]], p, 0.0, False
    while True:
        length = sum(math.dist(path[i - 1], path[i]) for i in range(1, len(path)))
        nxt = [q for q in pieces if q is not cur and q["pts"][0][:2] == cur["pts"][-1][:2]]
        if cur["caps"][1] or not nxt or length > PATH: break
        cur = max(nxt, key=lambda q: abs(project(q["pts"][-1])[2])); names.append(cur["name"]); path += [q[:2] for q in cur["pts"][1:]]
    cut, acc = [path[0]], 0.0
    for i in range(1, len(path)):
        acc += math.dist(path[i - 1], path[i])
        if acc > PATH: break
        cut.append(path[i])
    _, s1, off1 = project(cut[-1])
    if abs(off1) < AWAY or any(abs(project(q)[2]) < ON_ROAD - 1 for q in cut[8:]) or (s1 - s0) * side <= 0: continue
    mid = (s0 + s1) / 2
    ic = min(man["interchanges"], key=lambda j: abs(j["s"] - mid))
    label = next((n for n in names if n.startswith("לכיוון ")), "")
    exits.append({"s": round(s0), "dir": side, "ic": ic, "dests": [place(d) for d in label[len("לכיוון "):].split(" · ") if d][:3],
                  "path": [[round(v, 1) for v in q] for q in cut[::6]] + [[round(v, 1) for v in cut[-1]]]})

out, used = [], set()
order = sorted(man["interchanges"], key=lambda j: j["s"])
for e in sorted(exits, key=lambda e: e["s"] * e["dir"]):
    ic = e.pop("ic")
    if (ic["name"], e["dir"]) in used: continue
    used.add((ic["name"], e["dir"]))
    short = ic["name"].replace("מחלף ", "")
    en, ar = PLACES.get(short, (ic["en"], ic["ar"]))
    out.append({"no": order.index(ic) + 1, "name": ic["name"], "en": (ic["en"] or en).replace(" Interchange", ""), "ar": ic["ar"] or ar, **e})
man["exits"] = sorted(out, key=lambda e: e["s"])
json.dump(man, open(man_path, "w"), ensure_ascii=False, separators=(",", ":"))
for e in man["exits"]: print(e["no"], e["name"], e["en"], e["ar"], "s", e["s"], "dir", e["dir"], [d["he"] for d in e["dests"]], len(e["path"]), "pts")
