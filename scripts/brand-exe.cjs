const fs = require('node:fs')
const path = require('node:path')
const { Data, NtExecutable, NtExecutableResource, Resource } = require('resedit')
const { productName, version } = require('../package.json')

// Generate a separate unsigned application binary. Leave the Electron runtime intact.
module.exports = function brandExe(source, destination) {
  const exe = NtExecutable.from(fs.readFileSync(source), { ignoreCert: true })
  const resources = NtExecutableResource.from(exe)
  const entries = resources.entries
  const group = Resource.IconGroupEntry.fromEntries(entries)[0]
  const info = Resource.VersionInfo.fromEntries(entries)[0]
  if (!group || !info) throw new Error('Electron 缺少图标或版本资源')
  const ico = Data.IconFile.from(fs.readFileSync(path.join(__dirname, '../electron/assets/manta.ico')))
  Resource.IconGroupEntry.replaceIconsForResource(entries, group.id, group.lang, ico.icons.map(icon => icon.data))
  for (const locale of info.getAllLanguagesForStringValues()) {
    info.setFileVersion(version, locale.lang)
    info.setProductVersion(version, locale.lang)
    info.setStringValues(locale, {
      CompanyName: productName, FileDescription: productName, InternalName: productName,
      OriginalFilename: productName + '.exe', ProductName: productName
    })
  }
  info.outputToResourceEntries(entries)
  resources.outputResource(exe)
  fs.writeFileSync(destination, Buffer.from(exe.generate()))
}
