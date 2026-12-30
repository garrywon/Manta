<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { theme } from './appearance.js'
import { motion, simpleMode } from './motion.js'

const props = defineProps({zoom:Number, panX:Number, panY:Number})
const canvas = ref()
const scheme = matchMedia('(prefers-color-scheme: dark)')
let frame, width, height, x = 0, y = 0, target = 0, lens = 0
function schedule() {
  if (!frame) frame = requestAnimationFrame(draw)
}
function inspect(event) {
  if (simpleMode.value) return
  const box = canvas.value.getBoundingClientRect()
  x = event.clientX - box.left
  y = event.clientY - box.top
  target = 1
  schedule()
}
function leave() {
  if (!target) return
  target = 0
  schedule()
}
defineExpose({inspect, leave})

// Each doubling subdivides the same lattice. Fade in the intermediate
// rows and columns before they take over as the next base grid.
function draw() {
  frame = null
  if (!width || !height) return
  lens = motion.value && Math.abs(target-lens) > .01 ? lens + (target-lens)*.24 : target
  const ctx = canvas.value.getContext('2d')
  ctx.clearRect(0,0,width,height)
  ctx.fillStyle = getComputedStyle(canvas.value).color
  const phase = props.zoom / 2 ** Math.floor(Math.log2(props.zoom))
  const step = 7 * phase
  const t = Math.max(0,Math.min(1,(phase-1.35)/.6))
  const blend = t*t*(3-2*t)
  const left = (width/2 + props.panX) % (2*step)
  const top = (height/2 - 16 + props.panY) % (2*step)
  function lattice(offsetX,offsetY) {
    for (let i=left+offsetX-2*step; i<width; i+=2*step) {
      for (let j=top+offsetY-2*step; j<height; j+=2*step) {
        const dx = i-x, dy = j-y
        const focus = lens && lens * Math.max(0,1-(dx*dx+dy*dy)/10000)**2
        const px = i + dx*focus*.4, py = j + dy*focus*.4
        const r = Math.min(1.25+1.65*focus,px,width-px,py,height-py)
        if (r<=0) continue
        ctx.moveTo(px+r,py)
        ctx.arc(px,py,r,0,Math.PI*2)
      }
    }
  }
  ctx.beginPath()
  lattice(0,0)
  ctx.fill()
  if (blend) {
    ctx.globalAlpha = blend
    ctx.beginPath()
    lattice(step,0)
    lattice(0,step)
    lattice(step,step)
    ctx.fill()
    ctx.globalAlpha = 1
  }
  if (lens !== target) schedule()
}
const resize = new ResizeObserver(([entry])=>{
  width = entry.contentRect.width
  height = entry.contentRect.height
  const dpr = window.devicePixelRatio
  canvas.value.width = Math.round(width*dpr)
  canvas.value.height = Math.round(height*dpr)
  canvas.value.getContext('2d').setTransform(dpr,0,0,dpr,0,0)
  cancelAnimationFrame(frame)
  draw()
})
watch([theme,motion,()=>props.zoom,()=>props.panX,()=>props.panY],schedule)
onMounted(()=>{
  resize.observe(canvas.value,{box:'device-pixel-content-box'})
  scheme.addEventListener('change',schedule)
})
onUnmounted(()=>{
  resize.disconnect()
  scheme.removeEventListener('change',schedule)
  cancelAnimationFrame(frame)
})
</script>

<template>
  <canvas ref="canvas" aria-hidden="true"/>
</template>

<style scoped>
canvas { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; color:light-dark(#49658b33,#c6c6c62e) }
</style>
