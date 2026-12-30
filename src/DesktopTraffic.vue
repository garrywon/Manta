<script setup>
import { computed, nextTick, ref, shallowRef } from 'vue'
import { ArrowDown, ArrowUp, Check, Cpu, Globe2, Gauge } from 'lucide-vue-next'
import { theme, glow, glowRadius, idleDots } from './appearance.js'
import { language, tr } from './i18n.js'
import { animations, simpleMode } from './motion.js'
import { formatBytes } from './format.mjs'
import { displayNodeName, identify } from './regions.mjs'
import { flag } from './flags.js'
import ProxySwitch from './ProxySwitch.vue'
import TrafficDots from './TrafficDots.vue'
import LatencyTag from './LatencyTag.vue'

const view = shallowRef(null)
const open = ref(false)
const picker = location.search==='?desktop-nodes'
const closing = ref(false)
const list = ref(null)
const {action, ready} = window.trafficWidget
ready((data,expanded)=>{
  const initial = !view.value
  theme.value = data.theme
  language.value = data.language
  if (!picker) idleDots.value = data.idleDots
  glow.value = data.glow
  glowRadius.value = data.radius
  animations.value = data.animations
  simpleMode.value = data.simple
  open.value = expanded
  view.value = data
  if (picker && initial) nextTick(()=>{
    const current = list.value.querySelector('[aria-current=true]') || list.value.querySelector('button')
    current?.focus({preventScroll:true})
    current?.scrollIntoView({block:'center'})
  })
},value=>{ closing.value=value })
const kind = computed(()=>{
  const {tun,system,running} = view.value.proxy
  return tun ? 'tun' : system ? 'system' : running ? 'local' : view.value.method
})
function toggleProxy(command, value) {
  action('power',{kind:kind.value,on:command==='tun' ? value : command==='enable'})
}
function stepOption(event, delta) {
  const row = delta>0 ? event.target.nextElementSibling : event.target.previousElementSibling
  row?.focus()
}
const icon = computed(()=>view.value.name && flag(identify(view.value.name)?.code))
const node = computed(()=>view.value.name ? displayNodeName(view.value.name) :
  view.value.automatic && view.value.proxy.running ? tr('正在选择节点…') : tr('未选择节点','No node selected'))
const readings = computed(()=>{
  const stats = view.value.stats
  return [['up',ArrowUp,tr('上传')],['down',ArrowDown,tr('下载')],['memory',Cpu,tr('内核内存')]].map(([key,icon,label])=>{
    const value = !stats || stats.paused || stats.unavailable ? null : stats[key]
    const [number,unit] = value == null ? ['—',''] : formatBytes(value).split(' ')
    return {key,icon,label,number,unit:unit && key!=='memory' ? unit+'/s' : unit}
  })
})

let drag
function start(event) {
  if (event.button!==0 || !event.isPrimary || event.target.closest('button')) return
  event.currentTarget.setPointerCapture(event.pointerId)
  drag = {id:event.pointerId, x:event.screenX, y:event.screenY}
  action('start')
}
function move(event) {
  if (drag?.id!==event.pointerId) return
  if (!drag.moved && Math.hypot(event.screenX-drag.x,event.screenY-drag.y)<4) return
  drag.moved = true
  action('move')
}
function finish(event) {
  if (drag?.id!==event.pointerId) return
  action('end')
  if (!drag.moved && event.type==='pointerup') action('toggle')
  drag=null
}
</script>

