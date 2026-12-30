<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Crosshair, Globe2, Minus, Plus,
  Search, Server, Unplug, Waypoints, X } from 'lucide-vue-next'
import TopologyDots from './TopologyDots.vue'
import { tr } from './i18n.js'
import { formatBytes } from './format.mjs'
import { motion } from './motion.js'

const props = defineProps({
  rows:Array, total:Number, count:Number, size:Number, unavailable:Boolean,
  closing:Boolean, age:Function
})
const emit = defineEmits(['disconnect','confirm'])
const query = defineModel('query')
const index = defineModel('index')
const pages = computed(() => Math.ceil(props.count / props.size))
const scene = ref()
const backdrop = ref()
const search = ref()
const searching = ref(false)
const selected = ref(null)
const hovered = ref(null)
const current = computed(() => props.rows.find(c => c.id === selected.value))
const size = reactive({w:0,h:0})
const positions = reactive(new Map())
const pan = reactive({x:0,y:0})
const zoom = ref(1)
const grabbing = ref(false)
let drag

// Assign free places on two rings. A poll only moves endpoints that actually changed.
function place(slot) {
  const outer = slot >= 8
  const angle = outer ? ((slot - 8) * 7 + .5) * Math.PI / 8 : [6,1,3,0,4,2,5,7][slot] * Math.PI / 4
  return {slot, x:Math.cos(angle)*(outer ? 430 : 240), y:Math.sin(angle)*(outer ? 292 : 158)}
}
function syncPositions(ids) {
  for (const id of positions.keys()) if (!ids.includes(id)) positions.delete(id)
  const used = new Set(Array.from(positions.values(), p=>p.slot))
  let slot = 0
  for (const id of ids) {
    if (positions.has(id)) continue
    while (used.has(slot)) slot++
    positions.set(id, place(slot++))
  }
  if (!ids.includes(selected.value)) selected.value = null
  if (!ids.includes(hovered.value)) hovered.value = null
}
watch(() => props.rows.map(c=>c.id), syncPositions, {immediate:true})
// The core reports cumulative bytes. Only animate directions active since the last sample.
const flows = ref(new Map())
watch(() => props.rows, (rows, previous) => {
  if (!motion.value) return
  const last = new Map(previous.map(c=>[c.id,c]))
  const next = new Map()
  for (const c of rows) {
    const before = last.get(c.id)
    if (before) next.set(c.id, {up:c.upload>before.upload, down:c.download>before.download})
  }
  flows.value = next
})
const nodes = computed(() => props.rows.map(c => {
  const {x,y} = positions.get(c.id)
  return {c,x,y, line:'M0 0 Q'+(x*.5-y*.09)+' '+(y*.5+x*.09)+' '+x+' '+y,
    tone:c.network==='TCP' ? 'tcp' : c.network==='UDP' ? 'udp' : 'other'}
}))
const expanded = computed(() => Array.from(positions.values()).some(p=>p.slot>=8))
const space = computed(() => size.w - (current.value && size.w>=570 ? Math.min(332, size.w*.42) : 0))
const center = computed(() => ({x:space.value/2, y:size.h/2-16}))
const fit = computed(() => Math.max(.1, Math.min(1.24, space.value/(expanded.value ? 1020 : 648),
  (size.h-114)/(expanded.value ? 714 : 438))))
