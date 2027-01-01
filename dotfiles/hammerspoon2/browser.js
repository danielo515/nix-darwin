/**
 * Runs a function inside JXA, passing it the browser application and `args`.
 *
 * Uses osascript rather than hs.osascript, whose helper runs outside the GUI session:
 * https://github.com/Hammerspoon/Hammerspoon2/issues/689
 * @param {string} browserName
 * @param {Function} script
 * @param {unknown[]} args
 */
const runJXA = async (browserName, script, ...args) => {
  const params = [`Application(${JSON.stringify(browserName)})`, ...args.map((arg) => JSON.stringify(arg))]
  const source = `JSON.stringify((${script})(${params.join(", ")}) ?? null)`
  const { stdout } = await hs.task.runAsync("/usr/bin/osascript", ["-l", "JavaScript", "-e", source])
  return JSON.parse(stdout)
}

// The functions below run in osascript, so they can't use anything from this file.
// `tabs.url()` and friends fetch every tab in one Apple Event instead of one per tab.

/** @param {any} browser @param {string} property @param {string} text */
const activateTab = (browser, property, text) => {
  for (const browserWindow of browser.windows()) {
    /** @type {string[]} */
    const tabPropertyValues = browserWindow.tabs[property]()
    const matchingTabIndex = tabPropertyValues.findIndex((tabPropertyValue) =>
      property === "id" ? String(tabPropertyValue) === text : String(tabPropertyValue).includes(text),
    )
    if (matchingTabIndex !== -1) {
      browser.activate()
      browserWindow.activeTabIndex = matchingTabIndex + 1
      browserWindow.index = 1
      return true
    }
  }
  return false
}

/** @param {any} browser */
const listTabs = (browser) =>
  browser.windows().flatMap((/** @type {any} */ browserWindow) => {
    const { tabs } = browserWindow
    const [ids, titles, urls] = [tabs.id(), tabs.title(), tabs.url()]
    return ids.map((/** @type {string} */ id, /** @type {number} */ i) => ({
      id: String(id),
      title: titles[i],
      url: urls[i],
    }))
  })

/** @param {string} browserName */
const createBrowserController = (browserName) => ({
  /** @param {string} text */
  activateTabByUrl: (text) => runJXA(browserName, activateTab, "url", text),
  /** @param {string} id */
  activateTabById: (id) => runJXA(browserName, activateTab, "id", id),
  /** @returns {Promise<{ id: string, title: string, url: string }[]>} */
  getTabs: () => runJXA(browserName, listTabs),
})

module.exports = { chrome: createBrowserController("Google Chrome") }
