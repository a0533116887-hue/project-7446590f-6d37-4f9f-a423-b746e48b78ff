import { REAL_MAPS, streetRoute, type RealMapId } from "./realMap";
import { laneCentre, placeOnRoad, type RoadManifest } from "./chunks";
import road4 from "./data/road-4.json";
import road471 from "./data/road-471.json";
import road444 from "./data/road-444.json";
import road4711 from "./data/road-4711.json";

export interface RoadPoint { x: number; z: number }
export interface RouteCheckpoint extends RoadPoint { label: string }
export interface DrivingStage {
  name: string;
  description: string;
  start: RoadPoint & { heading: number };
  map?: "grid" | RealMapId;
  /** A long road streamed in chunks around the car, alone or beside the city map. */
  road?: RoadManifest;
  /** The stage is about the long road: its start options are directions and ways onto it. */
  highway?: boolean;
  checkpoints: RouteCheckpoint[];
}

export const STAGES: DrivingStage[] = [
  {
    name: "נסיעה ראשונה",
    description: "נהיגה חופשית בעיר להיכרות עם הרכב, הבלמים והרוורס.",
    start: { x: 3.2, z: 20, heading: 0 },
    checkpoints: [],
  },
  {
    name: "מסלול ברחובות העיר",
    description: "פניות, מעברי חצייה ונסיעה בנתיב הנכון לאורך מסלול מודרך.",
    start: { x: 3.2, z: 20, heading: 0 },
    checkpoints: [
      { x: 0, z: -50, label: "המשך ישר לצומת" },
      { x: -50, z: -50, label: "פנה שמאלה" },
      { x: -50, z: -150, label: "המשך צפונה" },
      { x: 50, z: -150, label: "פנה ימינה" },
      { x: 50, z: 50, label: "סיום המסלול" },
    ],
  },
  {
    name: "צמתים ורמזורים",
    description: "מסלול עם מעבר בצמתים מרומזרים ותרגול עצירה ונסיעה.",
    start: { x: 103.2, z: 120, heading: 0 },
    checkpoints: [
      { x: 100, z: 50, label: "צומת מרומזרת" },
      { x: 50, z: 50, label: "פנה שמאלה" },
      { x: 50, z: -50, label: "שני רמזורים" },
      { x: -50, z: -50, label: "פנה ימינה" },
      { x: -50, z: 100, label: "ירידה דרומה" },
      { x: 0, z: 100, label: "סיום המסלול" },
    ],
  },
];

const CITY_NAMES: Record<RealMapId, string> = { elad: "אלעד", "bnei-brak": "בני ברק" };
export const ROADS: { "4": RoadManifest; "471": RoadManifest; "444": RoadManifest; "4711": RoadManifest } = {
  "4": road4 as unknown as RoadManifest,
  "471": road471 as unknown as RoadManifest,
  "444": road444 as unknown as RoadManifest,
  "4711": road4711 as unknown as RoadManifest,
};
/** The city whose streets lead onto each streamed road, and the street its ramps begin at. */
const ROAD_CITY = { id: "bnei-brak", street: "הרב כהנמן" } as const;

/** A real-city stage driven along `street` (defaults to the city's first start street). */
export function realStage(id: RealMapId, street = REAL_MAPS[id].streets[0]!): DrivingStage {
  const route = streetRoute(REAL_MAPS[id].roads, street)!;
  return {
    name: `${CITY_NAMES[id]} — רחובות אמיתיים`,
    description: `התחלה ברחוב ${route.street}, לפי מפת OpenStreetMap של ${CITY_NAMES[id]}.`,
    map: id,
    ...(id === ROAD_CITY.id ? { road: ROADS["4"] } : {}),
    start: route.start,
    checkpoints: route.checkpoints.map((p, i, all) => ({ ...p, label: i === all.length - 1 ? "סיום המסלול" : `המשך ב${route.street}` })),
  };
}