// A narrow map can use the spare vertical space without squeezing its labels.
const fitY = computed(() => Math.max(fit.value, Math.min(1.24,fit.value*1.55,(size.h-114)/(expanded.value ? 714 : 438))))
const badge = computed(() => Math.max(fit.value, Math.min(.86,fit.value*1.4)))
const scale = computed(() => zoom.value * fit.value)
const view = computed(() => ({
  transform:'translate('+center.value.x+'px,'+center.value.y+'px) scale('+fit.value+','+fitY.value+')',
  '--badge-x':badge.value/fit.value, '--badge-y':badge.value/fitY.value
}))
let frame, destination
function stopAnimation() {
  cancelAnimationFrame(frame)
  destination = null
}
function animate(next, restore = false) {
  stopAnimation()
  destination = next
  const start = { ...pan, zoom:zoom.value }
  const paths = restore ? Array.from(positions.values(), p=>({p, from:{...p}, to:place(p.slot)})) : []
  const started = performance.now()
  function tick(now) {
    const t = motion.value ? Math.min(1,Math.max(0,(now-started)/(restore ? 360 : 240))) : 1
    const mix = (a,b) => b + (a-b)*(1-t)**3
    pan.x = mix(start.x,next.x)
    pan.y = mix(start.y,next.y)
    zoom.value = mix(start.zoom,next.zoom)
    for (const {p,from,to} of paths) {
      p.x = mix(from.x,to.x)
      p.y = mix(from.y,to.y)
    }
    if (t<1) frame = requestAnimationFrame(tick)
    else destination = null
  }
  tick(started)
}
function reset() {
  animate({x:0,y:0,zoom:1}, true)
}
watch([index,query], () => {
  stopAnimation()
  pan.x = pan.y = 0
  zoom.value = 1
  positions.clear()
  syncPositions(props.rows.map(c=>c.id))
})
function magnify(factor, x=center.value.x, y=center.value.y) {
  if (drag) return
  const base = destination || {...pan,zoom:zoom.value}
  const next = Math.min(4, Math.max(.35,base.zoom*factor))
  const ratio = next / base.zoom
  animate({zoom:next,
    x:base.x + (x - center.value.x - base.x) * (1-ratio),
    y:base.y + (y - center.value.y - base.y) * (1-ratio)})
}
function wheel(event) {
  const box = scene.value.getBoundingClientRect()
  const delta = event.deltaY * (event.deltaMode ? 16 : 1)
  magnify(Math.exp(-Math.max(-180,Math.min(180,delta))*.0018),event.clientX-box.left,event.clientY-box.top)
}
function start(event) {
  if (event.button!==0 || !event.isPrimary) return
  stopAnimation()
  const id = event.target.closest('[data-id]')?.dataset.id
  const target = positions.get(id) || pan
  drag = {id, pointer:event.pointerId, x:event.clientX, y:event.clientY, left:target.x, top:target.y}
  scene.value.setPointerCapture(event.pointerId)
}
function move(event) {
  backdrop.value.inspect(event)
  if (!drag || event.pointerId!==drag.pointer) return
  const dx = event.clientX-drag.x, dy = event.clientY-drag.y
  if (!grabbing.value && Math.hypot(dx,dy)<4) return
  grabbing.value = true
  const target = drag.id ? positions.get(drag.id) : pan
  if (!target) return
  target.x = drag.left + dx / (drag.id ? scale.value : 1)
  target.y = drag.top + dy / (drag.id ? zoom.value*fitY.value : 1)
}
function finish(event) {
  if (!drag || event.pointerId!==drag.pointer) return
  if (event.type==='pointerup' && !grabbing.value) selected.value = drag.id || null
  grabbing.value = false
  hovered.value = null
  drag = null
}
function toggleSearch() {
  searching.value = !searching.value
  if (searching.value) nextTick(()=>search.value.focus())
  else query.value = ''
}
function escape() {
  if (selected.value) selected.value = null
  else if (searching.value) toggleSearch()
}
const observer = new ResizeObserver(([{contentRect}])=>{
  size.w = contentRect.width
  size.h = contentRect.height
})
onMounted(()=>observer.observe(scene.value))
onUnmounted(()=>{ observer.disconnect(); stopAnimation() })
</script>

