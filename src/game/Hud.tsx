import type { Gear } from "./physics";
import { MAX_RPM, REVERSE_HOLD_SECONDS } from "./physics";
import { WazeNav, type NavSnapshot } from "./WazeNav";

export interface HudState {
  speed: number; rpm: number; gear: Gear; autoGear: number; cam: string; device: string; km: number; limit: number; steer: number;
  brakeHold: number; reverseAssist: boolean; manual: boolean; grind: boolean; stageName: string; checkpoint: number; checkpointTotal: number; checkpointLabel: string;
  nav: NavSnapshot;
}

const CAM_NAMES: Record<string, string> = { chase: "מצלמה מאחור", cockpit: "מושב הנהג", hood: "מכסה המנוע" };
const DEV_NAMES: Record<string, string> = { keyboard: "מקלדת", gamepad: "שלט", wheel: "הגה ודוושות" };

interface HudProps {
  h: HudState;
  onRewind: () => void;
  onMenu: () => void;
  onPrevious: () => void;
  onNext: () => void;
}

export function Hud({ h, onRewind, onMenu, onPrevious, onNext }: HudProps) {
  const over = h.speed > h.limit + 2;
  const rpmPct = h.rpm / MAX_RPM;
  const arc = 2 * Math.PI * 70 * 0.75;
  const reverseProgress = Math.min(1, h.brakeHold / REVERSE_HOLD_SECONDS);
  return (
    <>
      <div className="absolute left-1/2 top-4 flex -translate-x-1/2 flex-wrap justify-center gap-2" dir="rtl">
        <button onClick={onRewind} className="rounded-lg bg-card/90 px-3 py-2 text-xs font-bold text-card-foreground shadow-lg transition hover:bg-card">↶ החזר רכב</button>
        <button onClick={onMenu} className="rounded-lg bg-card/90 px-3 py-2 text-xs font-bold text-card-foreground shadow-lg transition hover:bg-card">מסך פתיחה</button>
        <button onClick={onPrevious} className="rounded-lg bg-card/90 px-3 py-2 text-xs font-bold text-card-foreground shadow-lg transition hover:bg-card">שלב קודם</button>
        <button onClick={onNext} className="rounded-lg bg-card/90 px-3 py-2 text-xs font-bold text-card-foreground shadow-lg transition hover:bg-card">השלב הבא</button>
      </div>
      <div className="pointer-events-none absolute right-4 top-20 flex items-center gap-3">
        {over && <div className="rounded-lg bg-destructive px-3 py-2 text-sm font-bold text-destructive-foreground shadow-lg">חריגה ממהירות מותרת!</div>}
      </div>
      <div className="pointer-events-none absolute left-4 top-20 rounded-lg bg-card/85 px-3 py-2 text-xs text-card-foreground shadow-sm">
        <div>{CAM_NAMES[h.cam]} · C</div>
        <div>שליטה: {DEV_NAMES[h.device]}</div>
        <div>מרחק: {h.km.toFixed(2)} ק״מ</div>
      </div>
      <div className="pointer-events-none absolute bottom-48 left-1/2 w-72 -translate-x-1/2 rounded-xl bg-foreground/80 px-4 py-3 text-center text-background shadow-lg">
        <div className="text-sm font-bold">{h.stageName}</div>
        <div className="mt-1 text-xs text-background/80">
          {h.checkpointTotal === 0 ? "נהיגה חופשית" : h.checkpoint >= h.checkpointTotal ? "השלב הושלם — אפשר לעבור לשלב הבא" : `יעד ${h.checkpoint + 1}/${h.checkpointTotal}: ${h.checkpointLabel}`}
        </div>
        {h.grind && <div className="mt-1 text-xs font-bold">לחצו על המצמד כדי לשלב הילוך</div>}
        {h.reverseAssist && <div className="mt-1 text-xs font-bold">רוורס פעיל — שחררו ואז לחצו בלם לעצירה</div>}
        {!h.reverseAssist && reverseProgress > 0.08 && (
          <div className="mt-2">
            <div className="text-xs">מעבר לרוורס…</div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-background/20"><div className="h-full bg-background" style={{ width: `${reverseProgress * 100}%` }} /></div>
          </div>
        )}
      </div>
      <div className="pointer-events-none absolute bottom-5 left-1/2 flex -translate-x-1/2 items-end gap-5" dir="ltr">
        <svg width="180" height="160" viewBox="0 0 180 160" className="drop-shadow-xl" aria-label="מד מהירות וסל״ד">
          <circle cx="90" cy="90" r="80" className="fill-foreground/80" />
          <circle cx="90" cy="90" r="70" fill="none" strokeWidth="10" className="stroke-muted-foreground/40" strokeDasharray={`${arc} 999`} transform="rotate(135 90 90)" />
          <circle cx="90" cy="90" r="70" fill="none" strokeWidth="10" className={rpmPct > 0.85 ? "stroke-destructive" : "stroke-primary-foreground"} strokeDasharray={`${arc * rpmPct} 999`} transform="rotate(135 90 90)" />
          <text x="90" y="92" textAnchor="middle" data-testid="speed" className="fill-background text-[44px] font-black">{h.speed}</text>
          <text x="90" y="114" textAnchor="middle" className="fill-background/70 text-[12px]">קמ״ש</text>
          <text x="90" y="145" textAnchor="middle" className="fill-background/70 text-[11px]">x1000 RPM {(h.rpm / 1000).toFixed(1)}</text>
        </svg>
        <div className="mb-4 flex gap-1 rounded-xl bg-foreground/80 p-2">
          {h.manual && ["R", "N", "1", "2", "3", "4", "5", "6"].map((g) => {
            const on = h.gear === "D" ? g === String(h.autoGear) : h.gear === "R" ? g === "R" : g === "N";
            return <div key={g} className={`flex h-10 w-8 items-center justify-center rounded-lg text-lg font-black ${on ? "bg-primary-foreground text-foreground" : "text-background/50"}`}>{g}</div>;
          })}
          {!h.manual && (["P", "R", "N", "D"] as Gear[]).map((g) => (
            <div key={g} className={`flex h-10 w-10 items-center justify-center rounded-lg text-lg font-black ${h.gear === g ? "bg-primary-foreground text-foreground" : "text-background/50"}`}>
              {g}{g === "D" && h.gear === "D" ? <sub className="text-xs">{h.autoGear}</sub> : null}
            </div>
          ))}
        </div>
      </div>
      <WazeNav s={h.nav} />
    </>
  );
}
