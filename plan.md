# FrameCheck — Implementation Plan

## Product scope

FrameCheck is a native-first Android graphics and visual-performance tester for Galaxy S24-class phones, presented in the approved **Thermal Glass** direction. It measures workloads that FrameCheck itself renders on the device and reports the phone/renderer identity, average FPS, frame-time percentiles, slow-frame rate, and a reproducible run summary. It is not an Android emulator and cannot silently inspect, launch, or record arbitrary third-party apps; Android app sandboxing prevents that without an explicitly installed test harness/accessibility workflow. The first version tests its own rendering pipeline and gives a focused visual-quality calibration using an original fictional photorealistic avatar.

## Implementation approach

- Preserve the initialized Expo Router / React Native / TypeScript / NativeWind starter and its fixed ports. Keep the test pipeline local and deterministic; no account, backend, or stored results are required for the core experience.
- Add Expo device-information and Expo GL capabilities using SDK-compatible packages. On native Android, use a `GLView` render surface with shader-based fill/geometry/3D avatar workloads; on the web Preview, render a clearly labelled responsive fallback so the interface remains inspectable but does not claim native GPU results.
- Build an automated run coordinator with selectable/sequenceable GPU fill, animation, and 3D/avatar scenarios. Collect monotonic frame timestamps, calculate FPS, median/p95 frame time and slow-frame share, and preserve the completed result locally for display. The displayed handset is inferred from supported Expo device metadata; unknown values remain unknown instead of being guessed as an S24.
- The 3D visual-quality target is a fictional photorealistic adult avatar loaded from the generated managed-storage image path as a texture in a perspective-rotating GL scene, with a procedural fallback if the image is unavailable. It is a texture target on a transformed plane, not a rigged or volumetric digital-human model. Keep the portrait's role clear: a rendered reference subject for assessing texture/light/material response, not evidence that FrameCheck generates or validates arbitrary avatar assets.
- Keep run state in a focused hook/service and rendering stages in isolated components; centralize report calculations so they are deterministic and independently testable.

## Project structure

- `app/(tabs)/index.tsx` — dashboard, test-stage controls, live metric readouts, result summary, and device/renderer details.
- `components/benchmark/` — native GL surface, fallback preview surface, benchmark stage configuration, and reusable metric/result display components.
- `hooks/use-benchmark.ts` — run lifecycle, timing capture, stage progression, cancellation, and result state.
- `lib/benchmark/metrics.ts` — pure summary calculations and run/result types.
- `tests/benchmark.metrics.test.ts` — persistent tests for metric aggregation, empty/edge inputs, and stage summaries.
- `assets/images/` — original icon/splash/native identity. The avatar texture is fetched from the generated managed-storage path at runtime and falls back to a procedural swatch when unavailable.
- `plan.md` and `TODO.md` — implementation decisions and outcome criteria.

## Design: Thermal Glass

- **Design Movement:** Modern diagnostic instrument design, combining transparent device-console surfaces with quiet industrial measurement cues.
- **Core Principles:** Legible measured facts; calm, clinical color; transparent distinction between measured and estimated values; controlled motion that demonstrates the workload rather than decorating it.
- **Color Philosophy:** Pale blue-gray surfaces (`#DCE8F0`) signal a cool lab environment, with deep slate text for contrast and restrained steel blue (`#326B8A`) for primary controls, renderer identity, and active measurement. Status colors are reserved for run state and warnings.
- **Layout Paradigm:** Portrait-first instrumentation rail: an identity/header zone, a prominent live-run control, one high-visibility metric panel, and a vertically flowing stage/result log. Primary controls remain reachable one-handed.
- **Signature Elements:** Fine technical dividers; small uppercase telemetry labels; a restrained glass/metallic avatar viewport with a luminous scan ring.
- **Interaction Philosophy:** Explicitly show which stage is running and which numbers are measured. Starting a test gives immediate state feedback; stopping and rerunning are obvious; do not present unrun sample values as real measurements.
- **Animation:** During an active run, keep the avatar rotation and progress/scan motion smooth and deterministic; animate state transitions briefly and avoid animating the dashboard at the expense of measurement accuracy. Pause rendering when a test is inactive or the screen loses focus.
- **Typography System:** Use the selected Manrope family/system sans for headings and body; use tabular/monospaced numerals for FPS, milliseconds, scores, and device identifiers. Distinguish title, stage name, telemetry label, primary metric, and footnote with size/weight rather than excessive color.
- **Brand Essence:** A pocket lab for checking real-time Android visuals, designed for developers comparing on-device frame behavior. **Precise, cool, trustworthy.**
- **Brand Voice:** Headlines and actions are concise and measurement-first; microcopy distinguishes observed values from capability limits. Examples: “Measure what this phone renders.” “Run the scene; read the frame budget.”
- **Wordmark & Logo:** A compact faceted aperture/frame mark formed from a rounded square outline and one offset inner scan plane; no baked-in generated typography.
- **Signature Brand Color:** Steel blue `#326B8A`.

## Material constraints and serving

- Expo Preview on web is for UI review only; native GPU/GL behavior and physical-device thermal characteristics require an actual Android handset. No S24 emulator/device is attached to this environment, so only source, type, unit, and preview checks can be run here.
- Android permits an app to test its own graphics workload. Broad testing of unrelated apps, accessing their screenshots, or benchmarking them in the background would require a separate test app/instrumentation integration and is out of this version's scope.
- Frame-rate stability depends on screen refresh policy, thermal state, power mode, foreground status, and device configuration. The report will call out that comparisons require comparable conditions and will not promise S24-specific scores in advance.
