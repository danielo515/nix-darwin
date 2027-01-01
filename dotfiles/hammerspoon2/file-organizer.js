/** @typedef {{ pattern: RegExp, destination: string }} FileMoveRule */

/** @param {string} filename */
const splitExtension = (filename) => {
  const dot = filename.lastIndexOf(".")
  return dot > 0 ? [filename.slice(0, dot), filename.slice(dot)] : [filename, ""]
}

/**
 * First path in `directory` that isn't taken: name.pdf, name_1.pdf, name_2.pdf...
 * @param {string} directory
 * @param {string} filename
 */
const findAvailablePath = (directory, filename) => {
  const [name, extension] = splitExtension(filename)
  let path = `${directory}/${filename}`
  for (let duplicateNumber = 1; hs.fs.exists(path); duplicateNumber++) {
    path = `${directory}/${name}_${duplicateNumber}${extension}`
  }
  return path
}

/** @param {string} body */
const notifyMoved = (body) => {
  const notification = hs.notify.create({ title: "File Moved", body })?.send()
  hs.timer.doAfter(3, () => notification?.withdraw())
}

/**
 * @param {string} path
 * @param {FileMoveRule[]} rules
 */
const moveFileByFirstMatchingRule = (path, rules) => {
  const filename = path.slice(path.lastIndexOf("/") + 1)
  const rule = rules.find(({ pattern }) => pattern.test(filename))
  if (!rule || !hs.fs.isFile(path)) return

  const wasMoved =
    hs.fs.mkdir(rule.destination) && hs.fs.move(path, findAvailablePath(rule.destination, filename))
  if (wasMoved) notifyMoved(`${filename} → ${rule.destination}`)
  else console.error(`Could not move ${path} to ${rule.destination}: ${hs.fs.lastError?.message}`)
}

/**
 * Moves files that appear in `directory` to the destination of the first rule they match.
 * @param {string} directory
 * @param {FileMoveRule[]} rules
 */
const moveNewFilesByRules = (directory, rules) =>
  hs.fs
    .createPathWatcher(directory)
    .setCallback((paths) => paths.forEach((path) => moveFileByFirstMatchingRule(path, rules)))
    .start()

module.exports = { moveNewFilesByRules }
