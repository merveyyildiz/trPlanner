# Drag-and-drop spike (ADR 0011)

Throwaway screen: `apps/mobile/app/drag-spike.tsx`, outside the auth guard so it needs no sign-in or API (code in
`apps/mobile/src/features/dev/drag-spike/`). Compares **A** `react-native-reorderable-list 0.18.3`
with **C** a custom Gesture Handler 3 + Reanimated 4 implementation, on 60 mock rows (56-160 pt),
inside a pull-to-refresh list. Delete the screen after the decision is recorded in ADR 0011.

## Why a release build

Reanimated worklets run far slower in a dev (debug) build, so fps from `expo start` is meaningless.
Both options are native-module based (Gesture Handler, Reanimated, Haptics), so **Expo Go cannot
be used**; you need a real native build. The repo has no `android/` folder and no `eas.json`, so the
first build generates the native project (`prebuild`). No `app.json` change is needed
(`expo-haptics` has no config plugin).

## Steps (Android phone, USB debugging on)

Prerequisites: Android Studio SDK installed and `adb devices` lists your phone.

```powershell
cd apps\mobile
npx expo run:android --variant release --device
```

- The first run generates `android/` (git-ignored), compiles (10-20 min), installs the release APK
  and bundles the JS inside it (no Metro needed).
- No sign-in is needed (the phone cannot reach the local API from a release build anyway). The
  **Profile -> Drag spike** link only exists under `__DEV__`, so open the screen with a deep link:

```powershell
adb shell am start -a android.intent.action.VIEW -d "trplanner:///drag-spike"
```

If the router does not open it, tell us; we can add a temporary release-visible toggle.

iOS (criterion 5): needs a Mac or EAS Build (`eas build:configure`, then
`eas build --profile preview --platform ios`); skip if unavailable and note it.

## What to measure

Perf Monitor: Developer options -> "Profile GPU rendering" -> "On screen as bars", or
`adb shell dumpsys gfxinfo com.trplanner.app framestats` (reset with `adb shell dumpsys gfxinfo
com.trplanner.app reset`, drag for about 20 s, run it again; look at "Janky frames"). The overlay
at the bottom of the screen shows drop count, last `from -> to` and **JS fps**; it does not measure
UI-thread fps.

For each option (A, then C via the toggle at the top):

1. Long-press row 1 (hold about 300 ms), drag to the bottom edge, let it auto-scroll toward row 60,
   drop. Record UI-thread fps and overlay JS fps during the drag.
2. Drag row 60 to the top, then drop a row in the middle (top / middle / end indices).
3. Swipe-scroll normally (no hold). No accidental drag.
4. Long-press and release without moving, then scroll. Scrolling still works.
5. Pull down at the top: refreshes. Start a drag near the top: must not trigger refresh.
6. Variable heights: rows reflow without overlap or gaps; overlay `last` matches what you did.
7. TalkBack on: rows are focusable (accessibility actions are not part of the spike).
8. Haptics: felt on pick-up and drop (A, C) and on each index change (C only).

## Results

Device: ______________ Android ____ Build: release

| #   | Criterion (ADR 0011)                                       | A                     | C    |
| --- | ---------------------------------------------------------- | --------------------- | ---- |
| 1   | Installs with GH 3.3 + Reanimated 4.7.1, no patches        | pass (no unmet peers) | n/a  |
| 2   | UI fps while dragging + auto-scroll (>= 55)                | ____                  | ____ |
| 2   | JS fps (overlay, no sustained < 45)                        | ____                  | ____ |
| 3a  | No accidental drag while scrolling                         |                       |      |
| 3b  | Scroll works after a cancelled drag                        |                       |      |
| 3c  | Pull-to-refresh does not fire during a drag                |                       |      |
| 4   | Variable-height reflow + correct from/to at top/middle/end |                       |      |
| 5   | iOS sanity                                                 |                       |      |
| 6   | TalkBack navigation intact                                 |                       |      |
| -   | Haptics feel right                                         |                       |      |
| -   | Crashes / red screens                                      |                       |      |

Decision: ______ (A if it passes 1-4, else C). Append the result to ADR 0011.
