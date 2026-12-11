# FrameCheck — Android Graphics Tester

FrameCheck is an on-device visual-performance suite designed around a Galaxy S24-class, 120 Hz target. It detects the available handset and OpenGL renderer details, then runs three five-second tests: a high-load animated shader, a motion/frame-pacing pass, and a perspective-rotating avatar texture scene. A completed run shows FPS, p95 frame time, slow-frame percentage against the 8.33 ms 120 Hz budget, and a device/run summary. The latest report is kept locally on the phone.

## Run it on an Android phone

Open the project Preview in Manus and use **Connect Expo** to prepare the device preview. On the phone, use Expo Go signed into the same Expo account and scan the QR code shown by Preview. For an installable APK or Play Store bundle, use the Android build action in the project Dashboard; an actual release artifact is only available after that build completes.

## Reading the results

The FPS and frame-time values are app-level `requestAnimationFrame` intervals while FrameCheck's own GL workload is active. They are not hardware GPU timestamp counters, and they do not guarantee that Android's display is currently operating at 120 Hz. The 120 Hz value is the comparison target, not a claim about the active display mode. Match refresh mode, brightness, temperature, battery/power mode, foreground state, and background workload when comparing runs. Galaxy S24 silicon varies by market, so FrameCheck reports the renderer detected on the current handset and does not assign an invented S24 score.

The app can profile the scenes it renders itself. Android's app sandbox prevents it from automatically opening, inspecting, recording, or measuring unrelated apps. Testing another app requires that app's own test build/instrumentation or a separately authorized Android accessibility/test harness. Web Preview is for checking the interface and is not a handset benchmark.
