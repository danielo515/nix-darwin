// cSpell:words nikitabobko aerospace
// https://github.com/nikitabobko/AeroSpace
const { showInfoAlert } = require("./alert")

const AEROSPACE = "/run/current-system/sw/bin/aerospace"

/** @param {string[]} args */
const queryAerospace = async (args) => (await hs.task.runAsync(AEROSPACE, args)).stdout.trim()

/**
 * Runs the commands in order. A failing command shows an alert and the rest still run.
 * @param {string[][]} commands
 */
const runAerospaceCommands = async (commands) => {
  for (const args of commands) {
    await hs.task
      .runAsync(AEROSPACE, args)
      .catch(() => showInfoAlert(`aerospace command failed: ${args.join(" ")}`))
  }
}

/** @param {string} bundleID */
const findWindowId = async (bundleID) => {
  const windows = await queryAerospace(["list-windows", "--all", "--format", "%{window-id}|%{app-bundle-id}"])
  return windows
    .split("\n")
    .map((line) => line.split("|"))
    .find(([, id]) => id === bundleID)?.[0]
}

const fetchFocusedBundleID = () =>
  queryAerospace(["list-windows", "--focused", "--format", "%{app-bundle-id}"]).catch(() => "")

const fetchFocusedWorkspace = () => queryAerospace(["list-workspaces", "--focused"])

/**
 * @param {string} windowId
 * @param {string} workspace
 * @param {{ floating?: boolean }} options
 */
const bringToWorkspace = (windowId, workspace, { floating = false }) =>
  runAerospaceCommands([
    ["focus", "--window-id", windowId],
    ["move-node-to-workspace", workspace],
    ["workspace", workspace],
    ...(floating ? [["layout", "floating"]] : []),
    ["move-mouse", "window-lazy-center"],
  ])

/**
 * Brings an app to the current workspace, launching it if needed.
 * If it is already focused, sends it to the scratchpad instead.
 * @param {string} bundleID
 * @param {{ floating?: boolean }} [options]
 */
const toggleApp = async (bundleID, options = {}) => {
  const [windowId, currentBundleID, workspace] = await Promise.all([
    findWindowId(bundleID),
    fetchFocusedBundleID(),
    fetchFocusedWorkspace(),
  ])

  if (windowId && currentBundleID === bundleID) {
    return runAerospaceCommands([["move-node-to-workspace", "scratchpad"]])
  }
  if (windowId) return bringToWorkspace(windowId, workspace, options)

  await hs.application.launchOrFocus(bundleID)
  hs.timer.doAfter(1.5, async () => {
    const launchedId = await findWindowId(bundleID)
    if (launchedId) return bringToWorkspace(launchedId, workspace, options)
    showInfoAlert(`Could not find a ${bundleID} window after opening`)
  })
}

module.exports = { runAerospaceCommands, toggleApp }