<template>
  <section class="topology" @keydown.esc="escape">
    <TopologyDots ref="backdrop" :zoom="zoom" :pan-x="pan.x" :pan-y="pan.y"/>
    <svg ref="scene" class="scene" :class="{grabbing}" @pointerleave="backdrop.leave()" :aria-label="tr('连接拓扑图','Connection topology')"
      tabindex="0" @wheel.prevent="wheel" @pointerdown="start" @pointermove="move"
      @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish" @dblclick.self="reset">
      <g v-if="size.w" :transform="'translate('+pan.x+' '+pan.y+')'">
      <g class="world" :style="view">
      <g :transform="'scale('+zoom+')'">
        <TransitionGroup tag="g" name="branch" appear>
          <g v-for="{c,line,tone} in nodes" :key="c.id" :data-id="c.id" class="link" :class="[tone,{muted:hovered && hovered!==c.id,lit:(hovered || selected)===c.id}]"
            @pointerenter="hovered=c.id" @pointerleave="hovered=null">
            <path class="wire" :d="line"/>
            <path v-if="motion && flows.get(c.id)?.up" class="particle upload" :d="line" pathLength="100"/>
            <path v-if="motion && flows.get(c.id)?.down" class="particle download" :d="line" pathLength="100"/>
            <path class="hit" :d="line"/>
          </g>
        </TransitionGroup>
        <TransitionGroup tag="g" name="endpoint" appear>
          <g v-for="{c,x,y,tone} in nodes" :key="c.id" :data-id="c.id" class="peer" :class="[tone,{muted:hovered && hovered!==c.id,lit:(hovered || selected)===c.id}]"
            :transform="'translate('+x+' '+y+')'" tabindex="0" role="button" :aria-label="c.host+' '+c.port" :aria-pressed="selected===c.id"
            @pointerenter="hovered=c.id" @pointerleave="hovered=null" @keydown.enter="selected=c.id" @keydown.space.prevent="selected=c.id">
            <title>{{ c.host }} · {{ c.process || c.network }}</title>
            <g class="badge-content">
              <rect x="-66" y="-25" width="132" height="86" fill="transparent"/>
              <rect class="tile" x="-22" y="-22" width="44" height="44" rx="14"/>
              <component :is="c.network==='UDP' ? Server : Globe2" x="-11" y="-11" :size="22"/>
              <circle cx="18" cy="-17" r="4.5" fill="currentColor" stroke="var(--surface)" stroke-width="2"/>
              <text y="39">{{ c.host.length>17 ? c.host.slice(0,15)+'…' : c.host }}</text>
              <text y="55" class="protocol">{{ [c.network || c.type,c.port].filter(Boolean).join(' · ') }}</text>
            </g>
          </g>
        </TransitionGroup>
        <g class="hub">
          <foreignObject x="-29" y="-29" width="58" height="58" overflow="visible">
            <div class="hub-glass floating-glass"><span class="manta-mark"/></div>
          </foreignObject>
          <text y="48">Manta</text>
        </g>
      </g>
      </g>
      </g>
    </svg>
    <div class="caption">
      <h3><Waypoints :size="17"/>{{ tr('连接拓扑','Connection map') }} <small>{{ count }}{{ query ? ' / '+total : '' }}</small></h3>
      <span v-if="unavailable" role="status">{{ tr('读取失败，正在重试…') }}</span>
      <span v-else class="legend"><b class="tcp"/> TCP <b class="udp"/> UDP</span>
    </div>
    <div v-if="!count && !unavailable" class="empty-map floating-glass" :class="{vacant:!total}" role="status">
      {{ total ? tr('没有匹配的连接') : tr('暂无节点') }}
    </div>
    <Transition name="slide">
      <section v-if="current" class="inspector frost" role="dialog" :aria-label="tr('连接详情','Connection details')">
        <div class="identity-row">
          <Globe2 :size="22"/><strong class="copyable">{{ current.host }}</strong>
          <button class="icon-btn" :aria-label="tr('关闭详情','Close details')" @click="selected=null"><X :size="16"/></button>
        </div>
        <div class="amounts">
          <div><small><ArrowDown :size="14"/>{{ tr('累计下载') }}</small>{{ formatBytes(current.download) }}</div>
          <div><small><ArrowUp :size="14"/>{{ tr('累计上传') }}</small>{{ formatBytes(current.upload) }}</div>
        </div>
        <dl>
          <dt>{{ tr('端口','Port') }}</dt><dd>{{ current.port || '—' }}</dd>
          <dt>{{ tr('协议') }}</dt><dd>{{ [current.network,current.type].filter(Boolean).join(' · ') || '—' }}</dd>
          <dt>{{ tr('进程') }}</dt><dd>{{ current.process || '—' }}</dd>
          <dt>{{ tr('规则','Rule') }}</dt><dd>{{ current.rule || '—' }}</dd>
          <dt>{{ tr('连接时长','Duration') }}</dt><dd>{{ age(current.start) }}</dd>
        </dl>
        <button class="primary" :disabled="closing || unavailable" @click="emit('disconnect',current.id)"><Unplug :size="15"/>{{ tr('断开连接') }}</button>
      </section>
    </Transition>
    <div class="tools">
      <label v-if="searching" class="find frost"><Search :size="15"/>
        <input ref="search" v-model="query" type="search" :aria-label="tr('搜索连接','Search connections')" :placeholder="tr('搜索地址、进程或协议')"/>
        <button class="icon-btn" :aria-label="tr('关闭搜索','Close search')" @click="toggleSearch"><X :size="14"/></button>
      </label>
      <div class="tool-bubble floating-glass">
        <template v-if="pages>1">
          <button :aria-label="tr('上一页')" :disabled="!index" @click="index--"><ChevronLeft :size="16"/></button>
          {{ index+1 }}/{{ pages }}
          <button :aria-label="tr('下一页')" :disabled="index+1>=pages" @click="index++"><ChevronRight :size="16"/></button>
          <span/>
        </template>
        <button :aria-pressed="searching" :title="tr('搜索连接','Search connections')" :aria-label="tr('搜索连接','Search connections')" @click="toggleSearch"><Search :size="16"/></button>
        <button :disabled="!total || closing || unavailable" :aria-label="tr('断开全部')" :title="tr('断开全部')" @click="emit('confirm')"><Unplug :size="16"/></button>
        <span/>
        <button :disabled="zoom<=.35" :aria-label="tr('缩小','Zoom out')" :title="tr('缩小','Zoom out')" @click="magnify(.8)"><Minus :size="16"/></button>
        <output>{{ Math.round(zoom*100) }}%</output>
        <button :disabled="zoom>=4" :aria-label="tr('放大','Zoom in')" :title="tr('放大','Zoom in')" @click="magnify(1.25)"><Plus :size="16"/></button>
        <button :aria-label="tr('恢复布局','Reset layout')" :title="tr('恢复布局','Reset layout')" @click="reset"><Crosshair :size="17"/></button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.topology { position:relative; flex:1; min-height:0; overflow:hidden; background:var(--surface) }