<template>
  <section v-if="picker && view" class="choices desktop-glass frost"
    :aria-label="tr('切换节点','Switch node')" @keydown.esc="action('dismiss')"
    @keydown.up.prevent="stepOption($event,-1)" @keydown.down.prevent="stepOption($event,1)">
    <div ref="list" class="picker-scroll">
      <button v-for="item in view.choices" :key="item.id" :aria-current="item.selected"
        :title="item.name" @click="action('select',item.id)">
        <img v-if="flag(item.code)" :src="flag(item.code)" alt="" draggable="false"/><Globe2 v-else :size="16"/>
        <span class="option-name">{{ item.name }}</span>
        <LatencyTag :ms="item.delay"/>
        <Check v-if="item.selected" :size="14"/>
      </button>
    </div>
  </section>
  <section v-else-if="view" class="pet desktop-glass frost" :class="{open,closing}" :aria-label="tr('桌面悬浮窗','Desktop widget')"
    @pointerdown="start" @pointermove="move" @pointerup="finish" @lostpointercapture="finish"
    @contextmenu.prevent="action('menu')" @keydown.esc="open && action('toggle')">
    <div class="dots" role="button" tabindex="0" :aria-expanded="open"
      :aria-label="open ? tr('收起实时流量') : tr('展开实时流量')"
      @keydown.enter.prevent="action('toggle')" @keydown.space.prevent="action('toggle')">
      <TrafficDots :stats="view.stats" no-tooltip/>
    </div>
    <Transition name="details">
    <div v-if="open" class="pet-info">
      <div class="readings">
        <span v-for="r in readings" :key="r.key" :class="'rate-'+r.key" :title="r.label">
          <component :is="r.icon" :size="13"/><b>{{ r.number }}</b><small>{{ r.unit }}</small>
        </span>
      </div>
      <div class="route">
        <button class="node" :disabled="!view.canChoose" :aria-expanded="view.choosing"
          :title="view.canChoose ? tr('切换节点','Switch node') : node" @click="action('choices')">
          <img v-if="icon" :src="icon" alt="" draggable="false"/><Globe2 v-else :size="16"/>
          <strong>{{ node }}</strong>
        </button>
        <button class="latency" :disabled="!view.canTest || view.switching" @click="action('measure')"
          :title="view.canTest ? tr('测试当前节点延迟') : ''">
          <template v-if="view.testing">{{ tr('测速中') }}</template>
          <LatencyTag v-else-if="view.delay!==undefined" :ms="view.delay"/>
          <template v-else-if="view.canTest"><Gauge :size="14"/>{{ tr('测速') }}</template>
          <template v-else>—</template>
        </button>
        <ProxySwitch :kind="kind" :state="view.proxy" :loading="view.switching"
          :disabled="view.switching || view.busy" @command="toggleProxy"/>
      </div>
    </div>
    </Transition>
  </section>
</template>

<style scoped>
.desktop-glass {
  /* Paint through the native clip, including antialiased pixels at the rim. */
  width:100%; height:100%; overflow:hidden; border-radius:0;
  background:light-dark(#fafafa99,#101010a8);
  backdrop-filter:none; box-shadow:none;
}
.pet {
  animation:appear .24s ease-out both;
  padding:10px 8px; cursor:grab; touch-action:none;
  display:flex; flex-direction:column; font-variant-numeric:tabular-nums;
  --ease:cubic-bezier(.22,.8,.24,1);
  transition:padding .28s var(--ease);
}
.pet.closing { animation:appear .19s ease-in reverse both; pointer-events:none }
@keyframes appear { from { opacity:0 } to { opacity:1 } }
.pet:active { cursor:grabbing }
.pet.open { padding:12px 14px 8px }
.dots { flex:none; height:clamp(28px,calc(27.45vh + 26.4px),72px); padding-inline:2px; cursor:pointer }
.pet-info { flex:none; width:244px; align-self:center }
.details-enter-active { transition:opacity .15s .1s,transform .2s .08s var(--ease) }
.details-leave-active { transition:opacity .09s,transform .1s; pointer-events:none }
.details-enter-from,.details-leave-to { opacity:0; transform:translateY(-6px) scale(.86) }
.readings,.route { display:flex; align-items:center }
.readings { justify-content:space-between; gap:4px; height:36px }
.readings span { display:flex; align-items:baseline; gap:2px; white-space:nowrap }
.readings svg { align-self:center }
.readings b { font-size:12px; font-weight:600 }
small { font-size:9px; color:var(--secondary) }
.rate-up { color:var(--traffic-up) }
.rate-down { color:var(--traffic-down) }
.route { height:38px; padding-top:6px; border-top:1px solid light-dark(#00000016,#ffffff20); gap:4px; --button-inset:6px }
.route img { width:18px; border-radius:3px }
.route strong { min-width:0; flex:1; font-size:13px; font-weight:550; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.node,.latency { height:28px; padding-inline:var(--button-inset) }
.latency { flex:none; color:var(--secondary); font-size:12px; gap:4px }
.latency:disabled { opacity:1; cursor:default }
.node { flex:1; min-width:0; margin-inline-start:calc(-1 * var(--button-inset)); text-align:left }
.node:disabled { opacity:1; cursor:default; color:inherit }
.node svg,.choices svg { flex:none }
.choices { padding:6px }
.picker-scroll { max-height:100% }
.choices button { width:100%; height:36px; padding:0 10px; gap:9px; color:var(--secondary); font-size:13px }
.choices img { width:20px; height:15px; border-radius:3px }
.option-name { flex:1; min-width:0; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.choices button[aria-current=true] { color:var(--ink); background:var(--hover); font-weight:550 }
.choices button[aria-current=true] svg:last-child { color:var(--green) }
.choices button:is(:hover,:focus-visible) { background:var(--selected); color:var(--ink); outline:0 }
</style>
