<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Driving game
- Vehicle physics, city layout and input live in plain TS under src/game (physics.ts, world.ts, input.ts); React/three only draws them — keeps rules testable.
- Per-frame car state is a mutable object stepped in one useFrame (Sim); HUD gets a throttled snapshot every 100 ms — avoids 60 fps re-renders.
- Racing wheels are read via the Gamepad API in input.ts; calibration maths, shifter bindings and rumble levels are pure functions in wheel.ts. A pedal counts only after it has reported its released end once — Chrome reports 0 until a pedal moves.
- Wheel calibration and the chosen car are per-device preferences kept in localStorage (input.ts, Game.tsx), not in a database — a calibration only fits the hardware on that computer.
- Car performance comes from vehicles.ts: a CarSpec (model, hp, drive, feel, colour) becomes a CarTune that physics.ts reads from car.tune; never hard-code per-car numbers in physics — card figures and driving must come from the same model.
- Manual gears reuse car.gear/autoGear with car.manual set; shiftManual in physics.ts owns clutch rules, and Sim only passes the lever position.
- Speed humps and potholes are placed and hit-tested in bumps.ts; Bumps.tsx only draws them.
- Vehicle rendering is in Car.tsx, city rendering in City.tsx and instanced signals in TrafficLights.tsx; pure route and signal rules stay in routes.ts and traffic.ts so rendering never owns game rules.
- Local GLBs live in public/models with CREDITS.md; use the detailed car first and the small local truck as its network-failure fallback.
- Turn-by-turn guidance rules live in navigation.ts; WazeNav.tsx only draws the map and speaks instructions — keeps guidance testable.
- Highway cross-section rules (lane lines, wall, guardrails, lamp spacing, per-direction collision strips) live in highway.ts; Highway.tsx only draws one mesh set per loaded chunk — keeps the layout testable and chunks cheap to release.
- The game is built on three.js with the `3d-game` skill. Before any change to the game, its rendering or its performance, small fixes included, read that skill when it is in your skill list. Why: flicker, freezes and lag in a three.js scene have causes that the obvious fix misses.
