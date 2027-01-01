#!/usr/bin/env python3
"""Build ODbL corridor geometry from an Overpass out-geom extract; never invent connectors.
Usage: python3 scripts/build-corridor.py /tmp/corridor-data/osm.json
Origin matches the existing Bnei Brak/highway projection. Widths/heights are simulation
cross-sections, not surveyed dimensions. Raw way IDs are retained for auditing.
"""
import json, math, sys
from pathlib import Path
LAT0, LON0, R = 32.0835, 34.8385, 111320
D = json.load(open(sys.argv[1]))['elements']
def xz(p): return [round((p['lon']-LON0)*R*math.cos(math.radians(LAT0)),1),round(-(p['lat']-LAT0)*R,1)]
def number(v, default):
 try: return float(v)
 except (ValueError, TypeError): return default
# Only the mapped links actually needed between 4 and 471, in both travel directions.
WEST = {1152862496,43554902,67977753,1232282701,225132687,274048813,
        25181256,274055263,33519213,274055264,280308149,868556739}
connections=[]; cityroads=[]; buildings=[]
for w in D:
 t=w.get('tags',{});g=w.get('geometry',[])
 if len(g)<2: continue
 pts=[xz(p) for p in g];h=t.get('highway','');ref=t.get('ref','')
 # Preserve the real junction's branches, shared nodes and circular ways at 471/444.
 east = h and all(9800<p[0]<10200 and 1500<p[1]<2150 for p in pts) and h not in ['construction','footway','path','cycleway','steps','busway']
 rounds4711 = ref=='4711' and t.get('junction')=='roundabout'
 if w['id'] in WEST or east or rounds4711:
  connections.append({'name':t.get('name') or ('מחלף בר־אילן' if w['id'] in WEST else 'צומת נחשונים' if east else 'כיכר בדרך מרן'),
   'w':max(7,number(t.get('lanes'),1)*3.6+2), 'drive':True,'pts':pts,'free':[0]*len(pts),'span':[0]*len(pts),'caps':[0,0], 'osmId':w['id']})
 # Elad once, including all its streets and roundabouts; omit the streamed access road.
 in_city = any(10000<p[0]<12900 and 2400<p[1]<5500 for p in pts)
 if in_city and h in ['primary','secondary','tertiary','residential','unclassified','living_street','service'] and ref not in ['444','4711'] and t.get('access') not in ['private','no']:
  cityroads.append({'name':t.get('name') or ('כיכר' if t.get('junction')=='roundabout' else ''),
    'w':number(t.get('width'), max(7.5,number(t.get('lanes'), 2 if h in ['tertiary','secondary'] else 1)*3.3+2)), 'pts':pts, 'osmId':w['id']})
 if in_city and t.get('building'):
  buildings.append({'h':min(60,number(t.get('height'),number(t.get('building:levels'),4)*3)), 'pts':pts})
# Complete the real end of 4711 through its mapped roundabout, not a straight shortcut.
# All roundabout nodes lie on their OSM geometry; no fabricated joins.
Path('public/roads/connections').mkdir(parents=True,exist_ok=True)
json.dump({'id':0,'pts':[], 'ramps':connections},open('public/roads/connections/0.json','w'),ensure_ascii=False,separators=(',',':'))
json.dump({'roads':cityroads,'buildings':buildings,'signals':[]},open('src/game/data/elad.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(connections),'mapped connections;',len(cityroads),'Elad streets;',len(buildings),'buildings')
