import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, Sky } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { createCar, kmh, selectGear, shiftManual, stepCar, type CarState, type Gear } from "./physics";
import { attachKeyboard, getWheelSettings, readInput, rumble, type Device } from "./input";
import { collide, onGridCurb } from "./world";
import { bumpAt, bumpsFor } from "./bumps";
import { bumpPulse, rumbleLevel } from "./wheel";
import { MODELS, sanitizeSpec, tuneOf, type CarSpec } from "./vehicles";
import { Bumps } from "./Bumps";
import { CarPicker } from "./CarPicker";
import { WheelSetup } from "./WheelSetup";
import { EngineSound } from "./audio";
import { Hud, type HudState } from "./Hud";
import { navigate, signalAhead } from "./navigation";
import { City } from "./City";
import { Vehicle } from "./Car";
import { TrafficLights } from "./TrafficLights";
import { RealCity } from "./RealCity";
import { collideReal, nearestRoad, REAL_MAPS } from "./realMap";
import { ROAD_STARTS, ROADS } from "./routes";
import { checkpointReached, highwayStage, realStage, selectRewindPoint, stageAt, STAGES, type DrivingStage, type RewindPoint, type RoadDirection } from "./routes";
import { RoadNetwork } from "./roadNetwork";
import { roadHalf } from "./chunks";
import { NetworkHighways } from "./Highway";

export type CamMode = "chase" | "cockpit" | "hood";
const CAMS: CamMode[] = ["chase", "cockpit", "hood"];
const SPEED_LIMIT = 50;
const NO_BUMPS: ReturnType<typeof bumpsFor> = [];

interface SimProps {
  car: CarState;
  cam: React.MutableRefObject<CamMode>;
  onHud: (h: HudState) => void;
  sound: React.MutableRefObject<EngineSound | null>;
  stage: DrivingStage;
  checkpoint: React.MutableRefObject<number>;
  color: string;
  store: RoadNetwork | null;
}