.scene { position:absolute; inset:0; width:100%; height:100%; touch-action:none; cursor:grab; outline:none }
.hub-glass { display:grid; place-items:center; width:100%; height:100%; border-radius:17px }
.hub-glass .manta-mark { width:38px; height:38px; background-color:var(--ink) }
.scene.grabbing,.grabbing * { cursor:grabbing }
.world { transition:transform .26s cubic-bezier(.2,.8,.3,1) }
.tcp { color:light-dark(#078762,#43d9a9) }
.udp { color:light-dark(#267be4,#61acff) }
.other { color:var(--muted) }
.peer,.link { transition:opacity .22s,filter .22s; cursor:pointer }
.peer { outline:none }
.link { fill:none }
.wire { stroke:currentColor; stroke-width:1.6; opacity:.76; transition:stroke-width .2s }
.udp .wire { stroke-dasharray:5 5 }
.lit .wire { opacity:1; stroke-width:3 }
.particle {
  pointer-events:none; stroke:color-mix(in srgb,currentColor 72%,light-dark(black,white));
  stroke-width:5; stroke-linecap:round; stroke-dasharray:.01 99.99;
  animation:transmit 1s linear infinite;
}
.particle.download { animation-direction:reverse; animation-delay:-.35s }
@keyframes transmit { from { stroke-dashoffset:0 } to { stroke-dashoffset:-100 } }
.hit { stroke:transparent; stroke-width:16 }
.muted { opacity:.25; filter:grayscale(1) }
.tile { fill:light-dark(#fff,#303030); stroke:light-dark(#dfe4ea,#444444); stroke-width:1; transition:stroke .18s }
.peer svg { color:var(--secondary) }
.lit .tile,.peer:focus-visible .tile { stroke:currentColor; stroke-width:2 }
.lit svg { color:inherit }
.scene text { fill:var(--ink); text-anchor:middle; font-size:12px; font-weight:600; paint-order:stroke; stroke:var(--surface); stroke-width:4; stroke-linejoin:round }
.scene .protocol { fill:currentColor; font-size:11px; font-weight:500 }
.hub text { font-size:14px }
.branch-enter-active,.branch-leave-active { transition:opacity .3s,transform .32s }
.branch-enter-from,.branch-leave-to { transform:scale(.05); opacity:0 }
.endpoint-enter-from,.endpoint-leave-to { opacity:0 }
.badge-content,.hub { transform:scale(var(--badge-x),var(--badge-y)); transition:transform .26s cubic-bezier(.2,.8,.3,1),scale .22s }
.endpoint-enter-from .badge-content,.endpoint-leave-to .badge-content { scale:.55 }
.endpoint-leave-active,.branch-leave-active { pointer-events:none }
.caption { position:absolute; left:24px; top:21px; pointer-events:none }
h3,.legend,.identity-row,.amounts small,.tool-bubble,.find { display:flex; align-items:center; gap:8px }
h3 { font-size:16px }
small,.caption span,.empty-map,dt { color:var(--muted); font-weight:400; font-size:12px }
.caption span { margin-top:8px }
.legend b { width:19px; border-top:2px solid }
.legend .udp { border-top-style:dashed; margin-left:5px }
.empty-map {
  position:absolute; bottom:var(--dock-inset); left:50%; transform:translateX(-50%); white-space:nowrap;
  border-radius:14px; padding:0 14px; height:var(--dock-size); display:flex; align-items:center; font-weight:500;
}
.empty-map.vacant {
  color:light-dark(#b82932,#ff9599);
  box-shadow:var(--glass-shadow),0 0 16px #f4455029,inset 0 0 10px #ff515120;
}
.tools { position:absolute; bottom:var(--dock-inset); right:var(--dock-inset); display:grid; justify-items:end; gap:10px; font-size:12px }
.tool-bubble,.find { position:relative; border-radius:17px; padding:6px; gap:3px }
.tool-bubble button { height:32px; width:32px; border-radius:11px }
.tool-bubble button[aria-pressed=true] { background:var(--selected) }
.tool-bubble span { height:17px; width:1px; background:var(--line); margin:0 4px }
output { width:40px; text-align:center; color:var(--secondary) }
.find { padding-left:14px }
.find input { width:188px; height:30px; padding:0 6px; border:0; background:none; color:var(--ink) }
.inspector { position:absolute; width:min(300px,100% - 32px); top:16px; right:16px; max-height:calc(100% - 92px);
  padding:18px; border-radius:22px; overflow:auto; font-size:13px }
.identity-row { gap:10px }
.identity-row strong { flex:1; font-size:16px; overflow-wrap:anywhere }
.amounts { display:grid; grid-template-columns:1fr 1fr; margin:20px 0; font-size:17px; font-weight:600 }
.amounts small { margin-bottom:5px; gap:4px }
.amounts div:first-child svg { color:var(--traffic-down) }
.amounts div:last-child svg { color:var(--traffic-up) }
dl { display:grid; grid-template-columns:auto 1fr; gap:10px 15px; padding-top:15px; border-top:1px solid var(--line); margin:0 0 18px }
dd { margin:0; user-select:text; text-align:right; overflow-wrap:anywhere }
.primary { width:100% }
.slide-enter-active,.slide-leave-active { transition:opacity .2s,transform .26s cubic-bezier(.2,.8,.3,1) }
.slide-enter-from,.slide-leave-to { transform:translateX(30px); opacity:0 }
@container (min-width:570px) and (max-width:790px) {
  .inspector { width:calc(42% - 22px); padding:15px }
  .amounts { font-size:14px }
}
@container (max-width:640px) {
  .empty-map { bottom:calc(var(--dock-inset) + 56px) }
}
@container (max-width:550px) {
  .tool-bubble button { width:27px }
  .tool-bubble { gap:1px }
  .caption { left:15px; top:14px }
}
</style>
