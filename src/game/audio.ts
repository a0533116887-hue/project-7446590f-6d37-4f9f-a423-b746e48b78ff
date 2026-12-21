import type { EngineKind } from "./vehicles";

// Synthesised engine: two oscillators through a low-pass filter, voiced per engine type.
export class EngineSound {
  ctx: AudioContext | null = null;
  o1?: OscillatorNode; o2?: OscillatorNode; gain?: GainNode; filter?: BiquadFilterNode;
  on = true;
  kind: EngineKind = "petrol";
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.filter = ctx.createBiquadFilter(); this.filter.type = "lowpass"; this.filter.frequency.value = 600;
    this.gain = ctx.createGain(); this.gain.gain.value = 0.05;
    this.o1 = ctx.createOscillator();
    this.o2 = ctx.createOscillator();
    this.o1.connect(this.filter); this.o2.connect(this.filter);
    this.filter.connect(this.gain).connect(ctx.destination);
    this.setEngine(this.kind);
    this.o1.start(); this.o2.start();
  }
  toggle() { this.on = !this.on; }
  /** Petrol: quiet hum. Turbo: deep, loud exhaust. Electric: a soft whine that rises with speed. */
  setEngine(kind: EngineKind) {
    this.kind = kind;
    if (!this.o1 || !this.o2) return;
    this.o1.type = kind === "electric" ? "sine" : "sawtooth";
    this.o2.type = kind === "electric" ? "sine" : kind === "turbo" ? "sawtooth" : "square";
  }
  update(rpm: number, throttle: number) {
    if (!this.ctx || !this.o1 || !this.o2 || !this.gain || !this.filter) return;
    const t = this.ctx.currentTime;
    const f = rpm / 60 * 2; // 4-cyl firing frequency
    let f1 = f, f2 = f * 0.5 + 1.5, cutoff = 350 + throttle * 700 + rpm * 0.08, level = 0.03 + throttle * 0.04;
    if (this.kind === "turbo") { f1 = f * 0.5; f2 = f * 0.25 + 1; cutoff = 350 + throttle * 1500 + rpm * 0.12; level = 0.07 + throttle * 0.09; }
    if (this.kind === "electric") {
      const frac = Math.max(0, (rpm - 800) / 6000);
      f1 = 220 + frac * 2600; f2 = f1 * 1.5; cutoff = 6000;
      level = frac < 0.004 ? 0 : 0.004 + frac * 0.02 + throttle * 0.02;
    }
    this.o1.frequency.setTargetAtTime(f1, t, 0.05);
    this.o2.frequency.setTargetAtTime(f2, t, 0.05);
    this.filter.frequency.setTargetAtTime(cutoff, t, 0.05);
    this.gain.gain.setTargetAtTime(this.on ? level : 0, t, 0.08);
  }
}
