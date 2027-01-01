const { chrome } = require("./browser")

const chooser = hs.chooser.create()
chooser.visibleRows = 5
chooser.width = 0.3
chooser.searchSubText = true
chooser.onSelect = (/** @type {HSChooserChoice | null} */ choice) => {
  if (choice) chrome.activateTabById(choice.tabId)
}

hs.hotkey.bind(["ctrl", "alt"], "space", async () => {
  const tabs = await chrome.getTabs()
  chooser.query = ""
  chooser.setChoices(tabs.map(({ id, title, url }) => ({ text: title || url, subText: url, tabId: id })))
  chooser.show()
})
