<script setup>
// Red and green encode the horizontal and vertical displacement of one backdrop.
const map = document.createElement('canvas')
map.width = 256
map.height = 128
const ctx = map.getContext('2d')
const pixels = ctx.createImageData(map.width, map.height)
function edge(i, length, width) {
  const t = Math.max(0, 1 - Math.min(i, length-1-i)/width)
  return Math.sign(length/2-i) * t*t*(3-2*t)
}
for (let y=0; y<map.height; y++) {
  for (let x=0; x<map.width; x++) {
    const offset = (y*map.width+x)*4
    const dx = edge(x,map.width,36)
    const dy = edge(y,map.height,26)
    const pull = 118 / Math.max(1, Math.hypot(dx,dy))
    pixels.data[offset] = 128 + dx*pull
    pixels.data[offset+1] = 128 + dy*pull
    pixels.data[offset+3] = 255
  }
}
ctx.putImageData(pixels,0,0)
const lens = map.toDataURL()
</script>

<template>
  <svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true">
    <defs>
      <filter id="glass-edge" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <!-- Stretch the map to the surface, but cap the bend in pixels even on wide toolbars. -->
        <feImage :href="lens" preserveAspectRatio="none" result="rim"/>
        <feDisplacementMap in="SourceGraphic" in2="rim" xChannelSelector="R" yChannelSelector="G" scale="10"/>
      </filter>
    </defs>
  </svg>
</template>
