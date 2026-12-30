<script setup>
import { language, tr } from './i18n.js'
import { computed, onMounted, ref } from 'vue'
import { Activity, ArrowDown, ArrowUp, ChevronRight, Cpu, Gauge, HardDriveDownload,
  HardDriveUpload, Link2, Monitor, RefreshCw, Rss, Waypoints } from 'lucide-vue-next'
import { formatBytes } from './format.mjs'
import { identify, displayNodeName, nodeLabel } from './regions.mjs'
import { flag } from './flags.js'
import { Globe2 } from 'lucide-vue-next'
import LatencyTag from './LatencyTag.vue'
import Diagnostics from './Diagnostics.vue'
import { cards } from './appearance.js'
import TrafficDots from './TrafficDots.vue'

const props = defineProps({state:Object, stats:Object, plan:Object, route:Object, busy:Boolean, testing:Boolean, delays:Object, systemPorts:String})
const emit = defineEmits(['select','navigate','refresh','measure'])
const info = ref({})
const minutes = ref(1)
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
  const t = props.stats?.unavailable || props.stats?.paused ? null : props.stats
  return [
    [ArrowUp,tr('上传速度'), t ? formatBytes(t.up)+'/s' : '—','send'],
    [ArrowDown,tr('下载速度'), t ? formatBytes(t.down)+'/s' : '—','receive'],
    [Link2,tr('活动连接'), t?.connections?.length ?? '—','active'],
    [HardDriveUpload,tr('累计上传'), t ? formatBytes(t.upload) : '—','send'],
    [HardDriveDownload,tr('累计下载'), t ? formatBytes(t.download) : '—','receive'],
    [Cpu,tr('内核内存'), t?.memory ? formatBytes(t.memory) : '—','']
  ]
})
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
  if (!cards.value.system) return
  try { info.value = await window.vpn?.info?.() || {} } catch { /* Optional system metadata */ }
})
</script>

