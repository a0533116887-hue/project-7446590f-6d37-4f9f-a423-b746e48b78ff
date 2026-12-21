import { useEffect, useRef, useState } from "react";
import { connectedPads, getWheelSettings, readWheelLive, rumble, saveWheelSettings, type WheelLive } from "./input";
import { DEFAULT_WHEEL, detectPedal, detectSteer, newlyPressed, ROTATIONS, SHIFT_GEARS, startDetect, trackDetect, type Detect, type WheelSettings } from "./wheel";

type Control = "steer" | "throttle" | "brake" | "clutch";
const CONTROL_NAMES: Record<Control, string> = { steer: "הגה", throttle: "גז", brake: "בלם", clutch: "מצמד" };
const HINTS: Record<Control, string> = {
  steer: "התחילו כשההגה ישר, סובבו ימינה עד הסוף והחזיקו שם",
  throttle: "לחצו על דוושת הגז עד הסוף והחזיקו",
  brake: "לחצו על דוושת הבלם עד הסוף והחזיקו",
  clutch: "לחצו על דוושת המצמד עד הסוף והחזיקו",
};
const WINDOW_MS = 4000;
const gearName = (g: number) => (g < 0 ? "R" : g === 0 ? "N" : String(g));
const pressedButtons = () => connectedPads().map((p) => p.buttons.map((b) => b.pressed));

interface Task { control?: Control; gear?: number; until: number; detect: Detect; before: boolean[][] }

