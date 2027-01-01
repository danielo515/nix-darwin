/** @param {string} message */
const showImportantAlert = (message) =>
  hs.ui.alert(message).font(HSFont.system(27, "bold")).duration(2).show()

/**
 * @param {string} message
 * @param {number} [seconds]
 */
const showInfoAlert = (message, seconds = 2) => hs.ui.alert(message).duration(seconds).show()

module.exports = { showImportantAlert, showInfoAlert }
