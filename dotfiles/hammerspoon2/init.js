const { showImportantAlert } = require("./alert")

hs.ipc.start()
hs.permissions.requestNotifications()

const configDir = hs.fs.pathToAbsolute(hs.appinfo.configDir) ?? hs.appinfo.configDir
hs.fs
  .createPathWatcher(configDir)
  .setCallback((paths) => {
    if (paths.some((path) => path.endsWith(".js"))) hs.reload()
  })
  .start()

require("./service-mode-alert-server").startServiceModeAlertServer(8765)
require("./tab-chooser")
require("./keybinds")
require("./glove80-flasher")

require("./file-organizer").moveNewFilesByRules("~/Downloads", [
  { pattern: /\.pdf$/i, destination: "~/Documents/PDFs" },
  { pattern: /\.stl$/i, destination: "~/Documents/3D-print" },
])

showImportantAlert("Hammerspoon config loaded")
