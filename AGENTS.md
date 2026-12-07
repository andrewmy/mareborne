# AGENTS.md — MAREBORNE / ĶĒVES DĒLS

Playable Web 3D Latvian folkloric Soulslike melee combat prototype (**Three.js + TypeScript + Vite**). All 3D rigs, `CanvasTexture`s, GLSL dissolve shaders, and Web Audio sound effects are procedural with zero external runtime assets or CDNs.

Consult [`docs/creative_brief.md`](docs/creative_brief.md) when making narrative, folklore, enemy-identity, or Latvian naming decisions.

## Verification Gate

Run after every code change:

```sh
pnpm format && pnpm check
```

- Runs `tsc --noEmit`, `oxlint --deny-warnings` (`typeAware: true` — unused parameters/variables fail lint; `eslint/no-underscore-dangle` is off), `oxfmt --check`, `vitest run --coverage`, and `vite build`.
- Vitest enforces >= 80% line and function coverage on `src/combat/combatMath.ts` and `src/combat/tuning.ts` and mocks `virtual:build-info` via [`vitest.config.ts`](vitest.config.ts).

## Where to Look

| Area                                            | Files                                                                                                                              | Notes                                                                                               |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Main loop, hitstop, callbacks, screen states    | [`src/main.ts`](src/main.ts)                                                                                                       | Ties systems together; enforces callback/hitstop execution order                                    |
| Player state machine, attacks, stamina, Jump R2 | [`src/combat/playerController.ts`](src/combat/playerController.ts)                                                                 | Combo rules, roll-cancel gating, melee/crater boss hit detection                                    |
| Pure combat & spatial math                      | [`src/combat/combatMath.ts`](src/combat/combatMath.ts)                                                                             | Unit-tested in [`src/combat/__tests__/combatMath.test.ts`](src/combat/__tests__/combatMath.test.ts) |
| Live feel-tuner defaults & scales               | [`src/combat/tuning.ts`](src/combat/tuning.ts)                                                                                     | Single source of truth for i-frames, hitstop, stamina, camera defaults                              |
| Boss AI, chained flail attacks, stagger/crit    | [`src/combat/bossController.ts`](src/combat/bossController.ts)                                                                     | 5.5 m Trīsgalvis state machine, jump-slam, hit flinch, golden crit seal                             |
| Death variants, timings & GLSL dissolve         | [`src/combat/deathChoreography.ts`](src/combat/deathChoreography.ts), [`src/art/dissolveMaterial.ts`](src/art/dissolveMaterial.ts) | Variant selection, collapse beat timestamps, shader ash dissolve                                    |
| Kurbads rig, 2-bone IK, cloak & attack arcs     | [`src/art/kurbadsModel.ts`](src/art/kurbadsModel.ts)                                                                               | Analytical `solveArmIK` for 2H grip; 1H shoulder carry; 3-part cloak                                |
| Trīsgalvis rig & 14-link world flail            | [`src/art/trisgalvisModel.ts`](src/art/trisgalvisModel.ts)                                                                         | 1.6x scale rig, `updateTrisgalvisFlail`, weakpoint chest halo                                       |
| Mare assist rig & intervention kick             | [`src/art/mareModel.ts`](src/art/mareModel.ts)                                                                                     | Triggered via Mare's Blessing (`L2` / `X`)                                                          |
| DualSense + KBM polling & rumble                | [`src/input/inputManager.ts`](src/input/inputManager.ts)                                                                           | Trigger hysteresis & device auto-detection                                                          |
| Third-person camera & occlusion fading          | [`src/camera/soulsCamera.ts`](src/camera/soulsCamera.ts), [`src/camera/cameraOcclusion.ts`](src/camera/cameraOcclusion.ts)         | Lock-on close pullback, trauma shake, dip/FOV hold, raycast fade                                    |
| Arena, atmosphere presets & wayside shrines     | [`src/world/arena.ts`](src/world/arena.ts), [`src/world/shrines.ts`](src/world/shrines.ts)                                         | `day` / `night` presets; Mare vs. Witch deception shrines                                           |
| Particles, weapon trails, craters, shockwaves   | [`src/vfx/particles.ts`](src/vfx/particles.ts)                                                                                     | `WeaponTrail`, `VfxSystem` (`spawnJumpHeavyCrater`, `spawnBossJumpTremor`, `spawnChainSlamImpact`)  |
| Procedural Web Audio synthesizer                | [`src/audio/soundEngine.ts`](src/audio/soundEngine.ts)                                                                             | Whooshes, hits, chains, slams, death toll                                                           |
| HUD, Souls banners, feel tuner, badges          | [`src/ui/hud.ts`](src/ui/hud.ts), [`src/styles.css`](src/styles.css)                                                               | Lock-on reticle, crit prompt, damage floaters, `BuildBadge`, `ScreenshotCapture`                    |

