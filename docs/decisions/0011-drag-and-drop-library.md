# ADR 0011 — Drag-and-drop reorder for the day timeline

- **Status:** Accepted
- **Date:** 2026-11-19
- **Phase:** 5 — Daily itinerary & timeline

## Context

Phase 5 exit criteria: reorder by long-press drag **while the list scrolls (auto-scroll at the
edges)** on Android and iOS, at 60 fps on a mid-range Android phone, with screen-reader
alternatives. The UX spec (`docs/design/screens/day-timeline.md`, F2 + Interactions) adds:
300 ms long-press activation, variable-height rows, auto-scroll within 64 pt of an edge, a spring
reflow, haptics on lift/index change/drop, horizontal movement ignored, one drag at a time.

Installed stack (verified in `apps/mobile/package.json`): Expo SDK 58, RN 0.87 (New Architecture),
`react-native-gesture-handler ~3.3.0`, `react-native-reanimated 4.7.1`, `react-native-worklets
0.13.0`, `@gorhom/bottom-sheet ^5`. No FlashList.

Two version facts drive the risk:

- Reanimated 4 runs only on the New Architecture and needs `react-native-worklets`.
- Gesture Handler 3 introduced a hook-based API (`usePanGesture()` …), renamed cross-component
  relation props (`simultaneousWithExternalGesture` → `simultaneousWith`, etc.), changed callback
  names/event shapes, and made `GestureDetector` a host view. "Gesture relations cannot be set
  between hook-based API and previous APIs." Its `ScrollView`/`FlatList` exports were rewritten on
  the hook API. Source: https://docs.swmansion.com/react-native-gesture-handler/docs/guides/upgrading-to-3/
  A library written against the GH 2 builder API therefore may or may not interoperate with a GH 3
  scroll container. **This could not be verified from documentation; only a spike can tell.**

Accessibility is the same for every option: no drag library provides screen-reader reordering.
We implement `accessibilityActions` (`Yukarı taşı`, `Aşağı taşı`, `Başka güne taşı`, …) on the
row ourselves; the long-press gesture is hidden from assistive tech.

## Options

### Option A — `react-native-reorderable-list` (omahili)

- How: a `ReorderableList` that extends `FlatList` props; rows call `useReorderableDrag()` to start
  a drag (we bind it to a 300 ms long-press). Built on Reanimated + Gesture Handler. Built-in
  auto-scroll (`autoscrollThreshold`, `autoscrollSpeedScale`, `autoscrollDelay`).
- Facts (npm registry, 2026-11-19): latest **0.18.3**; peer deps `react-native-reanimated >=3.12.0`,
  `react-native-gesture-handler >=2.12.0`; no runtime dependencies; ~381 KB unpacked (source +
  type defs; the bundled JS is a small fraction). GitHub: 13 open issues, 3 open PRs; 0.16.x → 0.17.0
  → 0.18.x published through 2025–2026 (active). Sources:
  https://registry.npmjs.org/react-native-reorderable-list/latest ,
  https://github.com/omahili/react-native-reorderable-list
- **Not verified:** explicit Reanimated 4 / Gesture Handler 3 support (peer ranges predate both
  majors and accept them, which is not the same as being tested).
- Pros: small API, focused on exactly this job, FlatList virtualisation, auto-scroll included,
  actively released, few open issues.
- Cons: pre-1.0; GH 3 interop unknown; variable-height rows and our "gap row" decoration must be
  checked in the spike.
- Cost: 1 dependency, low learning curve.

### Option B — `react-native-draggable-flatlist` (computerjazz)

- How: `DraggableFlatList` with `renderItem({ drag, isActive })`; long-press calls `drag()`.
- Facts: latest **4.0.3**; peer deps `react-native >=0.64`, `reanimated >=2.8.0`,
  `gesture-handler >=2.0.0`; ships `@babel/preset-typescript` as a runtime dependency (packaging
  smell); ~523 KB unpacked; GitHub shows **206 open issues and 29 open PRs**. Sources:
  https://registry.npmjs.org/react-native-draggable-flatlist/latest ,
  https://github.com/computerjazz/react-native-draggable-flatlist
- **Not verified:** Reanimated 4 / New Architecture / GH 3 status; no release date found.
- Pros: most widely used historically, many examples.
- Cons: large unresolved issue backlog; peer ranges written for Reanimated 2; historically
  reported scroll/drag jank on long lists. Higher risk than A for the same job.
- Cost: 1 dependency.

### Option C — Custom: Gesture Handler 3 hooks + Reanimated 4

- How: a `ReorderableTimeline` in `src/features/itinerary/` (~300–400 lines). `Animated.ScrollView`
  (≤ ~60 rows per day, so no virtualisation needed); each row reports its height via `onLayout`
  into a shared value; a long-press-activated pan (`activateAfterLongPress(300)`) on the row moves a
  lifted copy on the UI thread; neighbour offsets are derived from cumulative heights; auto-scroll
  runs in `useFrameCallback` with `scrollTo(animatedRef, …)`; on release `runOnJS` reports
  `(fromIndex, toIndex)`.