function Sim({ car, cam, onHud, sound, stage, checkpoint, color, store }: SimProps) {
  const carRef = useRef<THREE.Group>(null);
  const targetRef = useRef<THREE.Group>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const { camera, gl } = useThree();
  const look = useMemo(() => new THREE.Vector3(), []);
  const cameraTarget = useMemo(() => new THREE.Vector3(), []);
  const last = useRef(0);
  const ready = useRef(false);
  const prevButtons = useRef<boolean[]>([]);
  const device = useRef<Device>("keyboard");
  const pulse = useRef(0); // fading jolt from the last bump or crash
  const lastBump = useRef(-1);
  const curb = useRef(false);
  const frame = useRef(0);
  const ride = useRef({ y: 0, pitch: 0, ring: 0 }); // drawn height and nose angle, eased so ramps feel smooth

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { input, device: dev, buttons, shift } = readInput(dt);
    device.current = dev;
    const wheel = getWheelSettings();
    // The H-shifter drives the gearbox whenever manual gears are on (electric cars have no gears).
    if (shift !== null && !car.tune.electric) shiftManual(car, shift, input.clutch ?? 0, wheel.clutchRequired);
    else if (car.manual) { car.manual = false; selectGear(car, "D"); }
    // Gamepad: Y=camera, B=reverse, X=drive (standard mapping).
    const pressed = (i: number) => buttons[i] && !prevButtons.current[i];
    if (pressed(3)) cam.current = CAMS[(CAMS.indexOf(cam.current) + 1) % 3] ?? "chase";
    if (!car.manual && pressed(1) && Math.abs(car.speed) < 1) selectGear(car, "R");
    if (!car.manual && pressed(2) && Math.abs(car.speed) < 1) selectGear(car, "D");
    prevButtons.current = buttons;

    const city = store?.cities.find((id) => nearestRoad(car, REAL_MAPS[id].segments).margin > -100);
    const real = city ? REAL_MAPS[city] : !store && stage.map && stage.map !== "grid" ? REAL_MAPS[stage.map] : null;
    // A streamed road only knows the stretches loaded around the car.
    if (store && frame.current % 15 === 0) store.update(car);
    const roadReady = !store || store.ready(car);
    if (roadReady) stepCar(car, input, dt);
    const segments = store ? store.segments : real ? real.segments : null; // the store's list includes the city beside the road
    const impact = Math.abs(car.speed);
    if (roadReady && (segments ? collideReal(car, segments) : collide(car))) {
      car.speed *= -0.2;
      if (impact > 1) pulse.current = Math.max(pulse.current, bumpPulse("crash", impact));
    }
    const bumps = store ? city ? bumpsFor(city) : NO_BUMPS : bumpsFor(stage.map ?? "grid");
    const hit = bumpAt(car, bumps);
    if (hit !== lastBump.current) {
      lastBump.current = hit;
      const bump = bumps[hit];
      if (bump && impact > 0.5) pulse.current = Math.max(pulse.current, bumpPulse(bump.kind, impact));
    }
    if (frame.current++ % 4 === 0) curb.current = segments ? segments.length > 0 && nearestRoad(car, segments).margin < 0.9 : onGridCurb(car);
    const level = rumbleLevel({ pulse: pulse.current, curb: curb.current, slip: car.slip, grind: car.grind > 0, speed: car.speed }, wheel.vibration);
    rumble(level.strong, level.weak);
    if (checkpointReached(car, stage, checkpoint.current)) checkpoint.current++;

    // Height and nose angle follow the road under the car; a restart far away snaps instead of gliding.
    const r = ride.current, was = r.y;
    r.y = Math.abs(car.y - r.y) > 4 ? car.y : r.y + (car.y - r.y) * (1 - Math.exp(-dt * 10));
    const moved = car.speed * dt;
    const slope = Math.abs(moved) > 0.02 ? Math.max(-0.16, Math.min(0.16, (r.y - was) / moved)) : r.pitch;
    r.pitch += (slope - r.pitch) * (1 - Math.exp(-dt * 6));
    const y = r.y;
    const group = carRef.current!;
    group.rotation.order = "YXZ"; // heading first, so the nose tilts along the car and not along the world
    group.position.set(car.x, y, car.z);
    group.rotation.y = car.heading;
    group.rotation.x = Math.atan(r.pitch);
    group.visible = cam.current === "chase";
    group.rotation.z = -car.steerAngle * car.speed * 0.004;
    const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
    if (cam.current === "chase") {
      cameraTarget.set(car.x - fx * 7.5, y + 2.9, car.z - fz * 7.5);
      camera.position.lerp(cameraTarget, 1 - Math.exp(-dt * 6));
      look.set(car.x + fx * 4, y + 1.1, car.z + fz * 4);
    } else {
      const offset = cam.current === "cockpit" ? 0.1 : 1.0;
      const height = cam.current === "cockpit" ? 1.65 : 1.95;
      const side = cam.current === "cockpit" ? 0.35 : 0;
      camera.position.set(car.x + fx * offset + fz * side, y + height, car.z + fz * offset - fx * side);
      look.set(car.x + fx * 30, y + 1.35 + r.pitch * 30, car.z + fz * 30);
    }
    camera.position.y += Math.sin(state.clock.elapsedTime * 50) * pulse.current * 0.05;
    pulse.current *= Math.exp(-dt * 7);
    camera.lookAt(look);
    if (sun.current) {
      sun.current.position.set(car.x + 40, y + 60, car.z + 25);
      sun.current.target.position.set(car.x, y, car.z);
      sun.current.target.updateMatrixWorld();
    }
    if (targetRef.current) {
      const target = stage.checkpoints[checkpoint.current];
      targetRef.current.visible = !!target && cam.current === "chase";
      if (target) targetRef.current.position.set(target.x, r.ring + 0.09, target.z);
      targetRef.current.rotation.y += dt * 0.5;
    }
    sound.current?.update(car.rpm, input.throttle);
    if (state.clock.elapsedTime - last.current > 0.1) {
      last.current = state.clock.elapsedTime;
      const next = stage.checkpoints[checkpoint.current];
      const nav = navigate(car, stage.checkpoints[checkpoint.current - 1] ?? stage.start, stage.checkpoints, checkpoint.current);
      if (nav && real) nav.signalAhead = signalAhead(car, 60, real.signals);
      const under = segments ? nearestRoad(car, segments) : null;
      const limit = under?.limit ?? SPEED_LIMIT;
      const onRoad = store?.stores.find((s) => s.manifest.name === under?.name);
      const street = onRoad ? `${onRoad.manifest.name} · ק״מ ${(onRoad.station / 1000).toFixed(1)}` : under?.name ?? "";
      // The guide ring sits on the road at its checkpoint: on the bridge when the checkpoint is on one.
      r.ring = next && segments ? segments.reduce((top, s) => {
        const dx = s.bx - s.ax, dz = s.bz - s.az, t = Math.max(0, Math.min(1, ((next.x - s.ax) * dx + (next.z - s.az) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(next.x - s.ax - dx * t, next.z - s.az - dz * t) < s.half ? Math.max(top, (s.ay ?? 0) + ((s.by ?? 0) - (s.ay ?? 0)) * t) : top;
      }, 0) : 0;
      onHud({
        speed: kmh(car), rpm: car.rpm, gear: car.gear, autoGear: car.autoGear, cam: cam.current, device: device.current,
        km: car.odometer / 1000, limit, steer: car.steerAngle, brakeHold: car.brakeHold, reverseAssist: car.reverseAssist,
        manual: car.manual, grind: car.grind > 0, stageName: stage.name, checkpoint: checkpoint.current, checkpointTotal: stage.checkpoints.length, checkpointLabel: next?.label ?? "",
        nav: {
          nav, street, realMap: city ?? (!store && stage.map !== "grid" ? stage.map : undefined),
          car: { x: car.x, z: car.z, heading: car.heading }, route: stage.checkpoints.slice(checkpoint.current), speed: kmh(car), limit,
          ...(store ? { roadLines: [
            ...store.stores.flatMap((s) => [...s.loaded.values()].map((c) => ({ pts: c.pts, w: roadHalf(s.manifest, s.manifest.chunks[c.id]?.lanes ?? 3) * 2 }))),
            ...store.allRamps().map((p) => ({ pts: p.pts.map(([x, z]) => [x, z] as [number, number]), w: p.w })),
          ] } : {}),
        },
      });
    }
    if (!ready.current) { ready.current = true; gl.domElement.parentElement?.parentElement?.setAttribute("data-scene-ready", "1"); }
  });

  return (
    <>
      <directionalLight ref={sun} castShadow intensity={2.6} shadow-mapSize={[2048, 2048]} shadow-camera-left={-60} shadow-camera-right={60} shadow-camera-top={60} shadow-camera-bottom={-60} shadow-bias={-0.00015} shadow-normalBias={0.03} />
      <group ref={carRef}><Vehicle car={car} color={color} /></group>
      <group ref={targetRef}>
        <mesh rotation-x={-Math.PI / 2}>
          <torusGeometry args={[3, 0.12, 8, 48]} />
          <meshBasicMaterial color="#62c9ff" transparent opacity={0.85} toneMapped={false} />
        </mesh>
      </group>
    </>
  );
}

export default function Game() {
  const [stageIndex, setStageIndex] = useState(0);
  const [startStreet, setStartStreet] = useState<string | null>(null);
  const baseStage = stageAt(stageIndex);
  const realId = !baseStage.highway && baseStage.map && baseStage.map !== "grid" ? baseStage.map : null;
  // `startStreet` holds the chosen variant of the stage: a street in a city, a direction on a highway.
  const stage = useMemo(() => (baseStage.highway && startStreet ? highwayStage(startStreet as RoadDirection, baseStage.road?.id) : realId && startStreet ? realStage(realId, startStreet) : baseStage), [realId, startStreet, baseStage]);
  const roadStarts = ROAD_STARTS[baseStage.road?.id ?? "4"] ?? ROAD_STARTS["4"]!;
  const store = useMemo(() => (stage.road || (stage.map && stage.map !== "grid") ? new RoadNetwork(Object.values(ROADS)) : null), [stage.road, stage.map]);
  useEffect(() => () => store?.dispose(), [store]);
  useSyncExternalStore(store?.subscribe ?? (() => () => {}), store?.getVersion ?? (() => 0), store?.getVersion ?? (() => 0));
  const car = useMemo(() => { const c = createCar(); Object.assign(c, STAGES[0]!.start); return c; }, []);
  // Dev-only handle so browser checks can place the car; never present in the published app.
  useEffect(() => { if (import.meta.env.DEV) Object.assign(window, { __car: car, __road: store }); }, [car, store]);
  const cam = useRef<CamMode>("chase");
  const sound = useRef<EngineSound | null>(null);
  const checkpoint = useRef(0);
  const history = useRef<RewindPoint[]>([]);
  const [hud, setHud] = useState<HudState | null>(null);
  const [started, setStarted] = useState(false);
  const [wheelSetup, setWheelSetup] = useState(false);
  // The chosen car is a per-player preference, kept in this browser.
  const [spec, setSpec] = useState<CarSpec>(() => {
    try { return sanitizeSpec(JSON.parse(localStorage.getItem("car-spec-v1") ?? "null")); } catch { return sanitizeSpec(null); }
  });
  useEffect(() => {
    car.tune = tuneOf(spec);
    sound.current?.setEngine(MODELS[spec.model].engine);
    try { localStorage.setItem("car-spec-v1", JSON.stringify(spec)); } catch { /* private mode */ }
  }, [car, spec]);

  const onHud = useCallback((next: HudState) => {
    setHud(next);
    history.current.push({ x: car.x, z: car.z, y: car.y, heading: car.heading });
    if (history.current.length > 80) history.current.shift();
  }, [car]);

  const resetStage = useCallback((index: number, drive: boolean, street: string | null = null) => {
    const base = stageAt(index);
    const nextStage = street && base.highway ? highwayStage(street as RoadDirection, base.road?.id) : street && base.map && base.map !== "grid" ? realStage(base.map, street) : base;
    setStartStreet(street);
    Object.assign(car, createCar(), nextStage.start, { tune: car.tune });
    if (drive) car.gear = "D";
    checkpoint.current = 0;
    history.current = [];
    setStageIndex(index);
  }, [car]);

  const previousStage = useCallback(() => resetStage((stageIndex - 1 + STAGES.length) % STAGES.length, started), [resetStage, stageIndex, started]);
  const nextStage = useCallback(() => resetStage((stageIndex + 1) % STAGES.length, started), [resetStage, stageIndex, started]);

  const rewind = useCallback(() => {
    const point = selectRewindPoint(history.current);
    if (!point) return;
    Object.assign(car, point, { speed: 0, steerAngle: 0, brakeHold: 0, reverseAssist: false, autoReverse: false, braking: false });
    selectGear(car, "D");
    history.current = [];
  }, [car]);

  const returnToMenu = useCallback(() => {
    setStarted(false);
    car.speed = 0;
    selectGear(car, "P");
  }, [car]);

  useEffect(() => attachKeyboard((code) => {
    if (!started) return;
    if (car.manual && code in { KeyP: 1, KeyR: 1, KeyN: 1, KeyF: 1 }) return; // the shifter owns the gearbox
    const still = Math.abs(car.speed) < 1;
    const map: Record<string, Gear> = { KeyP: "P", KeyR: "R", KeyN: "N", KeyF: "D" };
    if (map[code] && (still || map[code] === "N" || (map[code] === "D" && car.speed >= 0))) selectGear(car, map[code]!);
    if (code === "KeyC") cam.current = CAMS[(CAMS.indexOf(cam.current) + 1) % 3] ?? "chase";
    if (code === "KeyM") sound.current?.toggle();
    if (code === "KeyX") resetStage(stageIndex, started, startStreet);
    if (code === "KeyZ") rewind();
    if (code === "Escape") returnToMenu();
  }), [car, resetStage, stageIndex, started, startStreet, rewind, returnToMenu]);

  const start = () => {
    setStarted(true);
    sound.current ??= new EngineSound();
    sound.current.setEngine(MODELS[spec.model].engine);
    sound.current.start();
    selectGear(car, "D");
  };

  return (
    <div className="relative h-screen w-full overflow-hidden bg-background" dir="rtl">
      <Canvas shadows dpr={[1, 1.5]} camera={{ fov: 65, near: 0.1, far: 900, position: [0, 4, 30] }} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}>
        <color attach="background" args={["#bcd3e6"]} />
        <fog attach="fog" args={["#c8d8e4", 100, 500]} />
        <Sky sunPosition={[100, 60, 50]} turbidity={6} rayleigh={1.2} />
        <hemisphereLight args={["#dfeaf5", "#6b6354", 0.75]} />
        <Environment resolution={64}>
          <Lightformer intensity={2} position={[0, 5, 0]} scale={[10, 10, 1]} />
          <Lightformer intensity={1} color="#bcd" position={[-5, 1, -1]} rotation-y={Math.PI / 2} scale={[20, 1, 1]} />
        </Environment>
        {store ? store.cities.map((id) => <RealCity key={id} id={id} />) : <><City /><TrafficLights /></>}
        {store && <NetworkHighways network={store} />}
        {store ? store.cities.map((id) => <Bumps key={id} list={bumpsFor(id)} />) : <Bumps list={bumpsFor("grid")} />}
        <Sim car={car} cam={cam} onHud={onHud} sound={sound} stage={stage} checkpoint={checkpoint} color={spec.color} store={store} />
      </Canvas>
      {started && hud && <Hud h={hud} onRewind={rewind} onMenu={returnToMenu} onPrevious={previousStage} onNext={nextStage} />}
      {started && store && !store.ready(car) && <div role="status" className="absolute left-1/2 top-20 -translate-x-1/2 rounded-xl bg-card px-5 py-3 text-card-foreground shadow-lg">טוען את הכביש הקרוב… הרכב ממתין עד שהתוואי זמין</div>}
      {!started && (
        <div className="absolute inset-0 flex items-center justify-center bg-foreground/50 p-4 backdrop-blur-sm">
          <div className="max-h-[95vh] max-w-2xl overflow-y-auto rounded-2xl bg-card p-7 text-card-foreground shadow-2xl">
            <h1 className="text-4xl font-black tracking-tight">סימולטור נהיגה בישראל</h1>
            <p className="mt-2 text-muted-foreground">רכב מפורט, כבישים עירוניים, מעברי חצייה ורמזורים פעילים. אפשר לשחק במקלדת, בשלט או עם הגה ודוושות.</p>
            <div className="mt-5 rounded-xl bg-muted p-4">
              <div className="text-xs text-muted-foreground">שלב {stageIndex + 1} מתוך {STAGES.length}</div>
              <div className="mt-1 text-xl font-black">{stage.name}</div>
              <p className="mt-1 text-sm text-muted-foreground">{stage.description}</p>
              {realId && (
                <label className="mt-3 block text-sm font-bold">
                  נקודת התחלה
                  <select
                    className="mt-1 w-full rounded-lg bg-background px-3 py-2 text-sm font-normal shadow-sm"
                    value={startStreet ?? REAL_MAPS[realId].streets[0]}
                    onChange={(e) => resetStage(stageIndex, false, e.target.value)}
                  >
                    {REAL_MAPS[realId].streets.map((street) => <option key={street} value={street}>רחוב {street}</option>)}
                  </select>
                </label>
              )}
              {baseStage.highway && (
                <label className="mt-3 block text-sm font-bold">
                  נקודת התחלה וכיוון
                  <select
                    className="mt-1 w-full rounded-lg bg-background px-3 py-2 text-sm font-normal shadow-sm"
                    value={startStreet ?? roadStarts[0]!.id}
                    onChange={(e) => resetStage(stageIndex, false, e.target.value)}
                  >
                    {roadStarts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
              )}
              <CarPicker spec={spec} onChange={setSpec} />
              <div className="mt-3 flex gap-2">
                <button onClick={previousStage} className="flex-1 rounded-lg bg-background px-3 py-2 text-sm font-bold shadow-sm">שלב קודם</button>
                <button onClick={nextStage} className="flex-1 rounded-lg bg-background px-3 py-2 text-sm font-bold shadow-sm">השלב הבא</button>
              </div>
            </div>
            <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
              <li><b>W / ↑</b> גז</li><li><b>S / ↓</b> בלם · לחיצה ארוכה רוורס</li>
              <li><b>A D / ← →</b> היגוי</li><li><b>רווח</b> בלם יד</li>
              <li><b>P R N F</b> חניה · אחורה · ניוטרל · נסיעה</li><li><b>C</b> החלפת מצלמה</li>
              <li><b>Z</b> החזרת הרכב למיקום קודם</li><li><b>Esc</b> מסך פתיחה</li>
              <li><b>M</b> צליל מנוע</li><li><b>X</b> התחלת השלב מחדש</li>
            </ul>
            <p className="mt-4 text-xs text-muted-foreground">הגה ודוושות או שלט: חברו לפני הלחיצה והזיזו את ההגה כדי שהדפדפן יזהה אותו.</p>
            <button onClick={() => setWheelSetup(true)} className="mt-4 w-full rounded-xl bg-muted py-2.5 text-sm font-bold transition hover:opacity-90">כיול הגה, דוושות והילוכים ידניים</button>
            <button onClick={start} className="mt-3 w-full rounded-xl bg-primary py-3 text-lg font-bold text-primary-foreground transition hover:opacity-90">התחל לנהוג</button>
          </div>
        </div>
      )}
      {wheelSetup && <WheelSetup onClose={() => setWheelSetup(false)} />}
    </div>
  );
}
