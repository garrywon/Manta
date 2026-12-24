<script setup>
import { language, tr } from './i18n.js'
import { computed, onMounted, ref } from 'vue'
import { Activity, ArrowDown, ArrowUp, ChevronRight, Cpu, Gauge, HardDriveDownload,
  HardDriveUpload, Link2, Monitor, RefreshCw, Rss, Waypoints } from 'lucide-vue-next'
import { formatBytes } from './format.mjs'
import { identify, displayNodeName } from './regions.mjs'
import { flag } from './flags.js'
import { Globe2 } from 'lucide-vue-next'
import LatencyTag from './LatencyTag.vue'
import Diagnostics from './Diagnostics.vue'

const props = defineProps({state:Object, stats:Object, plan:Object, route:Object, busy:Boolean, testing:Boolean, delays:Object, systemPorts:String})
const emit = defineEmits(['select','navigate','refresh','measure'])
const info = ref({})
const minutes = ref(10)
const hover = ref(null)
const automatic = computed(()=>props.plan?.id==='auto')
const options = computed(()=>(props.plan?.nodes || []).filter(n=>n.key))
const placeholder = computed(() => props.state.picking ? tr('正在检测可用节点…') :
  props.state.mode==='direct' || props.state.running || !options.value.length ? tr('请选择节点') : tr('开启时自动选择可用节点'))
const waiting = computed(()=>!props.plan?.count ? tr('暂无可用节点') :
  props.state.mode==='direct' ? tr('直连模式不使用节点') : props.state.running ? tr('正在选择节点…') : tr('开启代理后自动选择节点'))
const icon = name => flag(identify(name)?.code)
const usage = computed(()=>props.plan?.usage || {})
const elapsed = computed(()=>{
  if (!props.state.running || !props.state.startedAt || !props.stats?.time) return '—'
  const seconds = Math.max(0,Math.floor((props.stats.time-props.state.startedAt)/1000))
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
})
const metrics = computed(()=>{
  const t = props.stats?.unavailable ? null : props.stats
  return [
    [ArrowUp,tr('上传速度'), t ? formatBytes(t.up)+'/s' : '—','send'],
    [ArrowDown,tr('下载速度'), t ? formatBytes(t.down)+'/s' : '—','receive'],
    [Link2,tr('活动连接'), t?.connections?.length ?? '—','active'],
    [HardDriveUpload,tr('累计上传'), t ? formatBytes(t.upload) : '—','send'],
    [HardDriveDownload,tr('累计下载'), t ? formatBytes(t.download) : '—','receive'],
    [Cpu,tr('内核内存'), t?.memory ? formatBytes(t.memory) : '—','']
  ]
})
const history = computed(()=>props.stats?.history?.filter(p=>props.stats.time-p.time <= minutes.value*60000) || [])
const peak = computed(()=>Math.max(0,...history.value.flatMap(p=>[p.up,p.down])))
const x = p => 600 - (props.stats.time-p.time)/(100*minutes.value)
const series = computed(()=>['up','down'].map(key=>({key, line:history.value.map(p=>
  x(p).toFixed(1) + ',' + (98-94*p[key]/(peak.value || 1)).toFixed(1)).join(' ')})))
function inspect(event) {
  const rect = event.currentTarget.getBoundingClientRect()
  const pos = (event.clientX-rect.left)/rect.width * 600
  const nearest = history.value.reduce((best,p)=>!best || Math.abs(pos-x(best))>Math.abs(pos-x(p)) ? p : best,null)
  hover.value = nearest && Math.abs(pos-x(nearest))<12 ? nearest : null
}
function date(time) {
  return time ? new Date(time).toLocaleDateString(language.value) : tr('未提供')
}
function select(event) {
  const key = event.target.value
  event.target.value = props.route?.key || ''
  emit('select',key)
}
const delay = computed(()=>props.delays[props.route?.key])
onMounted(async ()=>{
  try { info.value = await window.vpn?.info?.() || {} } catch { /* Optional system metadata */ }
})
</script>

