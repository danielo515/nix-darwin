const { showInfoAlert } = require("./alert")

const LEFT_30 = new HSRect(0, 0, 0.3, 1)
const LEFT_50 = new HSRect(0, 0, 0.5, 1)
const RIGHT_50 = new HSRect(0.5, 0, 0.5, 1)
const RIGHT_70 = new HSRect(0.3, 0, 0.7, 1)

/**
 * @param {HSWindow} window
 * @param {HSScreen} screen
 * @param {HSRect} unitRect
 */
const moveWindowToScreenFraction = (window, screen, unitRect) =>
  window.moveAndResize(unitRect.fromUnitRect(screen.frame), 0)

/**
 * Picks a window to sit beside the focused one: 30/70, or 50/50 when alt is held.
 * Idea from https://github.com/evantravers/hammerspoon-config
 */
const chooseWindowForSplit = () => {
  const focusedWindow = hs.window.focusedWindow()
  const screen = focusedWindow?.screen
  if (!focusedWindow || !screen) return

  const chooser = hs.chooser.create()
  chooser.placeholder = "Choose window for 30/70 split. Hold ⎇ for 50/50."
  chooser.searchSubText = true
  chooser.onSelect = (choice) => {
    const referenceWindow = choice && hs.window.forID(choice.windowId)
    if (!referenceWindow) return
    const isEvenSplit = hs.eventtap.currentModifiers().includes("alt")
    moveWindowToScreenFraction(focusedWindow, screen, isEvenSplit ? LEFT_50 : RIGHT_70)
    moveWindowToScreenFraction(referenceWindow, screen, isEvenSplit ? RIGHT_50 : LEFT_30)
    referenceWindow.raise()
  }
  chooser
    .setChoices(
      hs.window
        .orderedWindows()
        .filter((window) => window.id !== focusedWindow.id && window.isStandard)
        .map((window) => {
          const app = window.application
          const image = app?.bundleID ? HSImage.fromAppBundle(app.bundleID) : null
          return {
            text: window.title || app?.name || "Untitled",
            subText: app?.name ?? "",
            windowId: window.id,
            ...(image ? { image } : {}),
          }
        }),
    )
    .show()
}

/** @param {HSRect | null | undefined} rect */
const formatRect = (rect) => (rect ? `x: ${rect.x} y: ${rect.y} w: ${rect.w} h: ${rect.h}` : "unknown")

const debugWindow = () => {
  const window = hs.window.focusedWindow()
  if (!window) return showInfoAlert("No focused window")
  const details = [
    `app: ${window.application?.name}`,
    `bundle id: ${window.application?.bundleID}`,
    `win title: ${window.title}`,
    `win_id: ${window.id}`,
    `frame: ${formatRect(window.frame)}`,
    `screen: ${window.screen?.name}`,
    `screen frame: ${formatRect(window.screen?.frame)}`,
  ].join("\n")
  showInfoAlert(details, 10)
  console.log(details)
}

module.exports = { chooseWindowForSplit, debugWindow }
