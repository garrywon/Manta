<script setup>
import { tr } from './i18n.js'
import { computed, ref, watch } from 'vue'
import { Activity, ArrowDown, ArrowUp, Cpu } from 'lucide-vue-next'
import { motion } from './motion.js'
import { formatBytes } from './format.mjs'

const props = defineProps({ stats:Object, compact:Boolean, top:Boolean })
const expanded = ref(true)
const overlayOpen = ref(false)
const open = computed({
  get:()=>props.top || (props.compact ? overlayOpen.value : expanded.value),
  set:value=>{ if (props.compact) overlayOpen.value=value; else expanded.value=value }
})
watch(()=>props.compact,()=>{ overlayOpen.value=false })
const history = computed(() => props.stats?.history?.filter(s => props.stats.time - s.time < 62000) || [])
const peak = computed(() => Math.max(1, ...history.value.flatMap(s => [s.down, s.up])))
const rows = computed(() => [
  {key:'up',label:tr('上传'),icon:ArrowUp},
  {key:'down',label:tr('下载'),icon:ArrowDown},
  {key:'memory',label:tr('内核内存'),icon:Cpu}
])
function value(key) {
  if (!props.stats || props.stats.unavailable || (key === 'memory' && !props.stats.memory)) return ['—','']
  return (formatBytes(props.stats[key]) + (key === 'memory' ? '' : '/s')).split(' ')
}
// Interpolate the timeline between real samples. No extra polling of the core.
const now = ref(0)
const scale = ref(1)
watch([open,()=>props.stats?.time,motion], ([expanded,time],_,cleanup)=>{
  if (!expanded || !time) return
  const start = performance.now()
  const from = time-now.value > 2500 || time<now.value ? time : now.value
  const oldScale = scale.value
  const target = peak.value
  now.value = from
  if (from===time || !motion.value) {
    now.value=time
    scale.value=target
    return
  }
  let frame
  function advance(t) {
    const progress = Math.min(1,Math.max(0,(t-start)/1000))
    now.value = from+(time-from)*progress
    scale.value = oldScale+(target-oldScale)*progress
    if (progress<1) frame=requestAnimationFrame(advance)
  }
  frame=requestAnimationFrame(advance)
  cleanup(()=>cancelAnimationFrame(frame))
}, {immediate:true})
function points(key) {
  return history.value.map(s => {
    const x = 240 - (now.value - s.time) / 250
    const y = 46 - 43 * s[key] / scale.value
    return x.toFixed(1) + ',' + y.toFixed(1)
  }).join(' ')
}
</script>

<template>
  <div :class="top ? 'traffic-strip' : ['traffic-dock',{compact,expanded:open}]" @keydown.esc="open=false">
    <Transition name="glass">
      <component :is="top ? 'div' : 'button'" v-if="open" :class="top ? 'strip-content' : 'glass-card floating-glass'"
        :aria-label="top ? tr('实时流量') : tr('收起实时流量')" @click="!top && (open=false)"
        :title="!stats ? tr('代理未开启') : stats.unavailable ? tr('正在重试…') : top ? tr('上传、下载和内核内存') : tr('点击收起')">
        <svg class="chart" viewBox="0 0 240 50" role="img" :aria-label="tr('最近 60 秒速率')" preserveAspectRatio="none">
          <path v-if="!top || !history.length" d="M0 46H240" stroke="var(--line)" />
          <polyline v-for="k in ['up','down']" :key="k" :class="'rate-'+k" :points="points(k)"
            fill="none" stroke="currentColor" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        </svg>
        <span v-for="row in rows" :key="row.key" class="metric" :class="'rate-'+row.key" :aria-label="row.label">
          <component :is="row.icon" :size="14" /><span v-if="!top">{{ row.label }}</span>
          <strong>{{ value(row.key)[0] }}</strong><small>{{ value(row.key)[1] }}</small>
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
.traffic-dock { position:absolute; bottom:0; left:12px; width:calc(var(--side) - 24px); pointer-events:none; z-index:4 }
.traffic-dock.compact { width:var(--traffic-width); left:17px; bottom:var(--dock-gap) }
.traffic-strip {
  position:absolute; left:50%; transform:translateX(-50%); width:min(458px,100% - 368px);
  pointer-events:none; font-variant-numeric:tabular-nums; white-space:nowrap;
}
.strip-content {
  display:grid; grid-template-columns:96px 96px minmax(0,1fr) 88px; align-items:center;
  gap:clamp(12px,1.6vw,20px); color:var(--secondary)
}
.strip-content .metric { display:grid; grid-template-columns:auto 1fr 26px; gap:4px; height:18px }
.strip-content .metric strong { margin:0; text-align:right; font-size:12px; font-weight:550 }
.strip-content .metric small { width:auto; text-align:left; font-size:10px }
.strip-content .rate-memory { order:2; grid-template-columns:auto 1fr 18px }
.strip-content .chart { order:1; min-width:0; height:22px; margin:0; stroke-width:1.4 }
@media(max-width:900px) {
  .strip-content { grid-template-columns:81px 81px minmax(0,1fr) 73px }
  .strip-content .metric { gap:2px }
  .strip-content .metric strong { font-size:11px }
  .strip-content .metric svg { width:11px }
}
@media(max-width:800px) {
  .strip-content { grid-template-columns:81px 81px minmax(0,1fr) }
  .strip-content .rate-memory { display:none }
}
.glass-card, .bubble {
  pointer-events:auto;
  position:absolute; bottom:0;
}
.bubble { left:5px; width:var(--dock-size); height:var(--dock-size); border-radius:14px }
.bubble:hover:enabled { color:var(--secondary) }
.glass-card {
  display:block; width:calc(100% - 2px);
  inset-inline:1px; padding:10px 16px 12px; border-radius:17px; transform-origin:bottom left; font-variant-numeric:tabular-nums;
}
.metric { display:flex; align-items:center; gap:6px }
.chart { overflow:hidden; width:100%; height:46px; margin:1px 0 4px; display:block; stroke-width:2 }
.metric { font-size:12px; height:25px }
.metric strong { margin-left:auto; font-size:14px; font-weight:600 }
small { font-size:11px; color:var(--muted) }
.metric small { width:40px; text-align:right }
@media(max-width:760px) {
  .traffic-dock .glass-card { padding-inline:10px }
  .traffic-dock .metric { gap:4px }
  .traffic-dock .metric strong { font-size:13px }
  .traffic-dock .metric small { width:32px; font-size:10px }
}
@media(max-width:719px) {
  .traffic-dock:not(.compact) .metric > span { display:none }
}
.rate-up { color:light-dark(#ac6300,#ffb147) }
.rate-down { color:light-dark(#1472ca,#57b4ff) }
.glass-enter-active,.glass-leave-active { transition:opacity .18s, transform .22s ease }
.glass-enter-from,.glass-leave-to { opacity:0; transform:translateY(6px) scale(.85) }
.pulse-enter-active { transition:opacity .16s .07s, transform .22s .06s cubic-bezier(.2,.8,.3,1) }
.pulse-leave-active { transition:opacity .13s, transform .17s ease-in }
.pulse-enter-from,.pulse-leave-to { opacity:0; transform:scale(.68) translateY(4px) }
.pulse-leave-active,.glass-leave-active { pointer-events:none }
</style>
