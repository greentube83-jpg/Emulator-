# FrameCheck — Android Graphics Tester

FrameCheck is an on-device visual-performance suite with a Samsung Galaxy S24 reference profile. It detects the handset actually running the app and its OpenGL renderer, then runs three five-second tests: a high-load animated shader, a motion/frame-pacing pass, and a perspective-rotating avatar texture scene. A completed run shows FPS, p95 frame time, slow-frame percentage against the S24 profile's 8.33 ms 120 Hz frame budget, and a device/run summary. The latest report is kept locally on the phone.

The S24 reference panel lists the requested target specifications: 6.2-inch Dynamic LTPO AMOLED 2X display, 1080 × 2340 resolution, adaptive 1–120 Hz, up to 2,600 nits and HDR10+; Exynos 2400 (4 nm), 10-core CPU, Xclipse 940 GPU and 8 GB RAM (Australia/international variant); 4,000 mAh battery; 50 MP main, 12 MP ultra-wide and 10 MP 3× telephoto rear cameras; and up to seven years of OS updates. These are reference specifications, not an emulation: FrameCheck cannot change another phone's panel, chipset, memory, battery, cameras or update support. Benchmark values come from the hardware on which the app is actually running.

## Run it on an Android phone

Open the project Preview in Manus and use **Connect Expo** to prepare the device preview. On the phone, use Expo Go signed into the same Expo account and scan the QR code shown by Preview. For an installable APK or Play Store bundle, use the Android build action in the project Dashboard; an actual release artifact is only available after that build completes.

## Reading the results

The FPS and frame-time values are app-level `requestAnimationFrame` intervals while FrameCheck's own GL workload is active. They are not hardware GPU timestamp counters, and they do not guarantee that Android's display is currently operating at 120 Hz. The 120 Hz value is the comparison target, not a claim about the active display mode. On an S24, the detected renderer and actual handset measurements are shown separately from the reference specification card. Match refresh mode, brightness, temperature, battery/power mode, foreground state, and background workload when comparing runs. Galaxy S24 silicon varies by market, so FrameCheck reports the renderer detected on the current handset and does not assign an invented S24 score.

The app can profile the scenes it renders itself. Android's app sandbox prevents it from automatically opening, inspecting, recording, or measuring unrelated apps. Testing another app requires that app's own test build/instrumentation or a separately authorized Android accessibility/test harness. Web Preview is for checking the interface and is not a handset benchmark.