<template>
  <div class="dash-grid">
    <section>
      <div class="cap"><Rss/><h3>{{ tr('当前订阅','Subscription') }}</h3>
        <button v-if="plan && !automatic && plan.type !== 'local'" class="icon-btn" :title="tr('更新订阅')" :aria-label="tr('更新当前订阅')" :disabled="busy" @click="emit('refresh',plan.id)"><RefreshCw :size="14" :class="{spin:busy && !state.action}"/></button>
      </div>
      <template v-if="automatic">
        <button class="plan-link" @click="emit('navigate','subscriptions')"><b>{{ tr('自动选择 ·') }} {{ plan.label }}</b><ChevronRight :size="14"/></button>
        <div class="line"><span>{{ plan.count }} {{ tr('个候选 / 共') }} {{ plan.nodes.length }} {{ tr('个节点') }}</span><span>{{ tr('阈值') }} {{ plan.tolerance }} ms</span></div>
        <div class="line"><span>{{ tr('每') }} {{ plan.interval }} {{ tr('秒检测') }}</span><span>{{ state.current?.key!=='auto' ? tr('手动选择') : !state.running || state.mode==='direct' ? tr('检测暂停') :
          state.autoNode?.checkedAt ? tr('检测于 ')+new Date(state.autoNode.checkedAt).toLocaleTimeString(language) : tr('正在检测…') }}</span></div>
      </template>
      <template v-else-if="plan">
        <button class="plan-link" @click="emit('navigate','subscriptions')"><b>{{ plan.name }}</b><ChevronRight :size="14"/></button>
        <div class="line"><span>{{ tr('已用') }} {{ formatBytes(usage.used) }}</span><span>{{ tr('共') }} {{ formatBytes(usage.total) }}</span></div>
        <progress v-if="usage.total && usage.used != null" :value="usage.used" :max="usage.total" :aria-label="tr('订阅流量')"/>
        <div class="line"><span>{{ tr('更新于') }} {{ date(plan.updatedAt) }}</span><span>{{ tr('到期') }} {{ date(usage.expiresAt) }}</span></div>
      </template>
      <button v-else class="refresh" @click="emit('navigate','subscriptions')">{{ tr('导入订阅') }}<ChevronRight :size="14"/></button>
    </section>
    <section>
      <div class="cap"><Waypoints/><h3>{{ tr('当前节点') }}</h3>
        <button class="icon-btn" :aria-label="tr('打开代理节点')" @click="emit('navigate','nodes')"><ChevronRight :size="16"/></button>
      </div>
      <div v-if="automatic" class="auto-route" aria-live="polite">
        <template v-if="route">
          <img v-if="icon(route.name)" :src="icon(route.name)" alt=""/><Globe2 v-else :size="17"/>
          <strong :title="route.name">{{ displayNodeName(route.name) }}</strong>
          <LatencyTag :ms="delay"/>
        </template>
        <span v-else>{{ waiting }}</span>
      </div>
      <div v-else class="node-picker">
        <select :aria-label="tr('快速选择节点')" :value="route?.key || ''" :disabled="busy || !options.length" @change="select">
          <option hidden disabled value="">{{ placeholder }}</option>
          <option v-if="route && !options.some(n=>n.key===route.key)" hidden disabled :value="route.key">{{ displayNodeName(route.name) }}</option>
          <option v-for="n in options" :key="n.key" :value="n.key" :title="n.name">
            <img v-if="icon(n.name)" :src="icon(n.name)" alt=""/><Globe2 v-else :size="16"/>
            <span class="option-name">{{ displayNodeName(n.name) }}</span>
            <LatencyTag :ms="delays[n.key]"/>
          </option>
        </select>
        <div class="picker-face" aria-hidden="true">
          <img v-if="route && icon(route.name)" :src="icon(route.name)" alt=""/><Globe2 v-else :size="16"/>
          <span>{{ route ? displayNodeName(route.name) : placeholder }}</span>
        </div>
      </div>
      <div v-if="route || !automatic" class="line">
        <span>{{ route?.protocol || tr('未选择') }}<template v-if="route?.port"> {{ tr('· 节点端口') }} <span class="copyable">{{ route.port }}</span></template></span>
        <span v-if="automatic && state.autoNode?.alive===false">{{ tr('线路重试中') }}</span>
        <button v-if="!automatic" :disabled="!route || busy || testing || state.tun || !!state.selectionWarning"
          :aria-label="tr('测试当前节点延迟')" :title="tr('测试延迟')" @click="emit('measure',route.key)">
          <Gauge :size="15"/>
          <LatencyTag v-if="delay!==undefined" :ms="delay"/>
          <template v-else>{{ testing ? tr('测速中') : tr('测试延迟') }}</template>
        </button>
      </div>
    </section>
    <section class="chart-card">
      <div class="cap"><Activity/><h3>{{ tr('流量统计') }}</h3>
        <div class="toggle">
          <button v-for="m in [1,5,10]" :key="m" :aria-pressed="minutes===m" @click="minutes=m;hover=null">{{ m }} {{ tr('分钟') }}</button>
        </div>
      </div>
      <div class="plot" @pointermove="inspect" @pointerleave="hover=null">
        <span class="peak">{{ peak ? formatBytes(peak)+'/s' : '0 B/s' }}</span>
        <svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" :aria-label="tr('上传与下载速率趋势')">
          <path d="M0 4H600 M0 35H600 M0 66H600 M0 98H600" fill="none" stroke="var(--line)" stroke-dasharray="3 4"/>
          <g v-for="s in series" :key="s.key" :class="s.key==='up'?'send':'receive'">
            <polygon v-if="history.length" :points="x(history[0])+',98 '+s.line+' 600,98'" fill="currentColor" opacity=".065"/>
            <polyline :points="s.line" stroke="currentColor" fill="none" vector-effect="non-scaling-stroke"/>
          </g>
        </svg>
        <span v-if="!stats || stats.unavailable" class="blank">{{ !state.running ? tr('开启代理后显示流量曲线') : tr('正在读取…') }}</span>
        <div v-if="hover" class="tip frost" :style="{left:Math.min(82,Math.max(18,x(hover)/6))+'%'}">
          {{ new Date(hover.time).toLocaleTimeString(language) }}<br>↑ {{ formatBytes(hover.up) }}/s　↓ {{ formatBytes(hover.down) }}/s
        </div>
      </div>
      <div class="line axis"><span>{{ minutes }} {{ tr('分钟前') }}</span><span>{{ tr('现在') }}</span></div>
      <div class="summary-grid">
        <div v-for="[icon,label,value,tone] in metrics" :key="label">
          <component :is="icon" :size="15" :class="tone"/><small>{{ label }}</small><b>{{ value }}</b>
        </div>
      </div>
      <button class="more" @click="emit('navigate','traffic')">{{ tr('查看活动连接') }}<ChevronRight :size="14"/></button>
    </section>
    <Diagnostics :state="state"/>
    <section><div class="cap"><Cpu/><h3>{{ tr('内核信息') }}</h3></div>
      <div class="line"><span>{{ tr('内核版本') }}</span>Mihomo {{ state.version || tr('· 未运行') }}</div>
      <div class="line"><span>{{ tr('HTTP / SOCKS 混合端口') }}</span><span :class="{copyable:state.running}">{{ state.running ? state.port : tr('未监听') }}</span></div>
      <div class="line"><span>{{ tr('系统代理端口') }}</span><span :class="{copyable:/\d/.test(systemPorts)}">{{ systemPorts }}</span></div>
      <div class="line"><span>{{ tr('运行时长') }}</span>{{ elapsed }}</div>
      <div class="line"><span>{{ tr('订阅规则') }}</span>{{ state.ruleCount || 0 }} {{ tr('条') }}</div>
    </section>
    <section><div class="cap"><Monitor/><h3>{{ tr('系统信息') }}</h3></div>
      <div class="line"><span>{{ tr('操作系统') }}</span>{{ info.os || '—' }} {{ info.arch }}</div>
      <div class="line"><span>{{ tr('运行环境') }}</span>{{ info.packaged ? tr('桌面版') : tr('开发版') }} · Electron {{ info.electron }}</div>
      <div class="line"><span>{{ tr('开机自启') }}</span>{{ info.login == null ? '—' : info.login ? tr('已开启') : tr('未开启') }}</div>
      <div class="line"><span>{{ tr('Manta 版本') }}</span>{{ info.version || '—' }}</div>
    </section>
  </div>
