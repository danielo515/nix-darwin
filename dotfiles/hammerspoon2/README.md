# Hammerspoon 2 config

JavaScript port of `../hammerspoon` (v1, Lua). Written against 2.0.1 and type-checked with its
bundled definitions, but **not yet run in the real app**: it needs macOS 27.

## Cutover

1. Update to macOS 27. Check first whether [#686](https://github.com/Hammerspoon/Hammerspoon2/issues/686)
   (Accessibility can't be granted on 27.3.1) is fixed for the version you'd install.
2. `darwin-rebuild switch --flake .#Danielos-MacBook-Pro`, which links `~/.config/Hammerspoon2`.
3. `brew install --cask hammerspoon/tap/hammerspoon2`
4. Quit Hammerspoon 1 and turn off its "Launch at login". Don't run both: they share hotkeys,
   port 8765 and the Downloads watcher.
5. Open Hammerspoon 2, keep the default config location, and grant Accessibility and Notifications.
   Allow control of Chrome the first time you use a tab shortcut.
6. Try each shortcut in `keybinds.js`, ctrl+alt+space, an AeroSpace config reload (shows an alert),
   and a PDF dropped in Downloads.

To roll back, quit Hammerspoon 2 and open Hammerspoon 1. Once it has been stable for a while, delete
`../hammerspoon`, its link in `home/darwin/hammerspoon.nix`, and the old app.

## Differences from v1

- Important alerts are bold instead of red: `hs.ui.alert` has no colour option.
- Hyper+4 opens Firefox Developer Edition, the one that is installed.
- Jumping to a tab stops at the first match instead of visiting every matching window.
- The rule for `.jpg`/`.png` downloads is gone. It never matched in v1, because Lua patterns have no `|`.
- The Slack layout on focus is gone. It never ran in v1, because `isMonitorBig()` never returned true.
- Not ported because v1 didn't load them: yabai, Stream Deck, Vercel, secrets, watch_files, state machine.

## Editing

`jsconfig.json` gives editors types from the installed app. Saving a `.js` file reloads the config.