<template>
  <div v-if="Object.values(cards).some(Boolean)" class="dash-grid">
    <section v-if="cards.subscription" :class="{wide:!cards.node, 'auto-subscription':automatic}">
      <div class="cap"><Rss/><h3>{{ tr('当前订阅','Subscription') }}</h3>
        <button v-if="plan && !automatic && plan.type !== 'local'" class="icon-btn" :title="tr('更新订阅')" :aria-label="tr('更新当前订阅')" :disabled="busy" @click="emit('refresh',plan.id)"><RefreshCw :size="14" :class="{spin:busy && !state.action}"/></button>
      </div>
      <div v-if="automatic" class="auto-summary">
        <button class="plan-link" @click="emit('navigate','subscriptions')"><b>{{ tr('自动选择 ·') }} {{ plan.label }}</b><ChevronRight :size="14"/></button>
        <span>{{ plan.count }} {{ tr('个候选节点','candidate nodes') }}</span>
      </div>
      <template v-else-if="plan">
        <button class="plan-link" @click="emit('navigate','subscriptions')"><b>{{ plan.name }}</b><ChevronRight :size="14"/></button>
        <div class="line"><span>{{ tr('已用') }} {{ formatBytes(usage.used) }}</span><span>{{ tr('共') }} {{ formatBytes(usage.total) }}</span></div>
        <progress v-if="usage.total && usage.used != null" :value="usage.used" :max="usage.total" :aria-label="tr('订阅流量')"/>
        <div class="line"><span>{{ tr('更新于') }} {{ date(plan.updatedAt) }}</span><span>{{ tr('到期') }} {{ date(usage.expiresAt) }}</span></div>
      </template>
      <button v-else class="refresh" @click="emit('navigate','subscriptions')">{{ tr('导入订阅') }}<ChevronRight :size="14"/></button>
    </section>
    <section v-if="cards.node" class="node-overview" :class="{wide:!cards.subscription}">
      <div class="cap"><Waypoints/><h3>{{ tr('当前节点') }}</h3>
        <button class="icon-btn" :aria-label="tr('打开代理节点')" @click="emit('navigate','nodes')"><ChevronRight :size="16"/></button>
      </div>
      <div v-if="automatic" class="auto-summary" aria-live="polite">
        <template v-if="route">
          <div class="auto-route">
            <img v-if="icon(route.name)" :src="icon(route.name)" alt=""/><Globe2 v-else :size="17"/>
            <strong :title="nodeLabel(route.name)">{{ displayNodeName(route.name) }}</strong>
            <LatencyTag :ms="delay"/>
          </div>
          <span v-if="state.autoNode?.alive===false">{{ tr('线路重试中') }}</span>
        </template>
        <span v-else>{{ waiting }}</span>
      </div>
      <div v-else class="manual-route">
        <div class="node-picker">
          <select :aria-label="tr('快速选择节点')" :value="route?.key || ''" :title="route ? nodeLabel(route.name) : placeholder" :disabled="busy || !options.length" @change="select">
            <div class="picker-scroll">
              <option hidden disabled value="">{{ placeholder }}</option>
              <option v-if="route && !options.some(n=>n.key===route.key)" hidden disabled :value="route.key">{{ displayNodeName(route.name) }}</option>
              <option v-for="n in options" :key="n.key" :value="n.key" :title="nodeLabel(n.name)">
                <img v-if="icon(n.name)" :src="icon(n.name)" alt=""/><Globe2 v-else :size="16"/>
                <span class="option-name">{{ displayNodeName(n.name) }}</span>
                <LatencyTag :ms="delays[n.key]"/>
              </option>
            </div>
          </select>
          <div class="picker-face" aria-hidden="true">
            <img v-if="route && icon(route.name)" :src="icon(route.name)" alt=""/><Globe2 v-else :size="16"/>
            <span>{{ route ? displayNodeName(route.name) : placeholder }}</span>
          </div>
        </div>
        <button :disabled="!route || busy || testing || !!state.selectionWarning"
          :aria-label="tr('测试当前节点延迟')" :title="tr('测试延迟')" @click="emit('measure',route.key)">
          <Gauge :size="15"/>
          <LatencyTag v-if="delay!==undefined" :ms="delay"/>
          <template v-else>{{ testing ? tr('测速中') : tr('测试延迟') }}</template>
        </button>
      </div>
    </section>
    <section v-if="cards.traffic" class="chart-card">
      <div class="cap"><Activity/><h3>{{ tr('流量统计') }}</h3>
        <div class="toggle">
          <button v-for="m in [1,5,10]" :key="m" :aria-pressed="minutes===m" @click="minutes=m">{{ m }} {{ tr('分钟') }}</button>
        </div>
        <button class="icon-btn" :title="tr('查看活动连接')" :aria-label="tr('查看活动连接')" @click="emit('navigate','traffic')"><ChevronRight :size="17"/></button>
      </div>
      <div class="plot">
        <TrafficDots :stats="stats" :minutes="minutes" :aria-label="tr('上传与下载速率趋势')" />
        <span v-if="state.running && (!stats || stats.unavailable)" class="blank">{{ tr('正在读取…') }}</span>
      </div>
      <div class="summary-grid">
        <div v-for="[icon,label,value,tone] in metrics" :key="label">
          <component :is="icon" :size="15" :class="tone"/><small>{{ label }}</small><b>{{ value }}</b>
        </div>
      </div>
    </section>
    <Diagnostics v-if="cards.sites || cards.ip" :state="state"/>
    <section v-if="cards.core" :class="{wide:!cards.system}"><div class="cap"><Cpu/><h3>{{ tr('内核信息') }}</h3></div>
      <div class="line"><span>{{ tr('内核版本') }}</span>Mihomo {{ state.version || tr('· 未运行') }}</div>
      <div class="line"><span>{{ tr('HTTP / SOCKS 混合端口') }}</span><span :class="{copyable:state.running}">{{ state.running ? state.port : tr('未监听') }}</span></div>
      <div class="line"><span>{{ tr('系统代理端口') }}</span><span :class="{copyable:/\d/.test(systemPorts)}">{{ systemPorts }}</span></div>
      <div class="line"><span>{{ tr('运行时长') }}</span>{{ elapsed }}</div>
      <div class="line"><span>{{ tr('订阅规则') }}</span>{{ state.ruleCount || 0 }} {{ tr('条') }}</div>
    </section>
    <section v-if="cards.system" :class="{wide:!cards.core}"><div class="cap"><Monitor/><h3>{{ tr('系统信息') }}</h3></div>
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
.dash-grid :deep(.wide) { grid-column:1/-1 }
.auto-subscription,.node-overview { display:flex; flex-direction:column }
.auto-summary,.manual-route { flex:1; min-height:75px; display:flex; align-items:center; justify-content:center; gap:7px; text-align:center }
.auto-summary { flex-direction:column }
.auto-summary > span { color:var(--muted); font-size:12px }
.auto-summary > span:only-child { font-size:13px }
.node-picker { position:relative; min-width:0; font-size:14px }
.auto-route,.picker-face,.node-picker option:not([hidden]) { display:flex; align-items:center; gap:9px }
.auto-route { max-width:100%; font-size:15px }
.auto-route > svg { flex:none }
.option-name,.picker-face span { flex:1 }
.auto-route strong,.option-name,.picker-face span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.node-picker img,.auto-route img { width:20px; height:15px; border-radius:3px; flex:none }
.picker-face { position:relative; height:39px; padding:0 32px 0 11px; pointer-events:none; color:var(--secondary) }
.node-picker select { position:absolute; inset:0; width:100%; min-width:0; height:100%; color:transparent }
.node-picker select::picker(select) { min-width:min(300px,90vw) }
.node-picker select:disabled + .picker-face { opacity:.6 }
.node-picker option::checkmark { margin-left:0 }
.node-picker option[hidden] { display:none }
.manual-route button { flex:none; white-space:nowrap; color:var(--green); padding:3px 6px }
.manual-route button:disabled { color:var(--muted) }
.chart-card { grid-column:1/-1; container-type:inline-size }
.toggle button { height:25px; padding:0 11px; font-size:12px }
.plot { height:158px; position:relative; margin:18px 0 }
.blank { color:var(--muted);font-size:11px; position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); pointer-events:none;
  padding:4px 9px; border-radius:8px; background:var(--surface); white-space:nowrap }
.summary-grid { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); border-top:1px solid var(--line); padding-top:14px }
.summary-grid div { display:grid; grid-template-columns:auto auto; align-items:center; place-content:start center; gap:5px; padding-inline:3px; text-align:center }
.summary-grid div + div { border-left:1px solid var(--line) }
.summary-grid small { color:var(--muted); font-size:clamp(10px,1.55cqw,12px); overflow-wrap:anywhere }
.summary-grid b { font-size:clamp(11px,1.95cqw,16px); font-weight:550; grid-column:1/-1; overflow-wrap:anywhere }
@container (max-width:660px) {
  .summary-grid svg { display:none }
  .summary-grid div { grid-template-columns:1fr; text-align:center; padding-inline:3px }
  .summary-grid small { display:grid; align-content:center; min-height:3em }
}
.send { color:var(--traffic-up) }
.receive { color:var(--traffic-down) }
.active { color:var(--green) }
@media(max-width:1000px) {
 .dash-grid {gap:10px}
 .dash-grid :deep(section) {padding:13px}
 .dash-grid :deep(.line) {flex-wrap:wrap;gap:4px}
}
</style>
