<script setup>
import { localizedRegion, regionSummary, tr } from './i18n.js'
import { computed, nextTick, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue'
import { ArrowDown, ArrowUp, Eye, EyeOff, Link2, LoaderCircle,
  Activity, ChevronRight, ArrowUp as BackTop,
  LockKeyhole, Check, Pencil, Plus, RefreshCw, Rss, Trash2, Waypoints, X } from 'lucide-vue-next'
import { motion, pinLeavingCard } from './motion.js'
import { useVpn } from './useVpn.js'
import { useDesktopTraffic } from './useDesktopTraffic.js'
import { useExitIp } from './useExitIp.js'
import { formatBytes } from './format.mjs'
import { displayNodeName, nodeLabel } from './regions.mjs'
import { flag } from './flags.js'
import { aggregate, defaults, includedPlans } from '../electron/strategy.mjs'
import StrategyCard from './StrategyCard.vue'
import SubscriptionEditor from './SubscriptionEditor.vue'
import ProxyModes from './ProxyModes.vue'
import StickyCard from './StickyCard.vue'
import ConnectionCard from './ConnectionCard.vue'
import ProxySettings from './ProxySettings.vue'
import ListDock from './ListDock.vue'
import RuleList from './RuleList.vue'
import NodeCards from './NodeCards.vue'
import AppearanceSettings from './AppearanceSettings.vue'
import LatencyTag from './LatencyTag.vue'
import Dashboard from './Dashboard.vue'
import TrafficPanel from './TrafficPanel.vue'

const props = defineProps({ page:String, pages:Object })
const startPage = defineModel('startPage')
const emit = defineEmits(['counts', 'navigate', 'notify','traffic','proxy-active','ready'])
const { available, state, command, status, action, switching, testing, tested, traffic, chart, delays, latestDelays, strategySamples } = useVpn(emit)
provide('exitIp', useExitIp(state, action))
const api = window.subscriptions
const items = shallowRef([])
const planSearch = ref('')
const planFilter = computed(()=>planSearch.value.trim().toLowerCase())
const matchingPlans = computed(()=>items.value.filter(plan=>!planFilter.value ||
  [plan.name,plan.host,plan.description].some(field=>field?.toLowerCase().includes(planFilter.value))))
watch(planFilter,()=>scrollTop())
const operation = ref('')
const updatingId = ref('')
const autoErrors = ref({})
const busy = computed(() => operation.value || updatingId.value)
const problem = ref('')
const formOpen = ref(false)
const url = ref('')
const alias = ref('')
const reveal = ref(false)
const linkInput = ref()
const pane = ref()
const scrolled = ref(false)
const pinned = ref(false)
function onScroll(event) {
  const y = event.target.scrollTop
  scrolled.value = y > 1
  pinned.value = y > 0
}
const activeId = ref('')
const settings = ref({...defaults})
const clock = ref(Date.now())
const expiryTimer = setInterval(()=>{ clock.value = Date.now() }, 30000)
onUnmounted(()=>clearInterval(expiryTimer))
const automatic = computed(()=>activeId.value === 'auto')
const availablePlans = computed(()=>includedPlans(items.value,[],clock.value))
const availableNodes = computed(()=>aggregate(items.value,'',clock.value).map(n=>({...n, region:localizedRegion(n.name)})))
const strategySource = computed(()=>settings.value.excludedSubscriptions.length ? tr('所选订阅','Selected subscriptions') : tr('全部可用订阅'))
const autoPlan = computed(()=>{
  const excluded = new Set(settings.value.excludedSubscriptions)
  const all = availableNodes.value.filter(n=>!excluded.has(n.subscriptionId))
  const region = settings.value.region
  const candidates = region.length ? all.filter(n=>region.includes(n.region?.code)) : all
  const label = regionSummary(region,all)
  return {id:'auto',name:tr('自动选择'),type:'auto',nodes:all,revision:'auto',count:candidates.length,label,
    interval:settings.value.interval,tolerance:settings.value.tolerance}
})
const highlighted = computed(() => automatic.value ? autoPlan.value : items.value.find(s => s.id === activeId.value) || items.value[0])
const current = computed(() => automatic.value ? state.value.autoNode || state.value.current :
  state.value.current?.subscriptionId === highlighted.value?.id ? state.value.current : null)
const otherConnection = computed(() => state.value.running && state.value.current && !current.value)
const region = computed(() => current.value && localizedRegion(current.value.name))
const method = ref('system')
const systemPorts = ref('')
watch([() => props.page, () => state.value.system, () => state.value.port], ([page,system,port], _, cleanup) => {
  if (page !== 'dashboard') return
  if (system) { systemPorts.value = String(port); return }
  let stale = false
  async function inspect() {
    try {
      const data = await window.vpn?.ports?.()
      if (!stale) systemPorts.value = ({off:tr('未开启'), PAC:tr('自动配置'), unknown:tr('未获取')})[data] || data || '—'
    } catch { if (!stale) systemPorts.value = tr('未获取') }
  }
  systemPorts.value = tr('读取中…')
  inspect()
  window.addEventListener('focus',inspect)
  cleanup(() => { stale = true; window.removeEventListener('focus',inspect) })
}, { immediate:true })
watch(() => [state.value.system, state.value.tun], ([system,tun],[oldSystem,oldTun]) => {
  if (tun && !oldTun) method.value = 'tun'
  if (system && !oldSystem) method.value = 'system'
})

const removeDialog = ref()
const removal = ref(null)
const search = ref('')
const protocol = ref('')
const pageIndex = ref(0)
const pageSize = 60
const showForm = computed(() => formOpen.value || !items.value.length)
const adding = computed(() => busy.value === 'import')
const nodeCount = computed(() => highlighted.value?.nodes.length || 0)
const nodes = computed(() => automatic.value ? autoPlan.value.nodes : (highlighted.value?.nodes || []).map(n => ({
  ...n, source:highlighted.value.name, region:localizedRegion(n.name)
})))
const protocols = computed(() => [...new Set(nodes.value.map(n => n.protocol))].sort())
const results = computed(() => {
  const key = search.value.trim().toLowerCase()
  return nodes.value.filter(n => (!protocol.value || n.protocol === protocol.value) &&
    (!key || [n.name, displayNodeName(n.name), n.server, n.protocol, n.source, n.region?.label, n.region?.code].some(s => s?.toLowerCase().includes(key))))
})
const rows = computed(() => results.value.slice(pageIndex.value * pageSize, (pageIndex.value + 1) * pageSize))
const pageKeys = computed(() => rows.value.map(n => n.key).filter(Boolean))
const modes = computed(() => ({rule:tr('规则'),global:tr('全局'),direct:tr('直连')}))
const mode = computed(() => state.value.mode || 'global')
const nodeStatus = computed(() => {
  if (action.value) return status.value
  if (mode.value === 'direct') return tr('直连模式')
  if (!state.value.running) return tr('代理未开启')
  if (state.value.tun) return 'TUN'
  return state.value.system ? tr('系统代理') : tr('仅本机端口')
})

const targets = {http:'Gstatic · HTTP', https:'Gstatic · HTTPS', google:'Google · HTTP', cloudflare:'Cloudflare · HTTPS'}
const savedTarget = localStorage.getItem('manta.delayTarget')
const target = ref(Object.hasOwn(targets, savedTarget) ? savedTarget : 'http')
const preferredUnified = ref(localStorage.getItem('manta.unifiedDelay') !== 'false')
// The running TUN listener uses unified delay. Preserve the isolated probe preference.
const unified = computed({
  get:()=>state.value.tun || preferredUnified.value,
  set:value=>{ preferredUnified.value = value }
})
const route = computed(()=>current.value?.key==='auto' ? null : current.value)
const dashboardDelays = computed(()=>{
  const live = state.value.autoNode
  if (!live || (live.alive && live.delay == null)) return latestDelays.value
  return {...latestDelays.value,[live.key]:live.alive ? live.delay : null}
})
const nodeDelays = computed(()=>unified.value ? strategySamples.value[target.value] || {} : delays.value)
watch([target,preferredUnified], () => {
  localStorage.setItem('manta.delayTarget',target.value)
  localStorage.setItem('manta.unifiedDelay',String(preferredUnified.value))
  delays.value = {}
})
function measure(keys) {
  command('delay', {keys, target:target.value, unified:unified.value})
}
useDesktopTraffic({chart, state, route, dashboardDelays, measure, automatic, busy, action, testing,
  method, plan:highlighted, select:key=>command('select',key),
  onFailure:()=>emit('notify',{ok:false,message:tr('桌面悬浮窗打开失败，请重新开启。','Desktop widget failed to open. Please try again.')})})
const proxyVariant = computed(()=>state.value.tun ? 'tun' : state.value.system ? 'system' : state.value.running ? 'local' : '')
watch(proxyVariant, variant => emit('proxy-active',variant), { immediate:true })
// Startup can publish the selected node before the proxy is ready. Wait for
// the operation to settle and share any test already covering this node.
const manualKey = computed(()=>state.value.running && mode.value!=='direct' && !automatic.value &&
  !state.value.selectionWarning && route.value?.key)
let measuredKey
watch([proxyVariant, manualKey, action, busy, testing], ([variant,key], [previous])=>{
  if (!key || variant!==previous) measuredKey = undefined
  if (!key || key===measuredKey || action.value || busy.value) return
  if (testing.value && !state.value.testing.includes(key)) return
  measuredKey = key
  if (!testing.value) measure([key])
})
watch(chart, value => emit('traffic', value))
const outdated = computed(() => highlighted.value && !highlighted.value.revision)
function scrollTop(smooth=false) { pane.value?.scrollTo({top:0,behavior:smooth && motion.value ? 'smooth' : 'instant'}) }
watch(() => props.page, () => { reveal.value = pinned.value = scrolled.value = false; scrollTop() })
watch(problem, value => { if (value) scrollTop() })
watch([search, activeId, protocol], () => { pageIndex.value = 0; scrollTop() })
watch(items, () => { pageIndex.value = Math.min(pageIndex.value, Math.max(0, Math.ceil(results.value.length/pageSize)-1)) })
watch(activeId, () => { search.value = protocol.value = '' })
watch(items, () => {
  if (!protocols.value.includes(protocol.value)) protocol.value = ''
})
watch([items, () => traffic.value?.connections?.length, nodeCount], ([list, count]) => {
  emit('counts', { subscriptions: list.length, nodes: nodeCount.value, traffic: count || 0 })
})
function replace(item) {
  delete autoErrors.value[item.id]
  items.value = items.value.map(s => s.id === item.id ? item : s)
}
const unsubscribe = api?.onChange?.(({id, updating, item, error, activeId:nextId}) => {
  if (nextId) {
    activeId.value = nextId
    return
  }
  updatingId.value = updating ? id : ''
  if (item) replace(item)
  if (error) autoErrors.value[id] = error
})
onUnmounted(() => unsubscribe?.())
const editor = ref(null)
async function edit(id) {
  operation.value = 'details'
  problem.value = ''
  try {
    const result = await api.details(id)
    if (result.error) problem.value = result.error
    else editor.value = result.details
  } catch { problem.value = tr('无法读取订阅设置。') }
  finally { operation.value = '' }
}
function saved(item) {
  replace(item)
  emit('notify',{ok:true,message:tr('订阅设置已保存。')})
}
function formatDate(value) {
  if (!value) return tr('未提供')
  const date = new Date(value)
  const pad = n => String(n).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}
const expired = s => s.usage.expiresAt && s.usage.expiresAt <= Date.now()
const percentage = u => u.total && u.used != null ? Math.min(100, 100 * u.used / u.total) : null

function toggleForm(show) {
  formOpen.value = show
  planSearch.value = ''
  reveal.value = false
  url.value = alias.value = problem.value = ''
  if (show) nextTick(() => {
    scrollTop()
    linkInput.value?.focus({ preventScroll:true })
    linkInput.value?.form?.scrollIntoView({block:'nearest',behavior:'instant'})
  })
}
function askRemove(item) {
  removal.value = item
  removeDialog.value.showModal()
}
async function run(action, id) {
  if (!api || busy.value) return
  operation.value = id || action
  problem.value = ''
  try {
    const result = action === 'import' ? await api.import(url.value.trim(), alias.value.trim()) : await api[action](id)
    if (result.error) { problem.value = result.error; return }
    if (action === 'list') {
      items.value = result.items
      settings.value = {...defaults,...result.strategy}
      activeId.value = result.activeId || result.items[0]?.id || ''
      return
    }
    if (action === 'strategy') {
      settings.value = {...defaults,...result.strategy}
      activeId.value = result.activeId
      if (result.warning) problem.value = result.warning
      else emit('notify',{ok:true,message:tr('已使用自动选择 · ')+autoPlan.value.label})
      return
    }
    if (action === 'activate') {
      activeId.value = result.activeId
      emit('notify',{ok:true,message:otherConnection.value
        ? tr('已切换订阅。选择新节点前，现有连接继续使用原线路。')
        : tr('当前订阅已切换为「') + highlighted.value.name + tr('」。')})
      return
    }
    if (action === 'remove') {
      if (result.strategy) settings.value = result.strategy
      items.value = items.value.filter(s => s.id !== id)
      activeId.value = result.activeId || items.value[0]?.id || ''
      emit('notify', { ok: true, message: tr('已移除此订阅。') })
      return
    }
    if (result.replaced) replace(result.item)
    else items.value = [result.item, ...items.value]
    if (action === 'import') {
      activeId.value = result.activeId || activeId.value || result.item.id
      toggleForm(false)
    }
    emit('notify', { ok: true, message: (result.replaced ? tr('订阅已更新') : tr('订阅已导入')) + tr('，共 ') + result.item.nodes.length + tr(' 个节点。') })
  } catch { problem.value = tr('无法完成订阅操作，请稍后重试。') }
  finally { operation.value = '' }
}
onMounted(async () => {
  await run('list')
  emit('ready')
})
</script>

<template>
  <section class="panel subscriptions" :aria-label="pages[page]">
    <div id="list-tools"></div>
    <div class="page-scroll" ref="pane" @scroll.passive="onScroll">
    <div v-if="page !== 'network'" :class="['details',page]" :key="page">
      <p v-if="busy === 'list'" class="protection"><LoaderCircle :size="16" class="spin" />{{ tr('正在读取本地订阅…') }}</p>
      <p v-if="problem && ['dashboard','subscriptions'].includes(page)" class="problem" role="alert">{{ tr(problem) }}</p>
      <ProxySettings v-if="page === 'settings'" :state="state" :disabled="!available || !!action" :action="action" :status="status"
        :modes="modes" :targets="targets" v-model:target="target" v-model:unified="unified" @command="command" />
      <AppearanceSettings v-if="page === 'appearance'" :pages="pages" v-model:start-page="startPage" />
      <RuleList :scrolled="scrolled" v-if="page === 'rules' && busy !== 'list'" :items="automatic ? [autoPlan,...items] : items" :plan="highlighted" @top="scrollTop" @import="emit('navigate','subscriptions')" />
      <StickyCard v-if="page === 'nodes' && busy !== 'list'" class="current-node" :pinned="pinned" :aria-label="tr('当前节点')">
        <div class="node-info">
          <img v-if="region" :src="flag(region.code)" :alt="region.label" width="32" height="24"/>
          <Waypoints v-else :size="22"/>
          <div class="node-meta">
            <small :title="nodeStatus">{{ mode === 'direct' || !state.running ? tr('预选节点') : tr('当前节点') }} · {{ nodeStatus }}</small>
            <div class="node-name">
              <h3 :title="current?.key==='auto' ? tr('自动选择') : nodeLabel(current?.name)">{{ current?.key==='auto' ? tr('自动选择') : current ? displayNodeName(current.name) : tr('尚未选择节点') }}</h3>
              <LatencyTag v-if="route" :ms="dashboardDelays[route.key]"/>
            </div>
            <p v-if="current">{{ current.protocol }} · {{ current.key==='auto' ? strategySource : current.source }}</p>
          </div>
          <ProxyModes :mode="mode" :modes="modes" :disabled="!available || !!action" @change="command('mode',$event)" />
        </div>
        <div class="node-extra" :inert="pinned">
          <div v-if="automatic && items.length" class="strategy-info">
            <span>{{ autoPlan.count }} {{ tr('个候选节点','candidate nodes') }}</span>
            <button class="refresh" v-if="state.current?.key!=='auto'" :disabled="!autoPlan.count || !!action" @click="command('select','auto')">{{ tr('恢复自动选择') }}</button>
            <button class="refresh" @click="emit('navigate','subscriptions')">{{ tr('策略设置') }}</button>
          </div>
          <p v-if="otherConnection" class="hint">{{ tr('当前连接仍使用「') }}{{ state.current.key==='auto' ? strategySource : state.current.source }}{{ tr('」，选择新节点后切换。') }}</p>
          <p v-else-if="state.selectionWarning" class="warn">{{ state.selectionWarning }}</p>
        </div>
      </StickyCard>
      <ConnectionCard v-if="page === 'dashboard'" :state="state" :stats="traffic" :action="action" :available="available"
        :status="status" v-model:method="method" :pinned="pinned" :mode="mode" :modes="modes" :system-ports="systemPorts"
        @command="command" />
      <Dashboard v-if="page === 'dashboard'" :state="state" :stats="chart" :system-ports="systemPorts"
        :plan="highlighted" :route="route" :delays="dashboardDelays" :busy="!!busy || !!action" :testing="testing"
        @select="command('select',$event)" @measure="measure([$event])" @refresh="run('refresh',$event)"
        @navigate="emit('navigate',$event)" />
      <TrafficPanel :scrolled="scrolled" @top="scrollTop" v-if="page === 'traffic'" :stats="traffic" :running="state.running"
        @notify="emit('notify', $event)" @nodes="emit('navigate', 'nodes')" />
      <template v-if="page === 'subscriptions' && busy !== 'list'">
        <Transition name="entry">
          <div v-if="items.length" v-show="!planFilter" class="plan-wrap">
            <div><StrategyCard :plans="availablePlans" :nodes="availableNodes" :active="automatic" :settings="settings" :targets="targets" :state="state"
              :samples="strategySamples" :tested="tested" :available="available"
              :disabled="!!busy || !!action || testing || !api?.strategy" @apply="run('strategy',$event)"
              @detect="command('delay',{scope:'strategy',...$event})" @cancel="command('cancel')" /></div>
          </div>
        </Transition>
        <TransitionGroup tag="div" name="plan" class="plan-grid" @before-leave="pinLeavingCard">
          <form v-if="showForm" key="import" class="box import" @submit.prevent="run('import')">
            <div class="group-title">
              <Link2 :size="16"/><h3>{{ tr('导入订阅') }}</h3>
              <button v-if="items.length" type="button" class="icon-btn end" :aria-label="tr('取消添加')" :disabled="adding" @click="toggleForm(false)"><X :size="16"/></button>
            </div>
            <label>{{ tr('订阅链接','URL') }}
              <span class="url-field">
                <input ref="linkInput" v-model="url" :type="reveal ? 'text' : 'password'" :placeholder="tr('粘贴 Clash 订阅链接')"
                  autocomplete="off" spellcheck="false" required maxlength="8192" :disabled="adding" />
                <button type="button" class="icon-btn" :aria-label="reveal ? tr('隐藏链接') : tr('显示链接')" @click="reveal = !reveal">
                  <component :is="reveal ? EyeOff : Eye" :size="15" />
                </button>
              </span>
            </label>
            <label>{{ tr('订阅名称','Name') }}
              <input v-model="alias" maxlength="48" :placeholder="tr('可选，留空使用订阅标题或域名','Optional, defaults to title or domain')" autocomplete="off" :disabled="adding" />
            </label>
            <div class="import-actions">
              <span v-if="/^http:\/\//i.test(url.trim())" class="warn">{{ tr('HTTP 链接会明文传输订阅信息，建议使用 HTTPS。') }}</span>
              <span v-else class="protection"><LockKeyhole :size="13"/>{{ api ? tr('链接在本机加密保存，不会启用系统代理。') : tr('请在 Manta 桌面客户端中导入订阅。') }}</span>
              <button class="primary" :disabled="!api || !!busy || !url.trim()">
                <LoaderCircle v-if="adding" class="spin" :size="14"/>{{ adding ? tr('正在导入…') : tr('导入') }}
              </button>
            </div>
          </form>
          <section v-for="s in matchingPlans" :key="s.id" class="box plan" :class="{chosen:s.id===activeId}">
            <button class="choose-plan" :title="s.host && s.host !== s.name ? s.name + ' · ' + s.host : s.name"
                :aria-label="tr('选择订阅 ')+s.name" :aria-pressed="s.id===activeId"
                :disabled="s.id===activeId || !!busy || !!action || testing" @click="run('activate',s.id)"></button>
            <div class="plan-head">
              <span class="feed"><Rss :size="16" /></span>
              <div class="summary">
                <div class="plan-title">
                  <b :title="s.name">{{ s.name }}</b><Check v-if="s.id===activeId" :size="14"/>
                  <span class="node-total">{{ s.nodes.length }} {{ tr('个节点') }}</span>
                </div>
                <small v-if="s.description || (s.host && s.host!==s.name)" :title="s.description || s.host">{{ s.description || s.host }}</small>
              </div>
              <div class="plan-tools">
                <button class="icon-btn edit" :title="tr('编辑订阅')" :aria-label="tr('编辑订阅 ') + s.name" :disabled="!!busy" @click="edit(s.id)"><Pencil :size="14" /></button>
                <button v-if="s.type !== 'local'" class="icon-btn update" :title="tr('更新订阅')" :aria-label="tr('更新订阅 ') + s.name" :disabled="!!busy" @click="run('refresh', s.id)">
                  <RefreshCw :size="14" :class="{spin: busy === s.id}" />
                </button>
                <button class="icon-btn" :title="tr('移除订阅')" :aria-label="tr('移除订阅 ') + s.name" :disabled="!!busy" @click="askRemove(s)"><Trash2 :size="14" /></button>
              </div>
            </div>
            <div class="quota">
              <span>{{ tr('已用') }} <strong>{{ formatBytes(s.usage.used) }}</strong><template v-if="s.usage.total"> / {{ formatBytes(s.usage.total) }}</template></span>
              <span v-if="percentage(s.usage) != null" class="end">{{ tr('剩余') }} {{ formatBytes(Math.max(0, s.usage.total - s.usage.used)) }}</span>
              <span v-else-if="s.usage.used != null" class="end">{{ tr('总量未提供') }}</span>
            </div>
            <progress v-if="percentage(s.usage) != null" :aria-label="tr('套餐用量')" max="100" :value="percentage(s.usage)" />
            <div class="metrics">
              <span v-if="s.usage.upload != null" :title="tr('上传')"><ArrowUp :size="13" :aria-label="tr('上传')" />{{ formatBytes(s.usage.upload) }}</span>
              <span v-if="s.usage.download != null" :title="tr('下载')"><ArrowDown :size="13" :aria-label="tr('下载')" />{{ formatBytes(s.usage.download) }}</span>
            </div>
            <div class="dates">
              <span>{{ tr('更新于') }}</span><span>{{ updatingId === s.id ? tr('自动更新中…') : formatDate(s.updatedAt) }}</span>
              <span :class="{expired:expired(s)}">{{ expired(s) ? tr('已过期') : tr('到期时间') }}</span><span class="expiry">{{ formatDate(s.usage.expiresAt) }}</span>
            </div>
            <p v-if="s.skipped || s.external" class="warn">{{ tr('已跳过') }} {{ s.skipped }} {{ tr('个未识别条目和') }} {{ s.external }} {{ tr('个外部节点源。') }}</p>
            <p v-if="!s.revision" class="warn">{{ tr('旧版订阅缺少连接参数，点击刷新图标后可选择节点和测试延迟。') }}</p>
            <p v-if="autoErrors[s.id]" class="warn">{{ tr('自动更新失败，已保留原订阅，15 分钟后重试。') }}{{ tr(autoErrors[s.id]) }}</p>
          </section>
        </TransitionGroup>
        <p v-if="planFilter && !matchingPlans.length" class="hint" role="status">{{ tr('没有匹配的订阅','No matching subscriptions') }}</p>
      </template>
      <template v-if="page === 'nodes' && busy !== 'list'">
        <p v-if="outdated" class="problem">{{ tr('旧版订阅需在「订阅管理」中更新一次才能连接和测速。') }}</p>
        <div v-if="!items.length" class="placeholder">
          <Waypoints :size="30" /><h3>{{ tr('暂无节点') }}</h3>
          <button class="primary" @click="emit('navigate','subscriptions')">{{ tr('去导入订阅') }}<ChevronRight :size="15" /></button>
        </div>
        <template v-else>
          <NodeCards :nodes="rows" :current="current?.key" :grouped="automatic" :switching="switching" :delays="nodeDelays"
            :testing="state.testing" :available="available && !action && !busy" :disabled="!available || !!action || !!busy"
            @select="command('select', $event)" @delay="measure" />
        </template>
      </template>
    </div>
    </div>
    <ListDock v-if="page==='subscriptions' && !showForm" v-model:query="planSearch"
      :name="tr('订阅','Subscriptions')" :placeholder="tr('搜索订阅、描述或域名','Search name, description or domain')">
      <template #actions>
        <button class="add-plan frost" :disabled="!!busy" @click="toggleForm(true)">
          <Plus :size="16"/>{{ tr('添加订阅') }}
        </button>
      </template>
    </ListDock>
    <Transition name="dashboard-lift">
      <button v-if="page==='dashboard' && scrolled" class="dashboard-top frost" :aria-label="tr('返回顶部')" :title="tr('返回顶部')" @click="scrollTop(true)"><BackTop :size="17"/></button>
    </Transition>
    <ListDock v-if="page==='nodes' && items.length" :name="tr('节点')" :placeholder="tr('搜索地区、节点或地址')" :title="tr('筛选与测速')"
      v-model:query="search" v-model:index="pageIndex" :size="pageSize" :count="results.length" :unit="tr('个节点')"
      :scrolled="scrolled" :filtered="!!protocol" @top="scrollTop" @clear="protocol=''">
        <template #actions>
            <button class="test-page frost" :disabled="!available || (!testing && (!pageKeys.length || !!action || !!busy))"
              :title="tr('通过所选节点访问测速地址，最多同时测试 4 个节点')"
              @click="testing ? command('cancel') : measure(pageKeys)">
              <LoaderCircle v-if="testing" class="spin" :size="15" /><Activity v-else :size="15" />
              {{ testing ? tr('取消 ') + tested + '/' + state.testing.length : tr('测试本页') }}
            </button>
        </template>
          <label>{{ tr('协议') }}<select v-model="protocol" :aria-label="tr('筛选协议')">
            <div class="picker-scroll">
              <option value="">{{ tr('全部协议') }}</option><option v-for="p in protocols" :key="p">{{ p }}</option>
            </div>
          </select></label>
          <label>{{ tr('测速地址') }}<select v-model="target" :aria-label="tr('测速地址')" :disabled="testing">
            <div class="picker-scroll">
              <option v-for="(label,key) in targets" :value="key" :key="key">{{ label }}</option>
            </div>
          </select></label>
          <label>{{ tr('测速方式') }}<select v-model="unified" :aria-label="tr('测速方式')" :disabled="testing || state.tun"
            :title="state.tun ? tr('TUN 使用运行中内核的统一延迟','TUN uses unified delay from the running core') : tr('统一延迟尝试复用连接，首次延迟包含建连时间')">
            <div class="picker-scroll">
              <option :value="true">{{ tr('统一延迟') }}</option><option :value="false">{{ tr('首次延迟') }}</option>
            </div>
          </select></label>
    </ListDock>
    <SubscriptionEditor v-if="editor" :initial="editor" @saved="saved" @close="editor=null" />
    <dialog ref="removeDialog" :aria-label="tr('移除订阅')">
      <h2>{{ tr('移除订阅') }}</h2>
      <p>{{ tr('确定从本机移除「') }}{{ removal?.name }}{{ tr('」及其节点吗？服务商账户不受影响。') }}</p>
      <div class="actions">
        <button @click="removeDialog.close()">{{ tr('取消') }}</button>
        <button class="primary" @click="removeDialog.close(); run('remove', removal.id)">{{ tr('确认移除') }}</button>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.page-scroll { height:100%; overflow:auto; scroll-padding-bottom:88px }
.panel.subscriptions { container-type:inline-size; position:relative; min-width: 0; overflow:hidden; font-variant-numeric: tabular-nums }
.subscriptions .details {
  max-width:960px;
  transition:padding-bottom .28s cubic-bezier(.22,.75,.28,1);
}
.details:is(.nodes,.rules,.traffic,.subscriptions) {
  padding-bottom:var(--list-bottom,calc(var(--dock-gap) + var(--dock-size) + 8px));
}
.page-scroll:has(.topology) { overflow:hidden; scrollbar-gutter:auto }
.subscriptions .details.traffic:has(.topology) { padding:0; width:100%; max-width:none; height:100%; gap:0 }
@container (max-width:580px) {
  .subscriptions:has(.dock .pager) .page-scroll { scroll-padding-bottom:106px }
  .subscriptions:has(.dock .pager) .details { padding-bottom:var(--list-bottom,106px) }
}
/* The traffic window clears the 960px content column at this width. */
@container (min-width:1400px) {
  .details:is(.nodes,.rules,.traffic,.subscriptions) { --list-bottom:initial }
}
#list-tools { position:absolute; inset:0; z-index:2; pointer-events:none }
.dashboard-top,.add-plan { height:var(--dock-size); border-radius:14px }
.dashboard-top { position:absolute; bottom:var(--dock-inset); right:var(--dock-inset); width:var(--dock-size) }
.add-plan { z-index:2; --glass-color:light-dark(#ffffffe8,#292929eb); padding-inline:16px; font-weight:550 }
.add-plan:hover:enabled { color:var(--ink); background-color:light-dark(#ffffffcc,#383838cc) }
.dashboard-lift-enter-active,.dashboard-lift-leave-active { transition:opacity .18s, transform .22s }
.dashboard-lift-enter-from,.dashboard-lift-leave-to { opacity:0; transform:translateY(6px) scale(.85) }
.details:is(.dashboard,.nodes) {
  --dashboard-gap:clamp(14px,2vh,20px);
  padding-top:var(--dashboard-gap);
  overflow-anchor:none;
}
.details.dashboard { padding-bottom:var(--list-bottom,58px) }
.page-scroll:has(> .dashboard, > .nodes) { scroll-padding-top:90px }
/* Once the scroll-to-top button fits beside the cards, match the top inset. */
@container (min-width:1040px) {
  .details.dashboard { padding-bottom:var(--list-bottom,var(--dashboard-gap)) }
}
.current-node { padding:0 18px }
.node-info {
  display:flex; gap:14px; align-items:center; height:100px; pointer-events:auto;
  color:var(--muted); font-size:12px; transition:transform .32s var(--ease);
}
.node-info img { flex:none; border-radius:5px; object-fit:cover }
.node-meta { flex:1; min-width:0; display:grid; grid-template-rows:18px 28px 18px; align-items:center }
.node-name { display:flex; min-width:0; align-items:center; gap:8px }
.node-name h3 { color:var(--ink); font-size:16px }
.node-meta :is(h3,small,p) { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.node-meta small,.node-meta p,.node-extra { font-size:12px; transition:opacity .18s,transform .3s var(--ease) }
.node-extra:not(:empty) { padding-bottom:16px; pointer-events:auto }
.strategy-info { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--secondary); flex-wrap:wrap }
.strategy-info span { margin-right:auto }
.pinned .node-info { transform:translateY(-19px); pointer-events:none }
.pinned .node-name,.pinned .toggle { pointer-events:auto }
.pinned .node-meta :is(small,p),.pinned .node-extra { opacity:0; pointer-events:none; transform:translateY(-5px) }
@container (max-width:545px) {
  .node-info { gap:9px }
  .node-info :deep(.toggle button) { padding-inline:7px; gap:4px }
}
.box { min-width:0; position:relative; border:1px solid var(--line); border-radius:13px; padding:14px }
.import { display:grid; align-content:space-between; gap:8px }
.import .group-title { height:24px; margin:0; gap:7px }
.import h3 { font-size:14px }
.import .icon-btn { width:26px; height:26px; border-radius:7px }
.import label { display:grid; grid-template-columns:4em minmax(0,1fr); align-items:center; gap:9px; font-size:12px }
.import input { min-width:0; margin:0; padding:0 10px; height:32px; font-size:13px }
.import input::placeholder { font-size:12px }
.url-field { position:relative; min-width:0 }
.url-field button { position:absolute; top:3px; right:4px }
.url-field input { padding-right:32px }
.import-actions, .plan-head, .quota, .metrics { display: flex; align-items: center; gap: 10px }
.import-actions { justify-content:space-between }
.import-actions .primary { height:30px; padding-inline:14px; border-radius:8px; font-size:12px; flex:none }
.import-actions .protection,.import-actions .warn { font-size:11px; margin:0; line-height:1.35 }
.import-actions .protection svg { flex:none }
.problem, .warn, .hint, .metrics { font-size: 12px; color: var(--muted) }
.problem { padding: 11px 15px; background: var(--warning-bg); border-radius: 10px; font-size: 13px }
.warn { margin-top: 10px }
.problem, .warn, .expired { color: var(--warning) }
.feed { display:grid; place-items:center; border-radius:9px; width:31px; height:31px; background:var(--soft) }
.plan-head { gap:8px }
.plan-head b { font-size:14px; font-weight:600 }
.plan-head small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--muted); font-size:11px }
.plan-title svg,.node-total { flex:none }
.node-total { border-radius:6px; padding:1px 5px; font-size:10px; color:var(--secondary); background:var(--soft); white-space:nowrap }
.plan-head .icon-btn:last-child:hover:enabled { color: var(--danger) }
.quota { margin:14px 0 6px; color:var(--secondary); gap:2px 6px; font-size:12px; flex-wrap:wrap }
.quota strong { color: var(--ink); font-weight: 600 }
.end { margin-left: auto }
progress { width:100%; display:block; border:0; height:5px; appearance:none }
progress::-webkit-progress-bar { background: var(--soft); border-radius: 6px }
progress::-webkit-progress-value { background: var(--accent); border-radius: 6px }
.metrics { margin-top:6px; gap:4px 8px; flex-wrap:wrap }
.metrics span { display:inline-flex; align-items:center; gap:2px }
.dates { display:grid; grid-template-columns:1fr auto; gap:2px 8px; margin-top:8px; color:var(--muted); font-size:12px }
.dates span:nth-child(even) { text-align:right }
.plan-wrap { display:grid; grid-template-rows:1fr }
.plan-wrap > div { overflow:hidden; min-height:0 }
.entry-enter-active, .entry-leave-active {
  transition:grid-template-rows .27s ease, opacity .19s ease, transform .24s ease;
}
.entry-leave-active { pointer-events:none }
.entry-enter-from, .entry-leave-to { grid-template-rows:0fr; opacity:0; transform:translateY(-7px) scale(.99) }
.plan-grid {
  position:relative; display:grid; gap:12px;
  grid-template-columns:repeat(auto-fill,minmax(min(100%,max(300px,(100% - 12px) / 2)),1fr));
}
.plan-grid:empty { display:none }
.plan { transition:border-color .24s,background-color .24s }
.plan-move,.plan-enter-active { transition:transform .28s cubic-bezier(.22,.75,.28,1),opacity .2s }
.plan-leave-active { position:absolute; transition:transform .18s ease-in,opacity .15s }
.plan-enter-from,.plan-leave-to { opacity:0; transform:translateY(-7px) scale(.97) }
.plan-title { display:flex; gap:5px; align-items:center; min-width:0 }

.choose-plan,.choose-plan:hover:enabled { position:absolute; inset:0; width:100%; height:100%; border-radius:inherit; background:transparent }
.plan:has(.choose-plan:enabled:hover) { border-color:var(--faint) }
.plan-tools { position:relative; z-index:1; display:flex; margin-right:-5px }
.plan-tools .icon-btn { width:26px; height:28px; border-radius:7px }
.placeholder { display: grid; justify-items: center; gap: 18px; padding-block: 11vh; color: var(--secondary) }
.test-page { height:var(--dock-size); border-radius:14px; padding-inline:12px; font-size:12px }
@container (max-width:560px) {
  .test-page { padding-inline:8px }
  .test-page svg:not(.spin) { display:none }
}
.toggle button { padding-inline:13px }
dialog p { overflow-wrap: anywhere }
@media (max-width: 1000px) {
  .box { padding: 16px }
}
</style>
