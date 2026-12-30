<script setup>
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { idleDots, theme } from './appearance.js'
import { formatBytes } from './format.mjs'
import { language, tr } from './i18n.js'
import { motion, simpleMode } from './motion.js'
import { nearestSample, trafficColumns, trafficLevels } from './trafficDots.mjs'

const props = defineProps({ stats:Object, minutes:Number, noTooltip:Boolean })
const canvas = ref()
const field = ref()
const size = shallowRef({width:0, height:0})
const duration = computed(() => (props.minutes || 1) * 60000)
const count = computed(() => {
  const {width, height} = size.value
  return Math.max(1, Math.round(width / (height < 30 ? 3.5 : height < 110 ? 5.8 : 8.5)))
})
const data = computed(() => trafficColumns(props.stats, duration.value, count.value))
const pointer = shallowRef(null)
const hover = shallowRef(null)
const ago = computed(() => {
  const seconds = Math.max(0, Math.round((props.stats.time - hover.value.time) / 1000))
  if (!seconds) return tr('现在')
  const m = Math.floor(seconds / 60), s = seconds % 60
  if (language.value === 'en') return (m ? m + 'm ' : '') + s + 's ago'
  return (m ? m + ' 分 ' : '') + s + ' 秒前'
})

let frame, visible = false, received = performance.now()
let lens = 0, cx = 0, cy = 0
const scheme = matchMedia('(prefers-color-scheme: dark)')
function requestDraw() {
  if (visible && !frame) frame = requestAnimationFrame(draw)
}
function updateHover(elapsed) {
  if (props.noTooltip) return
  const {samples,step} = data.value
  hover.value = pointer.value && samples.length && !props.stats.unavailable
    ? nearestSample(samples, props.stats.time + elapsed - (1 - cx / size.value.width) * duration.value, step) : null
}
function inspect(event) {
  if (event.buttons) return leave()
  const {clientX:x, clientY:y} = event
  const bounds = field.value.getBoundingClientRect()
  cx = x - bounds.left
  cy = y - bounds.top
  pointer.value = {left:Math.max(110, Math.min(innerWidth - 110, x)) + 'px',
    top:(y < 86 ? y + 24 : y - 80) + 'px'}
  if (simpleMode.value) return updateHover(0)
  requestDraw()
}
function leave() {
  if (!pointer.value) return
  pointer.value = hover.value = null
  if (!simpleMode.value) requestDraw()
}
// The canvas extends beyond the grid so the lens can expand the outermost dots.
const bleed = computed(() => size.value.height < 30 ? 5 : size.value.height < 110 ? 11 : 16)
let levels, fromLevels, started
watch(data, (next, previous) => {
  fromLevels = motion.value && next.samples.length && previous?.step === next.step ? levels : null
  started = performance.now()
  if (!fromLevels) levels = trafficLevels(next)
}, {immediate:true, flush:'sync'})
function pathsForGrid(offset, strength) {
  const {width, height} = size.value
  const {step} = data.value
  const pitch = width / count.value
  const rows = Math.max(1, Math.floor(height / pitch / 2))
  const gap = height / (2 * rows + 1)
  const radius = Math.min(gap, pitch) * .35
  const range = Math.min(90, Math.max(24, height * .72))
  const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]
  const showDivider = idleDots.value === 'on'
  const last = (props.stats?.time || 0) / step + offset / pitch
  for (let i = Math.ceil(last) - count.value; i <= Math.floor(last); i++) {
    const x = width - (last - i) * pitch
    const edge = Math.max(0, Math.min(1, x / radius, (width - x) / radius))
    const column = levels.get(i)
    const down = rows * (column?.down || 0)
    const up = rows * (column?.up || 0)
    for (let row = -rows; row <= rows; row++) {
      const y = height / 2 + row * gap
      const level = row < 0 ? down : row > 0 ? up : Math.max(down, up, showDivider && column ? .42 : 0)
      const fill = Math.min(1, Math.max(0, level - Math.max(0, Math.abs(row) - 1)))
      const dx = x - cx, dy = y - cy
      // Bend the lattice outwards with a smooth falloff at the lens boundary.
      const focus = strength * Math.max(0, 1 - (dx*dx + dy*dy) / (range * range)) ** 2
      const px = x + dx * focus * .4, py = y + dy * focus * .4
      const base = edge * Math.max(.55, radius * .38) * (1 + 1.25 * focus)
      const r = edge * radius * Math.sqrt(fill) * (1 + .38 * focus)
      if (r < base) {
        paths[0].moveTo(px + base, py)
        paths[0].arc(px, py, base, 0, Math.PI * 2)
      }
      if (!fill) continue
      const path = paths[row < 0 ? 1 : row > 0 ? 2 : 3]
      path.moveTo(px + r, py)
      path.arc(px, py, r, 0, Math.PI * 2)
    }
  }
  return paths
}

