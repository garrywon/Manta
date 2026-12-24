<script setup>
import { computed, ref, watchPostEffect } from 'vue'
import { motion } from './motion.js'

// Each lane is a cubic curve with uniformly spaced x coordinates.
const lanes = [
  [7, 14, 2, 9], [11, 2, 24, 15], [15, 28, 5, 12],
  [20, 10, 31, 25], [24, 36, 12, 19], [28, 17, 41, 30],
  [33, 44, 18, 34], [37, 26, 46, 41], [41, 48, 29, 38]
]
const props = defineProps({ compact:Boolean, rate:Number })
// Interleave positions so each newly visible packet fills a gap in the lane.
const offsets = [0,.5,.2,.7,.4,.9,.1,.6,.3,.8]
const count = computed(()=>props.compact ? 5 : offsets.length)
const width = computed(()=>props.compact ? 280 : 800)
// Keep small transfers visible and cap the effect at 64 MiB/s.
const target = computed(()=>Number.isFinite(props.rate)
  ? Math.min(1, Math.log1p(Math.max(0,props.rate)/8192) / Math.log1p(8192)) : 0)
const field = ref()
let intensity = 0
let travel = 0
watchPostEffect(cleanup => {
  if (!field.value || !motion.value) return
  const span = width.value
  const perLane = count.value
  const dots = Array.from(field.value.querySelectorAll('.packet'), (dot,i)=>{
    const lane = Math.floor(i / perLane)
    const index = i % perLane
    return {
      dot, curve:lanes[lane], offset:offsets[index] + lane*.382,
      duration:4400 + (lane * 1379) % 3000,
      rank:index + (lane*5 % lanes.length)/lanes.length,
      opacity:null
    }
  })
  let frame, last = performance.now()
  function draw(now) {
    const dt = Math.min(100,Math.max(0,now-last))
    last = now
    const tau = target.value > intensity ? 480 : 850
    intensity += (target.value-intensity) * (1-Math.exp(-dt/tau))
    // Integrate velocity so a new traffic sample never resets packet positions.
    travel += dt * (.85 + 3.1*intensity)
    const density = perLane * (.32 + .68*intensity)
    for (const packet of dots) {
      const {dot,curve:[a,b,c,d],rank,offset,duration} = packet
      const opacity = Math.min(1,Math.max(0,density+.5-rank))
      if (packet.opacity !== opacity) {
        dot.setAttribute('opacity',opacity)
        packet.opacity = opacity
      }
      if (!opacity) continue
      const t = (offset + travel/duration) % 1
      const u = 1 - t
      const y = a*u**3 + 3*b*u*u*t + 3*c*u*t*t + d*t**3
      const slope = 3*((b-a)*u*u + 2*(c-b)*u*t + (d-c)*t*t) / span
      dot.setAttribute('transform', 'translate(' + t*span + ' ' + y + ') rotate(' + Math.atan(slope)*180/Math.PI + ')')
    }
    frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)
  cleanup(() => cancelAnimationFrame(frame))
})
</script>

<template>
  <svg ref="field" class="data-stream" :class="{compact}" :viewBox="`0 0 ${width} 48`" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="packet-tail">
        <stop stop-color="currentColor" stop-opacity="0"/>
        <stop offset=".55" stop-color="currentColor" stop-opacity=".14"/>
        <stop offset=".88" stop-color="currentColor" stop-opacity=".4"/>
        <stop offset=".97" stop-color="currentColor" stop-opacity=".85"/>
        <stop offset="1" stop-color="currentColor" stop-opacity=".85"/>
      </linearGradient>
    </defs>
    <g v-for="([a,b,c,d],i) in lanes" :key="i">
      <path :d="`M0 ${a} C${width/3} ${b} ${width*2/3} ${c} ${width} ${d}`" fill="none" stroke="currentColor" stroke-width="1" opacity=".11"/>
      <rect v-for="j in (motion ? count : 0)" :key="j" class="packet" fill="url(#packet-tail)" opacity="0"
        :x="-(29 + j*3)" :width="29 + j*3" :y="j%2 ? -1 : -.75" :height="j%2 ? 2 : 1.5"/>
    </g>
  </svg>
</template>

<style scoped>
.data-stream {
  display:block; width:100%; height:48px; pointer-events:none;
  color:light-dark(#4b7aa7,#95bee6);
  mask-image:linear-gradient(90deg,transparent,black 9%,black 91%,transparent);
}
.data-stream.compact { height:36px }
</style>
