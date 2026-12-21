import { useEffect, useRef, useState } from "react";
import { formatDistance, type Maneuver, type NavInfo } from "./navigation";
import type { RoadPoint } from "./routes";
import { CELL, GRID } from "./world";
import { REAL_MAPS, type RealMapId } from "./realMap";

export interface NavSnapshot {
  nav: NavInfo | null;
  car: RoadPoint & { heading: number };
  route: RoadPoint[]; // remaining checkpoints
  speed: number;
  limit: number;
  street?: string;
  realMap?: RealMapId | undefined;
  /** Loaded stretches of a streamed road and its ramps, drawn with the city map when there is one. */
  roadLines?: { pts: [number, number][]; w: number }[];
}

const ARROWS: Record<Maneuver, string> = {
  left: "M30 44V22H16l-6 0M16 12L6 22l10 10",
  right: "M14 44V22h14l6 0M28 12l10 10-10 10",
  straight: "M22 44V8M12 18L22 8l10 10",
  arrive: "M22 6a10 10 0 0 1 10 10c0 8-10 20-10 20S12 24 12 16A10 10 0 0 1 22 6z",
};

const SCALE = 0.55; // px per metre
const VIEW = 110;

function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "he-IL";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

export function WazeNav({ s }: { s: NavSnapshot }) {
  const [voice, setVoice] = useState(true);
  const spoken = useRef("");
  const { nav, car } = s;

  useEffect(() => {
    if (!nav || !voice) return;
    const bucket = nav.distance < 45 ? "near" : nav.distance < 160 ? "far" : "";
    const key = `${s.route.length}-${nav.maneuver}-${bucket}`;
    if (bucket && key !== spoken.current) { spoken.current = key; speak(nav.instruction); }
  }, [nav, voice, s.route.length]);

  const roads: React.ReactNode[] = [];
  const lim = GRID * CELL;
  if (s.roadLines) s.roadLines.forEach((r, k) => roads.push(<polyline key={`h${k}`} points={r.pts.map((p) => p.join(",")).join(" ")} fill="none" strokeWidth={r.w} />));
  if (s.realMap) REAL_MAPS[s.realMap].roads.forEach((r, k) => roads.push(<polyline key={`r${k}`} points={r.pts.map((p) => p.join(",")).join(" ")} fill="none" strokeWidth={r.w + 4} />));
  else if (!s.roadLines) for (let i = -GRID; i <= GRID; i++) {
    const p = i * CELL;
    roads.push(<line key={`x${i}`} x1={p} y1={-lim} x2={p} y2={lim} />, <line key={`z${i}`} x1={-lim} y1={p} x2={lim} y2={p} />);
  }
  const path = [car, ...s.route].map((p) => `${p.x},${p.z}`).join(" ");
  const deg = (car.heading * 180) / Math.PI;
  const over = s.speed > s.limit + 2;
  const eta = nav ? Math.max(1, Math.round(nav.etaSeconds / 60)) : 0;

  return (
    <div className="pointer-events-auto absolute bottom-5 right-4 w-64 overflow-hidden rounded-2xl bg-[#1b2733] text-white shadow-2xl ring-1 ring-white/10" dir="rtl" data-testid="waze-nav">
      {nav ? (
        <div className="flex items-center gap-3 bg-[#33ccff] px-3 py-2 text-[#0b1b26]">
          <svg width="44" height="44" viewBox="0 0 44 50" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
            <path d={ARROWS[nav.maneuver]} />
          </svg>
          <div className="min-w-0">
            <div className="text-2xl font-black leading-none">{formatDistance(nav.distance)}</div>
            <div className="truncate text-sm font-bold" data-testid="nav-instruction">{nav.instruction}</div>
          </div>
        </div>
      ) : (
        <div className="bg-[#33ccff] px-3 py-3 text-sm font-bold text-[#0b1b26]">נהיגה חופשית — אין מסלול</div>
      )}
      <div className="relative">
        <svg width="256" height="180" viewBox={`${-VIEW} ${-VIEW * 0.85} ${VIEW * 2} ${VIEW * 1.6}`} className="block bg-[#e8eef2]">
          <g transform={`scale(${SCALE * 2.2}) rotate(${deg}) translate(${-car.x} ${-car.z})`}>
            <rect x={-lim} y={-lim} width={lim * 2} height={lim * 2} fill="#dfe6ea" />
            <g stroke="#ffffff" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">{roads}</g>
            {s.route.length > 0 && <polyline points={path} fill="none" stroke="#3d7bff" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />}
            {s.route.length > 0 && <circle cx={s.route[s.route.length - 1]!.x} cy={s.route[s.route.length - 1]!.z} r="6" fill="#ff4d6d" stroke="#fff" strokeWidth="2" />}
          </g>
          <path d="M0 -9 L7 8 L0 4 L-7 8 Z" fill="#33ccff" stroke="#0b1b26" strokeWidth="1.5" />
        </svg>
        <div className={`absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-full border-4 bg-white text-base font-black text-black ${over ? "border-[#ff3b30] animate-pulse" : "border-[#d0021b]"}`}>{s.limit}</div>
        <div className={`absolute bottom-2 left-2 rounded-lg px-2 py-1 text-sm font-black ${over ? "bg-[#ff3b30] text-white" : "bg-white text-black"}`}>{s.speed} קמ״ש</div>
        {s.street && <div className="absolute right-2 top-2 rounded-md bg-[#1b2733]/85 px-2 py-0.5 text-xs font-bold text-white" data-testid="street-name">{s.street}</div>}
        {nav?.signalAhead && <div className="absolute left-1/2 top-2 -translate-x-1/2 rounded-full bg-[#ffcc00] px-3 py-1 text-xs font-black text-black shadow">🚦 רמזור לפניך</div>}
      </div>
      <div className="flex items-center justify-between px-3 py-2 text-xs">
        {nav ? <span><b className="text-base">{eta}</b> דק׳ · {formatDistance(nav.remaining)}</span> : <span>—</span>}
        <button onClick={() => { setVoice((v) => !v); window.speechSynthesis?.cancel(); }} className="rounded-md bg-white/10 px-2 py-1 font-bold hover:bg-white/20">
          {voice ? "🔊 קול" : "🔇 מושתק"}
        </button>
      </div>
    </div>
  );
}
