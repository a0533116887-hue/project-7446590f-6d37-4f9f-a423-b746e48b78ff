import { describe, expect, it } from "vitest";
import { createCar, shiftManual, stepCar, type CarState, type Input } from "@/game/physics";
import { carStats, presetSpec, sanitizeSpec, tuneOf, type CarSpec } from "@/game/vehicles";

const idle: Input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const gas: Input = { ...idle, throttle: 1 };

function carWith(spec: CarSpec): CarState {
  const car = createCar();
  car.tune = tuneOf(spec);
  car.gear = "D";
  return car;
}
function run(car: CarState, input: Input, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 60); i++) stepCar(car, input, 1 / 60);
  return car;
}
/** Seconds to reach 100 km/h in the real simulation. */
function sprint(spec: CarSpec) {
  const car = carWith(spec);
  let t = 0;
  while (car.speed < 100 / 3.6 && t < 60) { stepCar(car, gas, 1 / 60); t += 1 / 60; }
  return t;
}

describe("car presets", () => {
  it("match the requested power figures", () => {
    expect(presetSpec("toyota").hp).toBe(140);
    expect(presetSpec("tesla").hp).toBe(450);
    expect(presetSpec("mercedes").hp).toBe(300);
  });

  it("rank Tesla fastest, then Mercedes, then Toyota", () => {
    const [toyota, tesla, mercedes] = (["toyota", "tesla", "mercedes"] as const).map((m) => carStats(presetSpec(m)).zeroTo100);
    expect(tesla!).toBeLessThan(4);
    expect(mercedes!).toBeGreaterThan(tesla!);
    expect(toyota!).toBeGreaterThan(mercedes!);
    expect(toyota!).toBeGreaterThan(7);
    expect(toyota!).toBeLessThan(11);
  });

  it("show 0-100 times on the cards that the driven car roughly achieves", () => {
    for (const model of ["toyota", "tesla", "mercedes"] as const) {
      const spec = presetSpec(model);
      expect(Math.abs(sprint(spec) - carStats(spec).zeroTo100)).toBeLessThan(0.7);
    }
  });

  it("slow the Tesla with regenerative braking when the gas is released", () => {
    const tesla = carWith(presetSpec("tesla")), toyota = carWith(presetSpec("toyota"));
    tesla.speed = toyota.speed = 20;
    run(tesla, idle, 2); run(toyota, idle, 2);
    expect(tesla.speed).toBeLessThan(toyota.speed - 2);
    expect(tesla.braking).toBe(true);
    expect(toyota.braking).toBe(false);
  });

  it("give the electric car instant response and the petrol car a softer one", () => {
    const tesla = carWith(presetSpec("tesla")), toyota = carWith(presetSpec("toyota"));
    run(tesla, gas, 0.1); run(toyota, gas, 0.1);
    expect(tesla.pedal).toBeGreaterThan(0.85);
    expect(toyota.pedal).toBeLessThan(0.5);
  });
});

describe("custom tuning", () => {
  const base = presetSpec("toyota");

  it("gets faster with more horsepower, from 100 up to 650", () => {
    const slow = carStats({ ...base, hp: 100 }), fast = carStats({ ...base, hp: 650, drive: "AWD" });
    expect(fast.zeroTo100).toBeLessThan(slow.zeroTo100 / 2);
    expect(fast.topKmh).toBeGreaterThan(slow.topKmh + 80);
  });

  it("launches hardest with all-wheel drive, then rear, then front", () => {
    const time = (drive: CarSpec["drive"]) => carStats({ ...base, hp: 500, drive }).zeroTo100;
    expect(time("AWD")).toBeLessThan(time("RWD"));
    expect(time("RWD")).toBeLessThan(time("FWD"));
  });

  it("corners tighter in sport mode than in comfort", () => {
    const turn = (feel: CarSpec["feel"]) => {
      const car = carWith({ ...base, feel });
      car.speed = 15;
      run(car, { ...idle, steer: 1 }, 1);
      return Math.abs(car.heading);
    };
    expect(turn("sport")).toBeGreaterThan(turn("comfort"));
  });

  it("pushes a front-drive car wide under power and tightens a rear-drive one", () => {
    const turn = (drive: CarSpec["drive"]) => {
      const car = carWith({ ...base, hp: 300, drive });
      car.speed = 14;
      run(car, { ...gas, steer: 1 }, 1);
      return Math.abs(car.heading);
    };
    expect(turn("FWD")).toBeLessThan(turn("AWD"));
    expect(turn("RWD")).toBeGreaterThan(turn("AWD") - 0.02);
  });

  it("clamps saved choices to valid values", () => {
    expect(sanitizeSpec({ model: "tesla", hp: 9000, drive: "XYZ", color: "#000" })).toEqual({ ...presetSpec("tesla"), hp: 650 });
    expect(sanitizeSpec(null)).toEqual(presetSpec("toyota"));
  });
});

describe("manual gearbox", () => {
  it("refuses a gear without the clutch and grinds", () => {
    const car = carWith(presetSpec("toyota"));
    car.gear = "N";
    shiftManual(car, 1, 0);
    expect(car.gear).toBe("N");
    expect(car.grind).toBeGreaterThan(0);
  });

  it("takes the gear once the clutch is pressed and drives when it is released", () => {
    const car = carWith(presetSpec("toyota"));
    car.gear = "N";
    shiftManual(car, 1, 1);
    expect(car.gear).toBe("D");
    expect(car.autoGear).toBe(1);
    run(car, { ...gas, clutch: 1 }, 1);
    expect(car.speed).toBe(0);
    run(car, { ...gas, clutch: 0 }, 1);
    expect(car.speed).toBeGreaterThan(2);
  });

  it("holds the selected gear instead of shifting up by itself", () => {
    const car = carWith(presetSpec("toyota"));
    shiftManual(car, 2, 1);
    run(car, gas, 20);
    expect(car.autoGear).toBe(2);
    expect(car.speed).toBeLessThan(car.tune.topSpeed * 0.4);
  });

  it("shifts without the clutch when the clutch is not required", () => {
    const car = carWith(presetSpec("toyota"));
    shiftManual(car, 3, 0, false);
    expect(car.autoGear).toBe(3);
  });

  it("selects reverse and neutral from the lever", () => {
    const car = carWith(presetSpec("toyota"));
    shiftManual(car, -1, 1);
    expect(car.gear).toBe("R");
    shiftManual(car, 0, 0);
    expect(car.gear).toBe("N");
  });
});
