<script setup>
import { tr } from './i18n.js'
import { computed, ref } from 'vue'
import { Activity, ArrowDown, ArrowUp, Cpu } from 'lucide-vue-next'
import TrafficDots from './TrafficDots.vue'
import { formatBytes } from './format.mjs'

const props = defineProps({ stats:Object, compact:Boolean, top:Boolean })
const open = ref(props.top || !props.compact)
const rows = computed(() => [
  {key:'up',label:tr('上传'),icon:ArrowUp},
  {key:'down',label:tr('下载'),icon:ArrowDown},
  {key:'memory',label:tr('内核内存'),icon:Cpu}
].slice(0, props.top ? 2 : 3).map(row=>({ ...row, reading:value(row.key) })))
function dragChart(event) {
  if (!props.top || event.button !== 0 || !event.isPrimary) return
  event.preventDefault()
  event.target.setPointerCapture(event.pointerId)
  window.windowControls?.drag?.('start')
}
function moveChart(event) {
  if (props.top && event.target.hasPointerCapture(event.pointerId)) window.windowControls?.drag?.('move')
}
function endDrag() {
  if (props.top) window.windowControls?.drag?.('end')
}
function value(key) {
  if (!props.stats || props.stats.paused || props.stats.unavailable || (key === 'memory' && !props.stats.memory)) return ['—','']
  const [number,unit] = formatBytes(props.stats[key]).split(' ')
  // Keep the three readouts within their columns even at the minimum sidebar width.
  const display = props.top || number.length<=5 ? number : Number(number).toFixed(number>=1000 ? 0 : 1)
  return [display, key === 'memory' ? unit : unit+'/s']
}
</script>

<template>
  <div :class="top ? 'traffic-strip' : ['traffic-dock',{compact,expanded:open}]" @keydown.esc="!top && (open=false)">
    <Transition name="glass">
      <component :is="top ? 'div' : 'button'" v-if="open" :class="top ? 'strip-content' : 'glass-card floating-glass'"
        :aria-label="top ? tr('实时流量') : tr('收起实时流量')" @click="!top && (open=false)"
        :title="!stats || stats.paused ? tr('代理未开启') : stats.unavailable ? tr('正在重试…') : top ? tr('实时流量') : tr('点击收起')">
        <TrafficDots class="chart" :stats="stats" @pointerdown="dragChart" @pointermove="moveChart"
          @lostpointercapture="endDrag" :aria-label="tr('最近 60 秒速率')" />
        <span v-for="row in rows" :key="row.key" class="metric" :class="'rate-'+row.key" :title="row.label" :aria-label="row.label">
          <component :is="row.icon" :size="14" />
          <strong>{{ row.reading[0] }}</strong><small>{{ row.reading[1] }}</small>
        </span>
      </component>
    </Transition>
    <Transition name="pulse">
      <button v-if="!open" class="bubble floating-glass" :aria-label="tr('展开实时流量')" :title="tr('实时流量')" @click="open=true">
        <Activity :size="19" />
      </button>
    </Transition>
  </div>
</template>

<style scoped>
.traffic-dock {
  position:absolute; bottom:0; left:12px; width:calc(var(--side) - 24px); pointer-events:none; z-index:4;
  transition-property:left,bottom,width; transition-duration:.26s; transition-timing-function:cubic-bezier(.25,.8,.25,1);
}
.traffic-dock.compact { width:var(--traffic-width); left:calc(var(--collapsed-width) + var(--dock-gap)); bottom:var(--dock-gap) }
.traffic-strip {
  position:absolute; left:50%; transform:translateX(-50%); width:min(458px,100% - 368px);
  pointer-events:none; font-variant-numeric:tabular-nums; white-space:nowrap;
}
.strip-content {
  display:grid; grid-template-columns:96px minmax(0,1fr) 96px; align-items:center;
  gap:clamp(12px,1.6vw,20px); color:var(--secondary)
}
.strip-content .metric { display:grid; grid-template-columns:auto 1fr 26px; gap:4px; height:18px }
.strip-content .metric strong { margin:0; text-align:right; font-size:12px; font-weight:550 }
.strip-content .metric small { width:auto; text-align:left; font-size:10px }
.strip-content .rate-down { order:2 }
.strip-content .chart { order:1; min-width:0; height:24px; margin:0; pointer-events:auto; -webkit-app-region:no-drag }
@media(max-width:900px) {
  .strip-content { grid-template-columns:81px minmax(0,1fr) 81px }
  .strip-content .metric { gap:2px }
  .strip-content .metric strong { font-size:11px }
  .strip-content .metric svg { width:11px }
}
.glass-card, .bubble {
  pointer-events:auto;
  position:absolute; bottom:0;
}
.bubble { left:0; width:var(--dock-size); height:var(--dock-size); border-radius:14px }
.bubble:hover:enabled { color:var(--secondary) }
.glass-card {
  display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); align-items:center; container-type:inline-size;
  inset-inline:0; width:100%; height:148px; padding:11px 9px 10px; border-radius:17px;
  transform-origin:bottom left; font-variant-numeric:tabular-nums;
}
.glass-card .chart { grid-column:1/-1; width:calc(100% - 6px); margin:0 3px 6px; height:96px }
.glass-card .metric {
  display:grid; grid-template-columns:auto auto auto; align-items:baseline; justify-content:center;
  gap:2px; line-height:1.15; white-space:nowrap;
}
.glass-card .metric svg { align-self:center; width:clamp(11px,6cqw,14px) }
.glass-card strong { font-size:clamp(10px,5.3cqw,13px); font-weight:600 }
.glass-card small { font-size:clamp(8px,3.8cqw,10px) }
.glass-card small:empty { display:none }
.metric { align-items:center }
small { color:var(--muted) }
@container (max-width:190px) {
  .glass-card .metric { grid-template-columns:auto auto; justify-items:center; gap:1px }
  .glass-card .metric svg { grid-column:1/-1 }
  .glass-card .chart { height:84px }
}
.rate-up { color:var(--traffic-up) }
.rate-down { color:var(--traffic-down) }
.glass-enter-active,.glass-leave-active { transition:opacity .18s, transform .22s ease }
.glass-enter-from,.glass-leave-to { opacity:0; transform:translateY(6px) scale(.85) }
.pulse-enter-active { transition:opacity .16s .07s, transform .22s .06s cubic-bezier(.2,.8,.3,1) }
.pulse-leave-active { transition:opacity .13s, transform .17s ease-in }
.pulse-enter-from,.pulse-leave-to { opacity:0; transform:scale(.68) translateY(4px) }
.pulse-leave-active,.glass-leave-active { pointer-events:none }
</style>
