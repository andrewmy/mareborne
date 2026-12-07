# MAREBORNE / ĶĒVES DĒLS

Playable Web 3D Latvian folkloric Soulslike melee combat prototype built with TypeScript, Vite, and Three.js.

https://andrewmy.github.io/mareborne/

![MAREBORNE / ĶĒVES DĒLS — Kurbads battling three-headed Trīsgalvis in Sēta](docs/screenshot.jpg)

## Controls

Supports **DualSense / Xbox Controller** (primary) and **Keyboard & Mouse** with automatic device switching and dual-rumble haptic feedback.

| Action                               | Keyboard & Mouse     | DualSense / Xbox Controller        |
| ------------------------------------ | -------------------- | ---------------------------------- |
| Move                                 | `WASD` / Arrow Keys  | Left Stick                         |
| Camera                               | Mouse (Pointer Lock) | Right Stick                        |
| Light Attack / Riposte (`Trieciens`) | `LMB`                | `R1` / `RB`                        |
| Heavy Attack / Jump R2               | `C` or `Shift + LMB` | `R2` / `RT`                        |
| Guard & Timed Iron Deflect           | `RMB` (hold / tap)   | `L1` / `LB` (hold / tap)           |
| Dodge Roll / Sprint                  | `Space` / `Shift`    | `○` (`B`) tap / hold (`L3` toggle) |
| Jump                                 | `F`                  | `✕` / `A`                          |
| Heal Flask (`Zāles`)                 | `R`                  | `□` / `X`                          |
| Inspect / Claim Wayside Shrine       | `E`                  | `△` / `Y`                          |
| Mare’s Call (`Mātes svētība`)        | `X` / `G`            | `L2` / `LT`                        |
| Lock-On                              | `Q` / `MMB`          | `R3` (Right Stick Click)           |
| Pause / Controls                     | `Esc` / `Tab`        | `Options` / `Menu`                 |
| Live Feel Tuner                      | `` ` `` (Backquote)  | —                                  |
| Quick Screenshot                     | `F2`                 | `Create` / `Share` / `View`        |

### Controller, Haptics & Screenshot Notes

- **Auto-detection:** Connect a DualSense or Xbox controller over USB or Bluetooth and press any button—HUD prompts and button glyphs switch automatically.
- **Rumble:** Dual-rumble haptics fire on weapon impacts, timed deflects, jump-slam landings, boss shockwaves, and proximity to the witch’s disguised shrine in Chromium browsers (`https://` or `http://localhost:5174/`).
- **Quick Screenshot:** Press `F2` (or `Create` / `Share` on a controller) to capture the 3D scene with live HUD bars at native resolution (`mareborne-YYYYMMDD-HHMMSS.png`), downloading the PNG and copying it to your clipboard on keyboard.

## Development

Requires [Node.js](https://nodejs.org/) 22+ and [pnpm](https://pnpm.io/installation).

```bash
pnpm install
pnpm dev
```

Play: http://localhost:5174/

## Scripts

| Command              | Description                                                  |
| -------------------- | ------------------------------------------------------------ |
| `pnpm dev`           | Start local Vite dev server on port 5174                     |
| `pnpm build`         | Typecheck and build production bundle to `dist/`             |
| `pnpm preview`       | Preview the production build locally                         |
| `pnpm typecheck`     | Run TypeScript type checking without emitting files          |
| `pnpm lint`          | Run Oxlint (with type-aware rules) across the repo           |
| `pnpm lint:fix`      | Run Oxlint with automatic fixes                              |
| `pnpm format`        | Format files with Oxfmt                                      |
| `pnpm format:check`  | Check formatting with Oxfmt                                  |
| `pnpm test`          | Run Vitest unit tests                                        |
| `pnpm test:coverage` | Run Vitest with coverage thresholds                          |
| `pnpm check`         | Run typecheck, lint, format check, coverage tests, and build |