/** Where a highway drive begins: on the road itself, or on the city street that leads to its ramps. */
export type RoadDirection = "north" | "south" | "city-north" | "city-south" | "east" | "west";
export const ROAD_STARTS: Record<string, { id: RoadDirection; label: string }[]> = {
  "4": [
    { id: "north", label: "על הכביש, צפונה" },
    { id: "south", label: "על הכביש, דרומה" },
    { id: "city-north", label: `מרחוב ${ROAD_CITY.street} – עלייה צפונה` },
    { id: "city-south", label: `מרחוב ${ROAD_CITY.street} – עלייה דרומה` },
  ],
  "471": [
    { id: "east", label: "על הכביש, מזרחה" },
    { id: "west", label: "על הכביש, מערבה" },
  ],
  "444": [
    { id: "north", label: "על הכביש, צפונה" },
    { id: "south", label: "על הכביש, דרומה" },
  ],
  "4711": [
    { id: "east", label: "מכביש 444, לאלעד" },
    { id: "west", label: "מאלעד, לכביש 444" },
  ],
};

/** A streamed road from one end to the other, or from the city street up the ramp onto it. Routes 4 and 444 run south to north, Route 471 runs west to east. */
export function highwayStage(direction: RoadDirection = "north", roadId = "4"): DrivingStage {
  const road = (ROADS as Record<string, RoadManifest>)[roadId] ?? ROADS["4"], city = roadId === "4";
  const north = direction === "north" || direction === "city-north" || direction === "east";
  const side = city ? (north ? "צפון" : "דרום") : north ? "מזרח" : "מערב";
  const base = { name: city ? `${road.name} – מחלף גבעת שמואל` : road.name, road, ...(city ? { map: ROAD_CITY.id } : {}), highway: true };
  const access = city && direction.startsWith("city") ? road.access?.[north ? "north" : "south"] : undefined;
  const first = access?.[0];
  if (!access || !first) return {
    ...base,
    description: `נסיעה ${city ? (north ? "צפונה" : "דרומה") : north ? "מזרחה" : "מערבה"} ב${road.name} לאורך ${Math.round(road.length / 1000)} ק״מ. הכביש נטען במקטעים סביב הרכב.`,
    start: placeOnRoad(road, north ? 60 : road.length - 60, laneCentre(road), north ? 1 : -1),
    checkpoints: [],
  };
  // The carriageway of the street that ends where the ramps begin.
  const far = (r: { pts: [number, number][] }) => Math.hypot(r.pts.at(-1)![0] - first[0], r.pts.at(-1)![1] - first[1]);
  const ways = REAL_MAPS[ROAD_CITY.id].roads.filter((r) => r.name === ROAD_CITY.street && r.pts.length > 1);
  const lead = streetRoute([ways.reduce((a, b) => (far(b) < far(a) ? b : a))], ROAD_CITY.street)!;
  return {
    ...base,
    name: `${road.name} – מרחוב ${ROAD_CITY.street}`,
    description: `יציאה מרחוב ${ROAD_CITY.street} בבני ברק, עלייה ברמפה והשתלבות בכביש 4 ל${side}.`,
    start: lead.start,
    checkpoints: [
      ...lead.checkpoints.map((p) => ({ ...p, label: `המשך ברחוב ${ROAD_CITY.street}` })),
      ...access.slice(1).map(([x, z], i, all) => ({ x, z, label: i === all.length - 1 ? `השתלבות ב${road.name} ${side}` : `עלייה ל${road.name} ${side}` })),
    ],
  };
}
STAGES.unshift(realStage("bnei-brak"), highwayStage(), highwayStage("east", "471"), highwayStage("north", "444"), highwayStage("east", "4711"));
STAGES.push(realStage("elad"));

export function stageAt(index: number): DrivingStage {
  return STAGES[index] ?? STAGES[0]!;
}

export function checkpointReached(car: RoadPoint, stage: DrivingStage, index: number): boolean {
  const checkpoint = stage.checkpoints[index];
  if (!checkpoint) return false;
  const dx = car.x - checkpoint.x, dz = car.z - checkpoint.z;
  return dx * dx + dz * dz <= 7 * 7;
}

export interface RewindPoint extends RoadPoint { heading: number; y?: number }

/** Picks a point about three seconds back from 10 Hz samples, or the oldest available. */
export function selectRewindPoint(points: RewindPoint[]): RewindPoint | null {
  if (points.length === 0) return null;
  return points[Math.max(0, points.length - 1 - 30)] ?? null;
}