</template>

<style scoped>
.dash-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:15px; font-size:13px }
.dash-grid :deep(section) { padding:17px 19px; min-width:0; border:1px solid var(--line); border-radius:16px }
.dash-grid :deep(.cap), .dash-grid :deep(.line) { display:flex; align-items:center; gap:9px }
.dash-grid :deep(.cap) { margin-bottom:12px; height:28px }
.dash-grid :deep(.cap > svg) { width:17px; color:var(--secondary) }
.dash-grid :deep(h3) { font-size:14px; margin-right:auto }
.dash-grid :deep(.line) { justify-content:space-between; font-size:12px; min-height:24px; margin-top:5px; text-align:right; overflow-wrap:anywhere }
.dash-grid :deep(.line > span) { color:var(--muted) }
.dash-grid :deep(.line > span:first-child) { flex:none; text-align:left }
.plan-link { max-width:100%; font-size:15px }
.plan-link b { text-overflow:ellipsis; white-space:nowrap; overflow:hidden; font-weight:550 }
progress { display:block; appearance:none; height:5px; width:100%; margin:6px 0; border:none }
progress::-webkit-progress-bar { background:var(--soft);border-radius:5px }
progress::-webkit-progress-value { background:var(--ink);border-radius:5px }
.node-picker,.auto-route { position:relative; margin:16px 0 12px; font-size:14px }
.auto-route,.picker-face,.node-picker option:not([hidden]) { display:flex; align-items:center; gap:9px }
.auto-route { min-height:39px; font-size:15px }
.auto-route strong,.option-name,.picker-face span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.auto-route > span:only-child { font-size:13px; color:var(--muted) }
.node-picker img,.auto-route img { width:20px; height:15px; border-radius:3px; flex:none }
.picker-face { position:absolute; inset:0 32px 0 11px; pointer-events:none; color:var(--secondary) }
.node-picker select { width:100%; height:39px; color:transparent }
.node-picker select:disabled + .picker-face { opacity:.6 }
.node-picker option::checkmark { margin-left:0 }
.node-picker option[hidden] { display:none }
.line button { color:var(--green); padding:3px 6px }
.line button:disabled { color:var(--muted) }
.chart-card { grid-column:1/-1 }
.toggle button { height:25px; padding:0 11px; font-size:12px }
.plot { height:124px; position:relative; margin-top:19px; padding-top:20px }
.plot svg { width:100%; height:100%; display:block }
.blank,.tip,.peak { position:absolute; font-size:12px }
.peak,.axis,.blank { color:var(--muted);font-size:11px }
.peak { left:0; top:0 }
.blank,.tip { top:50%;left:50%;transform:translate(-50%,-50%) }
.tip { border-radius:10px; pointer-events:none; padding:6px 10px; text-align:center; white-space:nowrap }
.summary-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px 18px; margin-top:14px }
.summary-grid div { display:grid; align-items:center; grid-template-columns:18px 1fr; gap:4px; border-top:1px solid var(--line); padding-top:12px }
.summary-grid small { font-size:12px; color:var(--muted) }
.summary-grid b { font-size:17px; font-weight:550; grid-column:2 }
.send { color:light-dark(#ac6300,#ffb147) }
.receive { color:light-dark(#1472ca,#57b4ff) }
.active { color:var(--green) }
.more { margin:15px 0 0 auto; display:flex; font-size:12px; color:var(--muted) }
@media(max-width:1000px) {
 .dash-grid {gap:10px}
 .dash-grid :deep(section) {padding:13px}
 .dash-grid :deep(.line) {flex-wrap:wrap;gap:4px}
}
</style>