## Coordinate, Rig & Camera Invariants

- **Facing & world bounds:** `yaw = 0` faces `+Z` (`sin(yaw), cos(yaw)`). Kurbads spawns at `z = 30` facing `-Z` (`yaw = Math.PI`). Crossing `z < 17.4` locks the `17.8m` stone ring and wakes Trīsgalvis.
- **Kurbads rig handedness:** Right arm is `-X`; left arm and hip flask are `+X`. `weaponPivot` is parented on `torso` (`YXZ` Euler order). Two-handed states (`guard`, attacks) drive arms with zero-allocation `solveArmIK`; `idle` / `move` rest the _vāle_ on the right shoulder via `attachWeaponToRightHand`.
- **Readable attack silhouettes:** Keep `directAttackPose = true` during attack states to bypass damping, and angle windups/swings off the camera Z-axis (`wpPosX`, `wpRotY`, `torsoRy`) so arcs read cleanly past Kurbads's torso and cloak from behind.
- **Camera occlusion:** Register any tall arena or prop meshes with `CameraOcclusionController` (mirroring `arena.occluders` / `shrines.getOccluders()`) so camera obstructions fade smoothly.

## Combat, Input & Visual Invariants

- **DualSense primary, KBM secondary:** Keep `rollOnPressGamepad: true` as the default. Keep analog trigger hysteresis on `L2`/`R2` (buttons `6`/`7`: trigger above `0.26`, release below `0.12` when `b.value > 0`) so resting fingers on DualSense hair-triggers stay re-armed for `justPressed`.
- **Hitstop & camera compression:** Call `player.bufferInputs(frameInput)` in `src/main.ts` **before** the `hitstopTimer > 0` early return so inputs pressed during freeze frames still trigger cleanly. Pass `hitstopTimer > 0` into `soulsCam.update(...)` so `verticalDip` and `fovPunch` hold steady across hitstop instead of decaying invisibly while frozen.
- **InputBuffer priority:** `InputBuffer.consume()` scans newest-first. `bufferInputs` pushes `attack_light` and `attack_heavy` before `jump` so same-frame `Jump + R2` transitions cleanly into `jump` first, then consumes buffered `attack_heavy` once airborne (`stateElapsed >= 0.045`).
- **Stamina, i-frames & anti-spam:** Jumping costs `0` stamina so low stamina never locks out Jump R2. Roll i-frames begin on frame 0 (`0..0.34s`), and roll-to-attack canceling waits past i-frames (`>= Math.max(rollIFramesEnd, rollDuration * 0.76)`). Finishers (`attack_light_3`, `attack_heavy`, `attack_dash`) block chaining back into `attack_light_1` and delay walk-canceling; hitting `0` stamina applies a `0.95s` regen delay.
- **Jump R2 (`attack_jump_heavy`):** Uses a distinct two-beat crash (`onJumpBootLand` -> `0.10s` later `onJumpSlamLand` + `spawnJumpHeavyCrater`). Boss hit detection activates only on the ground slam (`jumpAttackLanded && jumpLandTimer 0.04..0.24`), assisted by continuous airborne yaw tracking and inward air-velocity braking inside `3.1m` against Trīsgalvis's `1.65m + 0.58m` separation circle.
- **Trīsgalvis (`5.5m`, `1.6x` rig scale):** Fights with a single chained great-flail (avoid dual weapons). Keep `spawnShockwave` geometry (`RingGeometry(0.84, 1.0)` lerped `minRadius..maxRadius`) and `speedScale`-adjusted durations synced 1:1 with `isHitByShockwaveRing`. Posture breaks spawn a golden floor seal `2.45m` ahead (`getCritSpotWorldPos()`); R1 within `2.2m` triggers invulnerable two-stage `attack_crit`.
- **Boss jump-slam (`attack_jump_slam`):** Drives `boss.position.y` via `computeBossJumpArc` (`combatMath.ts`), with a non-jump gravity fallback so mid-air staggers/deaths never float and `getLockOnWorldPos()` offset by `this.position.y`. Skip `separateCircles` in `src/main.ts` while `boss.isAirborne()` (`y > 1.2`), gate `player.tryHitBoss` at `bossPos.y - this.position.y <= 2.4`, and keep `onColossalWarning` mutually exclusive with `attack_colossal_drop`. Landing fires `onJumpSlamLand` -> `spawnBossJumpTremor` + `playBossJumpTremor` + camera `verticalDip`/`fovPunch`/trauma/hitstop, with the outer ring synced to `expandingShockwave` / `isHitByShockwaveRing`.
- **Atmosphere:** Preserve the dry arena (skip rain/drizzle particles) and both `localStorage`-persisted (`mareborne_atmosphere`) presets: `day` (default ominous Baltic storm overcast) and `night` (high-contrast moonlit).
