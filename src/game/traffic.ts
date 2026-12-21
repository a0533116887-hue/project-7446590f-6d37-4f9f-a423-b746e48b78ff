// Pure traffic-signal rules: NS and EW never receive green together.
export type TrafficAxis = "NS" | "EW";
export type TrafficPhase = "red" | "red-amber" | "green" | "amber";

export const TRAFFIC_CYCLE_SECONDS = 24;

export function trafficPhase(time: number, axis: TrafficAxis, offset = 0): TrafficPhase {
  const axisOffset = axis === "EW" ? TRAFFIC_CYCLE_SECONDS / 2 : 0;
  const local = ((time + axisOffset + offset) % TRAFFIC_CYCLE_SECONDS + TRAFFIC_CYCLE_SECONDS) % TRAFFIC_CYCLE_SECONDS;
  if (local < 7) return "green";
  if (local < 9) return "amber";
  if (local < 23) return "red";
  return "red-amber";
}
