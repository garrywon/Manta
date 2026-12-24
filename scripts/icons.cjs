const fs = require('node:fs')
const path = require('node:path')
const { Resvg } = require('@resvg/resvg-js')
const { Data } = require('resedit')

const assets = path.join(__dirname, '..', 'electron', 'assets')
const source = name => fs.readFileSync(path.join(assets, name + '.svg'))
const manta = source('manta')
const colorize = color => manta.toString().replace('stroke="#ffffff"', 'stroke="' + color + '"')
const active = colorize('#8495b7')

function render(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
}

function writeIcon(name, sizes, svg) {
  const ico = new Data.IconFile()
  for (const size of sizes) {
    const png = render(svg, size)
    ico.icons.push({ data: new Data.RawIconItem(png, size, size, 32), planes: 1 })
  }
  fs.writeFileSync(path.join(assets, name + '.ico'), Buffer.from(ico.generate()))
}

const sizes = [16, 20, 24, 28, 32, 40, 48, 64, 96, 128, 256]
for (const [suffix, svg] of [['', manta], ['-active', active], ['-system', colorize('#3989ff')], ['-tun', colorize('#d367e7')]]) {
  writeIcon('manta' + suffix, sizes, svg)
  writeIcon('tray' + suffix, sizes.slice(0, 8), svg)
}
fs.writeFileSync(path.join(assets, 'tray.svg'), manta)
fs.writeFileSync(path.join(assets, 'manta-active.svg'), active)
fs.writeFileSync(path.join(assets, 'manta.png'), render(manta, 256))
