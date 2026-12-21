import { describe, expect, it } from "vitest";
import { bumpPulse, DEFAULT_WHEEL, detectPedal, detectSteer, newlyPressed, pedalValue, requestedGear, rumbleLevel, sanitizeSettings, startDetect, steerValue, trackDetect, wheelDegrees, type WheelSettings } from "@/game/wheel";

const base: WheelSettings = { ...DEFAULT_WHEEL, deadzone: 0, linearity: 1 };

describe("steering range", () => {
  it("shows the real wheel angle for a 900° wheel", () => {
    expect(wheelDegrees(1, base)).toBe(450);
    expect(wheelDegrees(-0.5, base)).toBe(-225);
  });

  it("reaches full lock at 450° on both 900° and 1080° wheels", () => {
    expect(steerValue(1, base)).toBe(1);
    expect(steerValue(0.5, base)).toBeCloseTo(0.5);
    const wide = { ...base, rotation: 1080 };
    expect(wheelDegrees(1, wide)).toBe(540);
    expect(steerValue(450 / 540, wide)).toBeCloseTo(1);
    expect(steerValue(225 / 540, wide)).toBeCloseTo(0.5);
  });

  it("ignores movement inside the deadzone and stays continuous outside it", () => {
    const s = { ...base, deadzone: 0.1 };
    expect(steerValue(0.05, s)).toBe(0);
    expect(steerValue(-0.1, s)).toBe(0);
    expect(steerValue(0.55, s)).toBeCloseTo(0.5);
    expect(steerValue(1, s)).toBe(1);
  });

  it("makes steering gentler around the centre when linearity is above 1", () => {
    expect(steerValue(0.5, { ...base, linearity: 2 })).toBeCloseTo(0.25);
    expect(steerValue(-0.5, { ...base, linearity: 2 })).toBeCloseTo(-0.25);
  });
});

describe("pedals and calibration", () => {
  it("maps a calibrated pedal from released to pressed", () => {
    const cal = { axis: 2, released: 1, pressed: -1 };
    expect(pedalValue(1, cal)).toBe(0);
    expect(pedalValue(0, cal)).toBeCloseTo(0.5);
    expect(pedalValue(-1, cal)).toBe(1);
  });

  it("finds the pressed pedal even when the browser reports 0 until it first moves", () => {
    const d = startDetect([0, 0, 0, 0]);
    for (const axes of [[0, 0, 1, 0], [0, 0, 0.2, 0], [0.02, 0, -1, 0], [0.02, 0, -1, 0]]) trackDetect(d, axes);
    expect(detectPedal(d)).toEqual({ axis: 2, released: 1, pressed: -1 });
  });

  it("reports nothing when no pedal moved", () => {
    const d = startDetect([0, 1, 1]);
    trackDetect(d, [0.05, 1, 1]);
    expect(detectPedal(d)).toBeNull();
    expect(detectSteer(d)).toBeNull();
  });

  it("calibrates the wheel from centre to full right", () => {
    const d = startDetect([0.02, 1]);
    trackDetect(d, [0.6, 1]);
    trackDetect(d, [0.98, 1]);
    expect(detectSteer(d)).toEqual({ axis: 0, center: 0.02, right: 0.98 });
  });

  it("clamps stored settings to their allowed ranges", () => {
    const s = sanitizeSettings({ rotation: 99999, deadzone: 5, linearity: -1, vibration: 2 });
    expect([s.rotation, s.deadzone, s.linearity, s.vibration]).toEqual([1440, 0.2, 0.5, 1]);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_WHEEL);
  });
});

describe("H-shifter", () => {
  const buttons = (on: number[]) => Array.from({ length: 20 }, (_, i) => on.includes(i));

  it("reads the gear from the held button and neutral when none is held", () => {
    expect(requestedGear(base, "wheel", [{ id: "wheel", buttons: buttons([14]) }])).toBe(3);
    expect(requestedGear(base, "wheel", [{ id: "wheel", buttons: buttons([18]) }])).toBe(-1);
    expect(requestedGear(base, "wheel", [{ id: "wheel", buttons: buttons([]) }])).toBe(0);
  });

  it("supports a shifter that is a separate device", () => {
    const s = { ...base, shifter: { ...base.shifter, "2": { padId: "TH8A", button: 1 } } };
    const pads = [{ id: "wheel", buttons: buttons([]) }, { id: "TH8A", buttons: buttons([1]) }];
    expect(requestedGear(s, "wheel", pads)).toBe(2);
  });

  it("learns a binding from the first newly pressed button", () => {
    expect(newlyPressed([[true, false], [false]], [[true, false], [true]])).toEqual({ pad: 1, button: 0 });
    expect(newlyPressed([[true]], [[true]])).toBeNull();
  });
});

describe("vibration", () => {
  const calm = { pulse: 0, curb: false, slip: 0, grind: false, speed: 10 };

  it("is silent on a smooth road and when turned off", () => {
    expect(rumbleLevel(calm, 1)).toEqual({ strong: 0, weak: 0 });
    expect(rumbleLevel({ ...calm, pulse: 1, slip: 1, curb: true }, 0)).toEqual({ strong: 0, weak: 0 });
  });

  it("shakes on bumps, the curb, tyre slip and gear grinding", () => {
    expect(rumbleLevel({ ...calm, pulse: bumpPulse("hump", 10) }, 1).strong).toBeGreaterThan(0.5);
    expect(rumbleLevel({ ...calm, curb: true }, 1).strong).toBeGreaterThan(0.2);
    expect(rumbleLevel({ ...calm, curb: true, speed: 0 }, 1).strong).toBe(0);
    expect(rumbleLevel({ ...calm, slip: 1 }, 1).weak).toBeGreaterThan(0.5);
    expect(rumbleLevel({ ...calm, grind: true }, 1).weak).toBeGreaterThan(0.5);
  });

  it("hits harder at higher speed", () => {
    expect(bumpPulse("hump", 12)).toBeGreaterThan(bumpPulse("hump", 3));
    expect(bumpPulse("pothole", 12)).toBeGreaterThan(bumpPulse("pothole", 3));
  });
});