- Pros: built directly on the installed GH 3 / Reanimated 4 APIs, so no compatibility gap; full
  control over variable heights, gap rows, haptic timing, reduce-motion.
- Cons: we own the tricky parts (auto-scroll + drag coordinate maths while content moves,
  cancellation, interaction with the scroll gesture and pull-to-refresh). More tests, more bugs.
  Steep for someone new to worklets.
- Cost: no dependency; 2–3 days of engineering plus device tuning.

### Option D — Newer Reanimated-4-native libraries (e.g. `react-native-reanimated-dnd`)

Mentioned for completeness; they target Reanimated 4 / RN 0.80+, but maintenance history is short
and could not be evaluated reliably. Not spiked unless A and C both fail.

## Recommendation

**Spike A and C (the phase spec requires two), then pick A if it passes, else C.**
B is rejected up front: same capability as A with a far larger unresolved-issue backlog and older
peer targets. D is a fallback only.

Why this matters: drag runs on the **UI thread** (Reanimated worklets), not the JS thread. A
library that silently falls back to JS-thread gesture handling, or that fights the scroll view for
the touch, is exactly what makes drag stutter on Android, and that only shows on a real device.

### Spike (implementation step 1, mobile-engineer builds; **the user runs it on their device**)

Throwaway screen `app/(dev)/drag-spike.tsx` (deleted after the decision), 40 rows with mixed
heights (56–160 pt), one gap row decoration, inside the real `PageHeader` + pull-to-refresh, built
as a **release/preview build** (dev builds run Reanimated far slower and give false failures).

| #   | Pass criterion                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Installs with GH 3.3 + Reanimated 4.7.1 without `patch-package` or peer-dep overrides.                                                                                        |
| 2   | Drag row 1 to row 40 with edge auto-scroll; Perf Monitor UI thread ≥ 55 fps sustained (target 60), JS thread no sustained drop below 45 fps, on the user's mid-range Android. |
| 3   | Long-press does not trigger while the user scrolls; scrolling still works after a cancelled drag; pull-to-refresh does not fire during a drag.                                |
| 4   | Variable-height rows reflow correctly; dropped index is reported correctly at list top, middle, end.                                                                          |
| 5   | iOS simulator sanity (same flows).                                                                                                                                            |
| 6   | Row `accessibilityActions` still fire with TalkBack on (the drag layer does not swallow them).                                                                                |

Fail on any of 1–4 → that option is out. If both pass, A wins (less code to own). The engineer
records fps numbers and the device model in the phase report.

Revisit if: A stops publishing for GH/Reanimated majors, or the timeline later needs cross-list
drag (drag onto a day chip — deferred in the UX spec).

## Decision

User choice (2026-11-19): **"Spike: A, olmazsa C"** — spike `react-native-reorderable-list` (A)
on the user's Android device in a release build first; adopt it if it passes the spike criteria,
otherwise build the custom Gesture Handler + Reanimated implementation (C). Option B rejected.
The spike result (A or C, with measured fps) is appended here when the spike is run.

**Spike result (2026-11-20): Option A — `react-native-reorderable-list` 0.18.3.** Installed with
Gesture Handler 3.3 + Reanimated 4.7.1 without peer-dep patches. The user tested option A on
**web only** (long-press drag, edge auto-scroll, reorder) and it worked without issues. The Android
release-build measurement (≥55 fps while dragging + auto-scrolling, scroll/pull-to-refresh
conflicts) was **not run**: no Android SDK on the dev machine and the phone could not reach the
dev server. The user chose to proceed and run the device measurement in the next phase. If A fails
on device, switch the timeline list to option C; the data layer is independent of the list
component. The spike screen (`app/drag-spike.tsx`) stays until that measurement is done.

**Device result (2026-12-16): option A failed on Android, option C chosen.** On the user's Android dev client the spike showed that A (`react-native-reorderable-list` 0.18.3) does not drag with Gesture Handler 3.3 / Reanimated 4.7, while C works. The day timeline now uses `ReorderableTimeline` (`features/itinerary/components`, pure maths in `reorder-math.ts`); the dependency, the spike screen and its route were removed. Rows stay in normal flow and are translated while one is lifted, heights come from `onLayout`, derived rows take part in the layout but cannot be lifted. fps on a release build is still to be measured.

## Consequences

- Option A adds one dependency (user approval required). Option C adds none but a component we
  maintain.
- Either way: rows are one list; gap/overlap markers render inside the row cell (not as separate
  list items) so they are never draggable and indices map 1:1 to items.
- On web (Expo web is used for quick checks) drag may be disabled; the accessibility move actions
  remain the reorder path there.
- Reorder writes exactly one row (`sort_key` via `sortKeyBetween`) — independent of this choice.
