const aerospace = require("./aerospace")
const { showInfoAlert } = require("./alert")
const { chrome } = require("./browser")
const { debugWindow, chooseWindowForSplit } = require("./windowing")

const CHROME = "com.google.Chrome"
const FIREFOX = "org.mozilla.firefoxdeveloperedition"
const KITTY = "net.kovidgoyal.kitty"
const OBSIDIAN = "md.obsidian"
const PREVIEW = "com.apple.Preview"
const VSCODE = "com.microsoft.VSCode"

/**
 * Focuses an app, preferring the window whose title matches `title`.
 * @param {string} bundleID
 * @param {RegExp} [title]
 */
const focusApp = (bundleID, title) => {
  const windowMatchingTitle =
    title &&
    hs.application
      .matchingBundleID(bundleID)
      ?.allWindows.find((window) => title.test(window.title ?? ""))
  if (windowMatchingTitle) return windowMatchingTitle.focus()
  return hs.application.launchOrFocus(bundleID)
}

/** @type {HSApplication | null} */
let appBeforeConsole = null
const toggleConsole = () => {
  const frontmost = hs.application.frontmost()
  if (frontmost?.bundleID === hs.appinfo.bundleIdentifier) {
    hs.closeConsole()
    appBeforeConsole?.activate()
    appBeforeConsole = null
    return
  }
  appBeforeConsole = frontmost
  hs.openConsole()
}

const annotateClipboardImage = async () => {
  const image = hs.pasteboard.readImage()
  if (!image) return showInfoAlert("No image in clipboard")

  const path = `${hs.fs.tempDirectory()}clipboard-${Date.now()}.png`
  if (!image.saveToFile(path)) return showInfoAlert("Could not save the clipboard image")

  await hs.task.runAsync("/usr/bin/open", ["-b", PREVIEW, path])
  hs.timer.doAfter(1, () => {
    hs.application.matchingBundleID(PREVIEW)?.selectMenuItemByPath(["Tools", "Annotate", "Arrow"])
  })
}

const focusSlackTab = () => chrome.activateTabByUrl("slack")
const toggleObsidian = () => aerospace.toggleApp(OBSIDIAN)

const HYPER = ["cmd", "shift", "alt", "ctrl"]
/** @type {Record<string, () => unknown>} */
const hyperBindings = {
  s: focusSlackTab,
  t: () => aerospace.toggleApp(KITTY, { floating: true }),
  3: () => focusApp(CHROME),
  4: () => focusApp(FIREFOX),
  o: () => focusApp(OBSIDIAN, /Ipad/),
  w: () => chrome.activateTabByUrl("whatsapp"),
  space: chooseWindowForSplit,
  v: () => focusApp(VSCODE),
  c: toggleConsole,
  i: debugWindow,
  p: annotateClipboardImage,
  f: () => aerospace.runAerospaceCommands([["layout", "floating", "tiling"]]),
}
Object.entries(hyperBindings).forEach(([key, action]) => hs.hotkey.bind(HYPER, key, action))

// For keyboards without a hyper key: these work while F9 is held down
const f9Layer = hs.hotkey
  .createModal()
  .bind([], "j", () => focusApp(KITTY))
  .bind([], "s", focusSlackTab)
  .bind([], "o", () => focusApp(OBSIDIAN))
hs.hotkey.bind([], "f9", () => f9Layer.enter(), () => f9Layer.exit())

hs.hotkey.bind(["ctrl", "shift"], "o", toggleObsidian)
