// Copies the firmware to the keyboard as soon as its bootloader shows up
const FIRMWARE_PATH = `${hs.fs.homeDirectory()}/GIT/glove80-zmk-config/glove80.uf2`
const BOOTLOADER_PRODUCT_NAME = "Glove80 LH Bootloader"
const BOOTLOADER_VOLUME_PATH = "/Volumes/GLV80LHBOOT/"

const copyFirmwareToBootloader = async () => {
  try {
    await hs.task.runAsync("/bin/cp", [FIRMWARE_PATH, BOOTLOADER_VOLUME_PATH])
    hs.notify.show("File copied", "The file was successfully copied to the external drive.")
  } catch (error) {
    console.error(error)
    hs.notify.show("Copy failed", "There was an error copying the file to the external drive.")
  }
}

hs.usb.on("added", ({ productName }) => {
  if (productName !== BOOTLOADER_PRODUCT_NAME) return
  if (!hs.fs.exists(FIRMWARE_PATH)) {
    hs.notify.show("File not found", "The file to be copied was not found.")
    return
  }
  hs.timer.doAfter(3, copyFirmwareToBootloader)
})
