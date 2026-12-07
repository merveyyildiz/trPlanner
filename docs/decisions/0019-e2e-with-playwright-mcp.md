# ADR 0019 — E2E journeys run with Playwright MCP on Expo web

- **Status:** Accepted
- **Date:** 2026-12-07
- **Phase:** 7 (between 7a and 7b)
- **Changes:** ADR 0001 and the `testing-strategy` skill, which name Maestro for E2E.

## Context

The phase specs require E2E journeys (Phase 5 journey 2, Phase 7 journey 4, Phase 8 journey 5).
Maestro needs Java, adb, a USB-connected Android phone with Expo Go, and flow files plus `testID`
props in the app. The development machine has no Android SDK and the phone cannot reach the dev
server over the "Public" Wi-Fi. The Playwright MCP browser is already used to smoke-test every
phase on Expo web, and it found real bugs there (trip card opened the wrong tab, `UTC+2:59` city
label).

## Decision

User decision (2026-12-07): **"playwright mcp kullanalım test için ekstra kod yazmayalım"** —
E2E journeys are run by the assistant with the Playwright MCP browser against Expo web
(`http://localhost:8081`) and the local API, driven through accessibility labels and visible
text. No E2E test code, flow files or test-only `testID`s are added to the repository.

## Consequences

- Each phase report lists the journey steps that were run, what was checked, and evidence
  (screens and, where relevant, server rows). A journey counts as passed only when it was run in
  that phase.
- Native-only behaviour is not covered by E2E: gestures and drag performance, haptics, the
  Android back button, bottom sheets on device, TalkBack/VoiceOver, notifications (Phase 8). These
  stay manual device checks on an Android build and are tracked in `docs/STATUS.md`.
- Runs are not repeatable automatically in CI; regressions are caught by unit, integration and
  component tests plus the per-phase journey run.
- Java 17, adb and the Maestro CLI were installed on the dev machine before this decision. They
  are not used by the repository.