/** Live wheel and pedal calibration: gauges, rotation range, deadzone, linearity, vibration and the H-shifter. */
export function WheelSetup({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<WheelSettings>(getWheelSettings);
  const [live, setLive] = useState<WheelLive>(readWheelLive);
  const [busy, setBusy] = useState<{ label: string; hint: string; left: number } | null>(null);
  const [note, setNote] = useState("");
  const task = useRef<Task | null>(null);

  const apply = (patch: Partial<WheelSettings>) => {
    const next = { ...getWheelSettings(), ...patch };
    saveWheelSettings(next);
    setS(next);
  };
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      const snap = readWheelLive();
      setLive(snap);
      const t = task.current;
      if (t) {
        const left = Math.max(0, t.until - now);
        setBusy((b) => (b ? { ...b, left } : b));
        if (t.gear !== undefined) {
          const hit = newlyPressed(t.before, pressedButtons());
          const pad = hit ? connectedPads()[hit.pad] : undefined;
          if (hit && pad) {
            applyRef.current({ shifter: { ...getWheelSettings().shifter, [String(t.gear)]: { padId: pad.id === snap.id ? "" : pad.id, button: hit.button } } });
            setNote(`הילוך ${gearName(t.gear)} נקלט (כפתור ${hit.button + 1}).`);
            task.current = null; setBusy(null);
          } else if (left === 0) { setNote("לא זוהה שילוב הילוך. נסו שוב."); task.current = null; setBusy(null); }
        } else if (t.control) {
          trackDetect(t.detect, snap.axes);
          if (left === 0) {
            const name = CONTROL_NAMES[t.control];
            if (t.control === "steer") {
              const found = detectSteer(t.detect);
              if (found) applyRef.current({ steer: found });
              setNote(found ? `ההגה כויל (ציר ${found.axis + 1}).` : "לא זוהתה תנועת הגה. נסו שוב.");
            } else {
              const found = detectPedal(t.detect);
              if (found) applyRef.current({ [t.control]: found });
              setNote(found ? `דוושת ה${name} כוילה (ציר ${found.axis + 1}).` : `לא זוהתה לחיצה על ה${name}. נסו שוב.`);
            }
            task.current = null; setBusy(null);
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const begin = (label: string, hint: string, extra: { control?: Control; gear?: number }) => {
    if (!live.id) { setNote("לא זוהה הגה. חברו אותו והזיזו את ההגה או לחצו על דוושה."); return; }
    setNote("");
    task.current = { ...extra, until: performance.now() + WINDOW_MS, detect: startDetect(live.axes), before: pressedButtons() };
    setBusy({ label, hint, left: WINDOW_MS });
  };

  const pedals: { id: Exclude<Control, "steer">; value: number }[] = [
    { id: "clutch", value: live.clutch }, { id: "brake", value: live.brake }, { id: "throttle", value: live.throttle },
  ];
  const box = "rounded-xl bg-muted p-4";
  const small = "rounded-lg bg-background px-3 py-1.5 text-xs font-bold shadow-sm disabled:opacity-50";

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-foreground/60 p-4 backdrop-blur-sm" dir="rtl" role="dialog" aria-label="כיול הגה ודוושות">
      <div className="max-h-[95vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-card p-6 text-card-foreground shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black">כיול הגה ודוושות</h2>
            <p className="mt-1 text-sm text-muted-foreground" data-testid="wheel-status">
              {live.id ? `מחובר: ${live.id}` : "לא זוהה הגה. חברו אותו והזיזו את ההגה או לחצו על דוושה כדי שהדפדפן יזהה."}
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">סיום</button>
        </div>

        {live.pads.length > 1 && (
          <label className="mt-3 block text-sm font-bold">
            התקן ההיגוי
            <select className="mt-1 w-full rounded-lg bg-muted px-3 py-2 text-sm font-normal" value={s.padId} onChange={(e) => apply({ padId: e.target.value })}>
              <option value="">הראשון שמחובר</option>
              {live.pads.map((p) => <option key={p.index} value={p.id}>{p.id}</option>)}
            </select>
          </label>
        )}

        {busy && (
          <div className="mt-4 rounded-xl bg-primary p-4 text-primary-foreground" role="status">
            <div className="font-black">כיול {busy.label}</div>
            <div className="text-sm">{busy.hint}</div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary-foreground/25"><div className="h-full bg-primary-foreground" style={{ width: `${(busy.left / WINDOW_MS) * 100}%` }} /></div>
          </div>
        )}
        {note && !busy && <div className="mt-4 rounded-xl bg-muted px-4 py-3 text-sm font-bold" role="status" data-testid="wheel-note">{note}</div>}

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className={box}>
            <div className="flex items-center justify-between"><h3 className="font-black">הגה</h3><button className={small} disabled={!!busy} onClick={() => begin("הגה", HINTS.steer, { control: "steer" })}>כיול הגה</button></div>
            <div className="mt-3 flex items-center gap-4">
              <svg width="120" height="120" viewBox="-60 -60 120 120" aria-hidden="true">
                <g transform={`rotate(${live.degrees})`}>
                  <circle r="50" fill="none" strokeWidth="9" className="stroke-foreground" />
                  <path d="M-46 0 H46 M0 0 V46" strokeWidth="8" className="stroke-foreground" />
                  <rect x="-4" y="-56" width="8" height="12" className="fill-primary" />
                </g>
              </svg>
              <div>
                <div className="text-3xl font-black tabular-nums" dir="ltr" data-testid="wheel-degrees">{Math.round(live.degrees)}°</div>
                <div className="text-xs text-muted-foreground">זווית ההגה</div>
                <div className="mt-2 text-sm">היגוי ברכב: <b dir="ltr" data-testid="wheel-steer">{Math.round(live.steer * 100)}%</b></div>
              </div>
            </div>
            <label className="mt-3 block text-sm font-bold">
              טווח סיבוב
              <select aria-label="טווח סיבוב" className="mt-1 w-full rounded-lg bg-background px-3 py-2 text-sm font-normal" value={s.rotation} onChange={(e) => apply({ rotation: Number(e.target.value) })}>
                {ROTATIONS.map((r) => <option key={r} value={r}>{r}°{r >= 900 ? " — כמו ברכב אמיתי" : ""}</option>)}
              </select>
              <span className="mt-1 block text-xs font-normal text-muted-foreground">בחרו את הטווח שמוגדר בתוכנת ההגה (G HUB / Thrustmaster).</span>
            </label>
            <label className="mt-3 block text-sm font-bold">
              אזור מת במרכז: {Math.round(s.deadzone * 100)}%
              <input type="range" aria-label="אזור מת" min={0} max={0.2} step={0.01} value={s.deadzone} onChange={(e) => apply({ deadzone: Number(e.target.value) })} className="mt-1 block w-full accent-primary" />
            </label>
            <label className="mt-3 block text-sm font-bold">
              לינאריות היגוי: {s.linearity.toFixed(1)}
              <input type="range" aria-label="לינאריות היגוי" min={0.5} max={2} step={0.1} value={s.linearity} onChange={(e) => apply({ linearity: Number(e.target.value) })} className="mt-1 block w-full accent-primary" />
              <span className="block text-xs font-normal text-muted-foreground">1.0 = לינארי. מעל 1 עדין יותר סביב המרכז, מתחת ל-1 חד יותר.</span>
            </label>
          </div>

          <div className={box}>
            <h3 className="font-black">דוושות</h3>
            <div className="mt-3 grid grid-cols-3 gap-3" dir="ltr">
              {pedals.map((p) => (
                <div key={p.id} className="flex flex-col items-center gap-2">
                  <div className="relative h-32 w-10 overflow-hidden rounded-lg bg-background">
                    <div className="absolute inset-x-0 bottom-0 bg-primary" style={{ height: `${p.value * 100}%` }} />
                  </div>
                  <div className="text-sm font-black tabular-nums" data-testid={`pedal-${p.id}`}>{Math.round(p.value * 100)}%</div>
                  <div className="text-sm font-bold">{CONTROL_NAMES[p.id]}</div>
                  <button className={small} disabled={!!busy} onClick={() => begin(CONTROL_NAMES[p.id], HINTS[p.id], { control: p.id })}>כיול {CONTROL_NAMES[p.id]}</button>
                  <div className="text-xs text-muted-foreground" dir="rtl">{s[p.id] ? `ציר ${s[p.id]!.axis + 1}` : p.id === "clutch" ? "לא מוגדר" : "זיהוי אוטומטי"}</div>
                </div>
              ))}
            </div>
          </div>

          <div className={box}>
            <h3 className="font-black">רטט</h3>
            <label className="mt-2 block text-sm font-bold">
              עוצמה: {Math.round(s.vibration * 100)}%
              <input type="range" aria-label="עוצמת רטט" min={0} max={1} step={0.05} value={s.vibration} onChange={(e) => apply({ vibration: Number(e.target.value) })} className="mt-1 block w-full accent-primary" />
            </label>
            <button className={`${small} mt-2`} onClick={() => rumble(s.vibration, s.vibration, true)}>בדיקת רטט</button>
            <p className="mt-2 text-xs text-muted-foreground">
              רטט מופעל על מהמורות, פסי האטה, פגיעה בשפת המדרכה והחלקת גלגלים.{" "}
              {live.id ? (live.canRumble ? "ההתקן המחובר תומך ברטט." : "ההתקן המחובר לא מדווח לדפדפן על תמיכה ברטט, ולכן ייתכן שלא תרגישו אותו.") : ""}
            </p>
          </div>

          <div className={box}>
            <h3 className="font-black">הילוכים ידניים (ידית H)</h3>
            <label className="mt-2 flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={s.manual} onChange={(e) => apply({ manual: e.target.checked })} className="h-4 w-4 accent-primary" />נהיגה עם ידית הילוכים</label>
            <label className="mt-2 flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={s.clutchRequired} onChange={(e) => apply({ clutchRequired: e.target.checked })} className="h-4 w-4 accent-primary" />חובה ללחוץ על המצמד בהחלפה</label>
            <div className="mt-3 grid grid-cols-4 gap-1.5" dir="ltr">
              {SHIFT_GEARS.map((g) => (
                <button key={g} disabled={!!busy} onClick={() => begin(`הילוך ${gearName(g)}`, "שלבו עכשיו את ההילוך הזה בידית", { gear: g })}
                  className={`rounded-lg px-2 py-2 text-center shadow-sm disabled:opacity-60 ${live.gear === g ? "bg-primary text-primary-foreground" : "bg-background"}`}>
                  <div className="text-lg font-black">{gearName(g)}</div>
                  <div className="text-[10px]">כפתור {(s.shifter[String(g)]?.button ?? 0) + 1}</div>
                </button>
              ))}
              <div className={`rounded-lg px-2 py-2 text-center ${live.id && live.gear === 0 ? "bg-primary text-primary-foreground" : "bg-background"}`}><div className="text-lg font-black">N</div><div className="text-[10px]">ניוטרל</div></div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">ברירת המחדל מתאימה לידית של Logitech. לידית אחרת: לחצו על הילוך כאן ואז שלבו אותו בידית. ברכב חשמלי אין הילוכים ידניים.</p>
          </div>
        </div>

        <button className={`${small} mt-4`} onClick={() => { apply(DEFAULT_WHEEL); setNote("ההגדרות אופסו."); }}>איפוס לברירת מחדל</button>
      </div>
    </div>
  );
}
