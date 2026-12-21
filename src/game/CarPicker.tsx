import { useState } from "react";
import { carStats, COLORS, HP_MAX, HP_MIN, MODEL_IDS, MODELS, presetSpec, type CarSpec, type Drive, type Feel } from "./vehicles";

const DRIVES: { id: Drive; name: string }[] = [{ id: "FWD", name: "קדמית" }, { id: "RWD", name: "אחורית" }, { id: "AWD", name: "כפולה" }];
const FEELS: { id: Feel; name: string }[] = [{ id: "comfort", name: "נוחות" }, { id: "sport", name: "ספורט" }];
const pill = (on: boolean) => `flex-1 rounded-lg px-2 py-1.5 text-sm font-bold transition ${on ? "bg-primary text-primary-foreground" : "bg-background shadow-sm"}`;

/** Car cards with their figures, plus manual tuning for those who want it. */
export function CarPicker({ spec, onChange }: { spec: CarSpec; onChange: (next: CarSpec) => void }) {
  const [advanced, setAdvanced] = useState(false);
  const current = carStats(spec);
  return (
    <div className="mt-3">
      <div className="text-sm font-bold">בחירת רכב</div>
      <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {MODEL_IDS.map((id) => {
          const on = spec.model === id;
          const stats = carStats(on ? spec : presetSpec(id));
          return (
            <button key={id} onClick={() => onChange(presetSpec(id))} aria-pressed={on} data-testid={`car-${id}`}
              className={`rounded-xl p-3 text-right transition ${on ? "bg-primary text-primary-foreground shadow-md" : "bg-background shadow-sm hover:shadow-md"}`}>
              <div className="font-black">{MODELS[id].name}</div>
              <div className={`mt-0.5 text-xs ${on ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{MODELS[id].tagline}</div>
              <dl className="mt-2 grid grid-cols-3 gap-1 text-center text-xs">
                <div><dd className="text-base font-black">{stats.hp}</dd><dt>כ״ס</dt></div>
                <div><dd className="text-base font-black">{stats.zeroTo100.toFixed(1)}</dd><dt>0-100 שנ׳</dt></div>
                <div><dd className="text-base font-black">{stats.topKmh}</dd><dt>קמ״ש</dt></div>
              </dl>
            </button>
          );
        })}
      </div>
      <button onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced} className="mt-2 w-full rounded-lg bg-background px-3 py-2 text-sm font-bold shadow-sm">
        התאמה מתקדמת {advanced ? "▲" : "▼"}
      </button>
      {advanced && (
        <div className="mt-2 space-y-3 rounded-xl bg-background p-3 text-sm shadow-sm">
          <label className="block font-bold">
            הספק מנוע: <span data-testid="hp-value">{spec.hp}</span> כ״ס
            <input type="range" min={HP_MIN} max={HP_MAX} step={10} value={spec.hp} aria-label="הספק מנוע"
              onChange={(e) => onChange({ ...spec, hp: Number(e.target.value) })} className="mt-1 block w-full accent-primary" />
            <span className="flex justify-between text-xs font-normal text-muted-foreground"><span>100 · עירוני חסכוני</span><span>650 · מכונית-על</span></span>
          </label>
          <div>
            <div className="font-bold">סוג הנעה</div>
            <div className="mt-1 flex gap-1.5">
              {DRIVES.map((d) => <button key={d.id} onClick={() => onChange({ ...spec, drive: d.id })} aria-pressed={spec.drive === d.id} className={pill(spec.drive === d.id)}>{d.name} <span dir="ltr">({d.id})</span></button>)}
            </div>
          </div>
          <div>
            <div className="font-bold">היגוי ומתלים</div>
            <div className="mt-1 flex gap-1.5">
              {FEELS.map((f) => <button key={f.id} onClick={() => onChange({ ...spec, feel: f.id })} aria-pressed={spec.feel === f.id} className={pill(spec.feel === f.id)}>{f.name}</button>)}
            </div>
          </div>
          <div>
            <div className="font-bold">צבע הרכב</div>
            <div className="mt-1 flex gap-2">
              {COLORS.map((c) => (
                <button key={c.hex} onClick={() => onChange({ ...spec, color: c.hex })} aria-label={c.name} aria-pressed={spec.color === c.hex} title={c.name}
                  className={`h-9 w-9 rounded-full border-2 transition ${spec.color === c.hex ? "scale-110 border-primary ring-3 ring-ring" : "border-border"}`} style={{ backgroundColor: c.hex }} />
              ))}
            </div>
          </div>
          <div className="text-xs text-muted-foreground" data-testid="tuned-stats">
            עם ההגדרות האלה: 0-100 ב-{current.zeroTo100.toFixed(1)} שניות, מהירות מרבית {current.topKmh} קמ״ש.
          </div>
        </div>
      )}
    </div>
  );
}