function draw(now) {
  frame = null
  const {width, height} = size.value
  if (!visible || !width || !height) return
  const {samples} = data.value
  if (fromLevels) {
    const t = motion.value ? Math.max(0, Math.min(1, (now - started) / 780)) : 1
    levels = trafficLevels(data.value, fromLevels, t*t*(3-2*t))
    if (t === 1) fromLevels = null
  }
  const live = motion.value && samples.length && !props.stats.unavailable
  const elapsed = live ? Math.min(5500, Math.max(0, now - received)) : 0
  const offset = width * elapsed / duration.value
  const target = pointer.value && !simpleMode.value ? 1 : 0
  lens = motion.value && Math.abs(target - lens) > .01 ? lens + (target - lens) * .24 : target
  updateHover(elapsed)

  const ctx = canvas.value.getContext('2d')
  ctx.clearRect(0, 0, canvas.value.width, canvas.value.height)
  const dark = theme.value === 'dark' || (theme.value === 'system' && scheme.matches)
  const gradient = (edge, start, end) => {
    const paint = ctx.createLinearGradient(0, height / 2, 0, edge)
    paint.addColorStop(0, start)
    paint.addColorStop(1, end)
    return paint
  }
  const colors = dark
    ? ['#b2b2b22e',gradient(0,'#398bff','#73c1ff'),gradient(height,'#24cb95','#81f3c7'),'#46cbdc']
    : ['#52708f36',gradient(0,'#1168d7','#48a8ff'),gradient(height,'#00896a','#33c89b'),'#139aaf']
  const paths = pathsForGrid(offset, lens)
  ctx.save()
  ctx.translate(bleed.value, bleed.value)
  paths.forEach((path, index) => {
    ctx.fillStyle = colors[index]
    ctx.fill(path)
  })
  ctx.restore()
  if (fromLevels || (live && elapsed < 5500) || lens !== target) requestDraw()
}

watch(() => props.stats?.time, () => { received = performance.now() })
watch([data, theme, motion, simpleMode, idleDots], requestDraw)
const resize = new ResizeObserver(([entry]) => {
  const {width, height} = entry.contentRect
  const dpr = window.devicePixelRatio
  size.value = {width, height}
  canvas.value.width = Math.round((width + 2 * bleed.value) * dpr)
  canvas.value.height = Math.round((height + 2 * bleed.value) * dpr)
  canvas.value.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0)
  // Resizing clears the bitmap after the frame callback. Repaint before the browser presents it.
  cancelAnimationFrame(frame)
  draw(performance.now())
})
const visibility = new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting
  if (visible) requestDraw()
  else leave()
})
onMounted(() => {
  resize.observe(field.value, {box:'device-pixel-content-box'})
  visibility.observe(canvas.value)
  scheme.addEventListener('change', requestDraw)
  window.addEventListener('scroll', leave, true)
})
onUnmounted(() => {
  resize.disconnect()
  visibility.disconnect()
  cancelAnimationFrame(frame)
  scheme.removeEventListener('change', requestDraw)
  window.removeEventListener('scroll', leave, true)
})
</script>

<template>
  <span ref="field" class="traffic-dots" role="img" title="" :style="{'--bleed':bleed+'px'}">
    <canvas ref="canvas" @pointermove="inspect" @pointerleave="leave" @pointercancel="leave" />
    <Teleport to="body">
      <span v-if="pointer && hover && stats && !stats.unavailable" class="traffic-tip frost" :style="pointer">
        <span>{{ ago }}<template v-if="minutes"> · {{ new Date(hover.time).toLocaleTimeString(language) }}</template></span>
        <span class="rate-down">↓ {{ formatBytes(hover.down) }}/s</span>
        <span class="rate-up">↑ {{ formatBytes(hover.up) }}/s</span>
      </span>
    </Teleport>
  </span>
</template>

<style scoped>
.traffic-dots { position:relative; display:block; width:100%; height:100% }
canvas { position:absolute; inset:calc(-1 * var(--bleed)); width:calc(100% + 2 * var(--bleed)); height:calc(100% + 2 * var(--bleed)) }
.traffic-tip {
  position:fixed; z-index:12; transform:translateX(-50%); pointer-events:none;
  display:grid; grid-template-columns:auto auto; gap:2px 10px; padding:7px 11px;
  font-size:12px; white-space:nowrap; font-variant-numeric:tabular-nums; border-radius:12px;
}
.traffic-tip > :first-child { grid-column:1/-1; color:var(--secondary) }
.rate-down { color:var(--traffic-down) }
.rate-up { color:var(--traffic-up) }
</style>
