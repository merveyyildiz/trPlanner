# ADR 0025 — Bottom sheets are a plain React Native Modal, not @gorhom/bottom-sheet

- **Status:** Accepted
- **Date:** 2026-12-15 (proposed and accepted by the user in the same session)
- **Supersedes:** the `@gorhom/bottom-sheet` entry in ADR 0001 (stack table), for modal sheets only

## Context

`src/ui/components/Sheet.tsx` wrapped `@gorhom/bottom-sheet` v5 `BottomSheetModal` on native. On a
real Android device (Expo dev client, RN 0.88.2, reanimated 4.7.1, gesture-handler 3.3.0) the
sheets did not appear reliably: `present()` was called and its `requestAnimationFrame` fired, but
the modal's content never mounted (no `onAnimate`, no `onChange`, no error). It appeared once after a
hot reload and otherwise stayed invisible for 30+ seconds. Every "Ekle", "Gün notu ekle" and "Bugüne
ekle" button opens the kind picker sheet, so adding an item was impossible. The same `Sheet` backs
every detail sheet, the day picker and the row menus. The expense form (a plain `Modal`) worked on
the same device. The latest gorhom release (5.2.14, May 2026) has no newer version to move to.

## Options considered

| Option                                         | For                                                                                                           | Against                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Keep gorhom, wait for an upstream fix          | Drag to dismiss, spring physics, snap points                                                                  | No known fix or newer release; add-flow broken meanwhile                                   |
| Plain RN `Modal` with a slide-up panel         | Same mechanism the forms and dialogs already use and that works; React context stays in one tree; no new deps | No drag-to-dismiss or snap points; slide animation is a timing curve, not a spring         |
| `@gorhom/bottom-sheet` non-modal `BottomSheet` | Fewer portal moving parts                                                                                     | Still depends on reanimated/gesture-handler 3 working with it; same unverified combination |

## Decision

Native `Sheet` is an RN `Modal` (`transparent`, `statusBarTranslucent`) with a fading backdrop and a
panel that slides up with `Animated` (native driver, honouring the OS reduce-motion setting). The
panel scrolls when its content is taller than 90% of the screen and pads for the bottom safe area.
The public `Sheet` props (`visible`, `onDismiss`, `title`, `children`) do not change.

`onDismiss` now means "the user asked to close" (backdrop tap, Android back). It is not called
after a programmatic `visible={false}`. Every caller only resets its own state in `onDismiss`, so
nothing depends on the old after-close callback.

`@gorhom/bottom-sheet` and the `BottomSheetModalProvider` in `app/(app)/_layout.tsx` are removed.

## Consequences

- Sheets work wherever a `Modal` works. Opening a form `Modal` straight after a sheet is no longer a
  special case.
- Lost: swipe-down-to-dismiss and the spring. Closing is by backdrop tap, the back button, or the
  sheet's own actions.
- The Phase 6 day map (`docs/design/screens/day-map.md`, option A: draggable peek/half/full sheet)
  needs real snap points. It must make its own decision (ADR) when resumed; gorhom is no longer a
  dependency to lean on.
- Device checks of the sheets (kind picker, detail sheets, day picker) are the acceptance test; jest
  covers show/hide/dismiss only.
