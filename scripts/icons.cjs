const fs = require('node:fs')
const path = require('node:path')
const { Resvg } = require('@resvg/resvg-js')
const { Data } = require('resedit')

const assets = path.join(__dirname, '..', 'electron', 'assets')
const source = name => fs.readFileSync(path.join(assets, name + '.svg'))
const manta = source('manta')
// Keep the original outline and tail. Cut the chevron out of the filled wings
// so the mark works against both light and dark taskbars.
const outline = manta.toString().replaceAll('\r\n','\n')
// Desktop shortcuts need contrast on any wallpaper. Keep the transparent
// outline for the tray and the in-app masks.
const desktop = outline.replace('<g fill="none"', `<defs>
    <linearGradient id="surface" x1="0" y1="0" x2="0.35" y2="1">
      <stop stop-color="#484848"/>
      <stop offset="1" stop-color="#191919"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="62" height="62" rx="15" fill="url(#surface)" stroke="#626262" stroke-width="0.75"/>
  <g transform="translate(6.4 6) scale(.8)" fill="none"`)

const chevron = outline.match(/<path id="chevron"[^>]+\/>/)[0]
const filled = outline.replace('    '+chevron+'\n','').replace('<g fill="none"', `<defs>
    <mask id="cutout">
      <rect width="64" height="64" fill="white"/>
      <g fill="none" stroke="black" stroke-width="5" stroke-linecap="round">${chevron}</g>
    </mask>
  </defs>
  <g mask="url(#cutout)" fill="#ffffff"`)
const colorize = color => filled.replaceAll('#ffffff',color)
const active = colorize('#3989ff')

function render(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
}

function writeIcon(name, sizes, svg) {
  const ico = new Data.IconFile()
  for (const size of sizes) {
    // Keep the inset desktop mark legible at small shell icon sizes.
    const art = name === 'manta' && size <= 24
      ? svg.replace('stroke-width="4.8"', 'stroke-width="6"') : svg
    const png = render(art, size)
    ico.icons.push({ data: new Data.RawIconItem(png, size, size, 32), planes: 1 })
  }
  fs.writeFileSync(path.join(assets, name + '.ico'), Buffer.from(ico.generate()))
}

const sizes = [16, 20, 24, 28, 32, 40, 48, 64, 96, 128, 256]
writeIcon('manta', sizes, desktop)
writeIcon('tray', sizes.slice(0, 8), manta)
for (const [suffix, svg] of [['-active', active], ['-system', active], ['-tun', colorize('#d367e7')]]) {
  writeIcon('manta' + suffix, sizes, svg)
  writeIcon('tray' + suffix, sizes.slice(0, 8), svg)
}
fs.writeFileSync(path.join(assets, 'tray.svg'), manta)
fs.writeFileSync(path.join(assets, 'manta-active.svg'), active)
fs.writeFileSync(path.join(assets, 'manta.png'), render(desktop, 256))
