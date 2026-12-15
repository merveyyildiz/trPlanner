---
name: expo-react-native
description: Expo and React Native engineering guide for trPlanner — project structure with Expo Router, dev builds and EAS, native modules and config plugins, platform differences, performance (FlashList, Reanimated, re-renders), gestures, keyboard handling, SQLite live queries, secure storage, and pitfalls for developers coming from web. Use for any work in apps/mobile.
---

# Expo / React Native engineering

Audience note: the user is an experienced web/TypeScript developer. Skip React basics; explain the
**mobile-specific** parts.

## Structure (apps/mobile)

```
app/                       Expo Router routes (thin: compose feature components)
  (auth)/                  login, register, reset
  (app)/                   authenticated stack; trips list, trip/[tripId]/..., settings
  _layout.tsx              providers: DB, theme, gesture root, safe area, sync engine
src/
  features/<feature>/      components/, hooks/, repository.ts (SQLite), mutations.ts (write + outbox)
  sync/                    engine, outbox, conflict resolution, network triggers
  db/                      drizzle schema, migrations (bundled), client
  ui/                      design system components; theme/ (tokens)
  lib/                     api client, secure storage, logger, permissions helpers
```

## Web → React Native mental model shifts

- **No DOM/CSS cascade.** Styles are per component (`StyleSheet.create`); no inheritance except
  text inside `<Text>`. Layout is Flexbox with `flexDirection: 'column'` by default.
- **Two threads that matter:** JS thread (your React code) and UI thread. Animations and gestures
  must run on the UI thread (Reanimated worklets, Gesture Handler) or they jank when JS is busy.
- **Native modules** (maps, notifications, SQLite, secure-store) need a **dev build**
  (`expo-dev-client`), not Expo Go. Changing `app.config.ts` plugins/permissions requires a new
  native build (`npx expo prebuild` / EAS); JS changes don't.
- **Platform differences are normal:** permissions UX, back button (Android), safe areas
  (notches), keyboard behaviour, shadows (iOS `shadow*` vs Android `elevation`), fonts.
- **App lifecycle:** apps are backgrounded/killed at any time. Persist anything important
  immediately (SQLite), never only in memory. Use `AppState` for foreground events.

## Setup rules

- Install packages with `npx expo install <pkg>` (picks SDK-compatible versions).
- `app.config.ts` (typed) over `app.json`. Secrets via EAS env / `.env`, not committed.
- TypeScript strict; path alias `@/` → `src/`.
- Windows note: iOS builds need EAS Build (cloud) or a Mac; Android emulator via Android Studio.

## Data access

- Drizzle `expo-sqlite` client, migrations bundled and applied in the root layout before rendering
  data screens (show a splash/loading state while migrating; show an error screen on failure).
- Read with `useLiveQuery(db.select()...)` inside feature hooks (`useTripDays(tripId)`) — screens
  never build queries.
- Write via feature `mutations.ts` functions: one transaction = row change + outbox insert, then
  `syncEngine.schedule()`.
- Tokens only in `expo-secure-store`.

## Performance

- Lists that can grow → `FlashList` with stable `keyExtractor` and `estimatedItemSize` where needed.
  Avoid inline closures/objects in `renderItem` hot paths; memoise row components.
- Animations: Reanimated shared values + `useAnimatedStyle`; no `setState` per frame.
- Avoid large re-renders from context: split contexts; Zustand selectors for UI state.
- Images: `expo-image` (caching, placeholders).
- Measure with React DevTools profiler and the Perf Monitor; test on a mid-range **Android device**
  (the slowest realistic target), not just the iOS simulator.
- Startup: lazy-load heavy screens (map) and avoid synchronous work in the root layout.

## Gestures and scrolling (critical for the timeline)

- Wrap the app in `GestureHandlerRootView`. Use Gesture Handler v2 API (`Gesture.Pan()` etc.).
- Drag-to-reorder inside a scroll view: long-press to activate (so normal scroll still works),
  auto-scroll near edges, haptic on pickup/drop (`expo-haptics`), and a clear drop indicator.
- Modal sheets are a plain RN `Modal` (ADR 0025): `@gorhom/bottom-sheet` was removed because its
  modal never mounted on Android. A draggable map sheet (Phase 6) needs its own decision.
- Respect reduce motion (`useReducedMotion` from Reanimated).

## Keyboard & forms

- `KeyboardAvoidingView` behaviour differs per platform; consider `react-native-keyboard-controller`
  only if an ADR approves it. Forms: react-hook-form + Zod; inputs with `returnKeyType` and focus
  chaining; dismiss on scroll-drag.

## Permissions

- Ask in context (just before the feature needs it), with a pre-prompt explaining why.
- Handle `denied` and `blocked` (link to Settings via `Linking.openSettings()`).

## Pitfalls

- `Date` in Hermes is fine for instants, but all event-time logic goes through
  `packages/shared/src/time` (see `datetime-timezones`).
- `crypto.getRandomValues` for UUIDv7 → `expo-crypto` polyfill.
- Monorepo: Metro must resolve `packages/shared`; follow Expo's monorepo guide for the SDK in use.
- Don't call `fetch` from components; use `src/lib/api` (auth header, refresh, error mapping).
