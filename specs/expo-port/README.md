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

## One stack, not one per tab

expo's tab navigator can nest a Stack inside a tab, but this app never does. `app/_layout.tsx` is
the only Stack, and `app/(tabs)/_layout.tsx` renders only `Tabs`: there is no `_layout.tsx` under
`app/(tabs)/`, and no tab file renders a `Stack`. A settings page, a torrent page and the browser
are screens of the root stack, opened over the tab shell.

So the model keeps one shared stack plus the `tab` variable, rather than a stack per tab: a tab is
a stack entry, switching tabs dismisses to that tab's root, and a tab's params stay on its entry
and are restored when it is shown again. Per-tab stacks would add one stack variable per tab for
a structure the app never renders.

An entry also carries an identity key: a push or a replace makes a new one, `setParams` keeps
it. Like params, the model abstracts it away (its stack is a sequence of destinations), because
identity never changes which screens the guard rules talk about.

## The differential trace

`navigation-traces.json` is one fixed action script (push, replace, back, dismissTo, dismissAll,
setParams, switchTab, a tab press, syncTab and setMode, over string hrefs with query and path
params, object hrefs, and refusals) run through the TypeScript machine, with the state after
every step: the stack (destination, params in order, key), tab, mode, the next key, pathname,
segments and local params. The Kotlin port replays the same file in `NavigationTraceTest.kt`, so
the two machines cannot drift silently.

- Regenerate: `node scripts/gen-navigation-traces.js --write`
- `node scripts/test-navigation-state.js` fails with "regenerate" when the committed file is stale.
- The Kotlin replay also asserts the model's rules (`NeverEmpty`, `ModeGuard`) after every step.
