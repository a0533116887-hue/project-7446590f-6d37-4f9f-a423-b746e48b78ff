import { describe, expect, it } from "vitest";
import { createCar, REVERSE_HOLD_SECONDS, stepCar, type Input } from "@/game/physics";

const idle: Input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const braking: Input = { ...idle, brake: 1 };

function advance(seconds: number, input: Input, existingCar?: ReturnType<typeof createCar>) {
  const car = existingCar ?? createCar();
  if (!existingCar) car.gear = "D";
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) stepCar(car, input, 1 / 60);
  return car;
}

describe("held-brake reverse", () => {
  it("keeps a short brake press in drive", () => {
    const car = advance(REVERSE_HOLD_SECONDS - 0.15, braking);

    expect(car.gear).toBe("D");
    expect(car.speed).toBe(0);
    expect(car.reverseAssist).toBe(false);
  });

  it("reverses after the brake is held at a standstill", () => {
    const car = advance(REVERSE_HOLD_SECONDS + 0.6, braking);

    expect(car.gear).toBe("R");
    expect(car.reverseAssist).toBe(true);
    expect(car.speed).toBeLessThan(0);
    expect(car.z).toBeGreaterThan(0);
  });

  it("brakes a moving car before engaging reverse", () => {
    const car = createCar();
    car.gear = "D";
    car.speed = 8;
    const steps = Math.round(3 * 60);
    for (let i = 0; i < steps; i++) stepCar(car, braking, 1 / 60);

    expect(car.gear).toBe("R");
    expect(car.speed).toBeLessThan(0);
    expect(car.braking).toBe(false);
  });

  it("stops reverse acceleration when the brake is released", () => {
    const car = advance(REVERSE_HOLD_SECONDS + 0.6, braking);
    const speedBeforeRelease = car.speed;

    advance(0.4, idle, car);

    expect(car.gear).toBe("R");
    expect(car.reverseAssist).toBe(false);
    expect(Math.abs(car.speed)).toBeLessThan(Math.abs(speedBeforeRelease));
  });

  it("does not engage reverse while coasting without brake input", () => {
    const car = advance(2, idle);

    expect(car.gear).toBe("D");
    expect(car.speed).toBe(0);
    expect(car.brakeHold).toBe(0);
  });

  it("returns to normal driving when the gas is pressed after a held-brake reverse", () => {
    const car = advance(REVERSE_HOLD_SECONDS + 1.5, braking);
    expect(car.speed).toBeLessThan(0);

    advance(3, { ...idle, throttle: 1 }, car);

    expect(car.gear).toBe("D");
    expect(car.speed).toBeGreaterThan(0);
  });

  it("can reverse again by holding the brake after driving forward", () => {
    const car = advance(REVERSE_HOLD_SECONDS + 1, braking);
    advance(2, { ...idle, throttle: 1 }, car);
    advance(4, braking, car);

    expect(car.gear).toBe("R");
    expect(car.speed).toBeLessThan(0);
  });
});
