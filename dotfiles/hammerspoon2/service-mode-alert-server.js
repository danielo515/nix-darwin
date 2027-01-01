const { showImportantAlert } = require("./alert")

const PLAIN_TEXT_HEADERS = { "Content-Type": "text/plain" }

/**
 * Lets aerospace.toml show alerts with `curl localhost:<port>/service-mode?message=...`
 * @param {number} port
 */
const startServiceModeAlertServer = (port) =>
  hs.httpserver
    .create()
    .setPort(port)
    .setInterface("loopback")
    .setCallback((method, path, _headers, _body, query) => {
      if (method !== "GET" || !path.startsWith("/service-mode")) {
        return { body: "Not Found", status: 404, headers: PLAIN_TEXT_HEADERS }
      }
      showImportantAlert([query.message ?? "Service mode activated"].flat().join(" "))
      return { body: "OK", status: 200, headers: PLAIN_TEXT_HEADERS }
    })
    .start()

module.exports = { startServiceModeAlertServer }
