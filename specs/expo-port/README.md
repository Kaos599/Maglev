# Navigation: the router host's state machine

`expo-router` is the last large Expo surface. The port keeps the React Native screens but moves the
navigation decision into a Kotlin host. This model is the small part worth checking first: the back
stack, the guard, and the tab shell.

- `Push(d)` opens a screen on top.
- `Replace(d)` swaps the top screen.
- `Back` removes the top screen (never the root).
- `DismissTo(d)` returns to the last screen `d` (the nearest occurrence to the top), dropping
  everything above it; when `d` is not open, it replaces only the top screen.
- `SwitchTab(t)` changes the visible tab.
- `SyncTab(t)` follows the top screen when it is a tab root, so the tab and the stack agree.
- `SetMode(m)` is the guard resolving (`main`, `onboarding`, `unavailable`), which resets the stack
  to that mode's root.

The rules:

- `NeverEmpty`: there is always a screen to show.
- `ModeGuard`: the top screen belongs to the current mode. A blocked launch can never land on a
  screen the guard was meant to keep out.

Check it:

```bash
node scripts/check-models.js specs/expo-port
```

The code the actions map to is listed in `code-paths.txt` (the route registry and matcher so far;
the Kotlin host lands against this model next).
