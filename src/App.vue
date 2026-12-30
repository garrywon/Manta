<script setup>
import { language, tr } from './i18n.js'
import { computed, onMounted, onUnmounted, ref, shallowRef, nextTick, watch } from 'vue'
import { Activity, LayoutDashboard, ListFilter, ArrowRight, PanelLeft, Menu, Monitor, Settings2, ChevronDown, CircleCheck, Rss, Waypoints,
  EthernetPort, Globe2, RefreshCw, RotateCcw, ShieldCheck, X,
  AlertTriangle, LoaderCircle, Cable, LockKeyhole, Server } from 'lucide-vue-next'
import { differences, labels, validate } from '../electron/config.mjs'
import { sample } from './preview'
import { profileShortcuts } from './profiles.mjs'
import QuickProfiles from './QuickProfiles.vue'
import OperationStatus from './OperationStatus.vue'
import { simpleMode } from './motion.js'
import AboutDialog from './AboutDialog.vue'
import WindowControls from './WindowControls.vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import TrafficFloat from './TrafficFloat.vue'
import GlassFilter from './GlassFilter.vue'
import { floating, theme, themes, trafficStyle } from './appearance.js'
const trafficStats = shallowRef(null)
const proxyActive = ref('')

const subscriptionsReady = ref(false)
const adaptersReady = ref(false)
const bridge = window.network
const themeLabel = computed(() => tr('切换到') + tr(themes[themes[theme.value].next].label) + tr('主题'))
const adapters = ref([])
const selected = ref(null)
const drafts = ref({})
const current = computed(() => adapters.value.find(a => a.id === selected.value))
const form = computed(() => drafts.value[selected.value])
const errors = computed(() => form.value ? validate(form.value) : {})
const changes = computed(() => current.value ? differences(current.value.config, form.value) : [])
const loading = ref(false)
const applying = ref(false)
const stage = ref('')
const changeSummary = ref('')
const applyingName = ref('')
const unsubscribe = bridge?.onProgress?.(value => {
  if (applying.value) stage.value = value
})
onUnmounted(() => unsubscribe?.())
const readError = ref('')
const message = ref(null)
watch(message, (notice, _, onCleanup) => {
  if (!notice) return
  const timer = setTimeout(() => { message.value = null }, 1500)
  onCleanup(() => clearTimeout(timer))
})
const modal = ref(null)
const dialog = ref()
const collapsed = ref(false)
const viewport = ref(window.innerWidth)
const minSide = computed(()=>Math.max(176, Math.min(216, viewport.value - 504)))
const navigation = ref(null)
const menuOpen = ref(false)
const toggleLabel = computed(()=>floating.value ? (menuOpen.value ? tr('关闭菜单') : tr('打开菜单')) :
  collapsed.value ? tr('展开侧栏') : tr('收起侧栏'))
watch(floating,()=>{
  menuOpen.value=false
  collapsed.value=false
})
const maxSide = computed(() => Math.max(minSide.value, Math.min(460, viewport.value - 620)))
const preferredSide = ref(Number(localStorage.getItem('manta.sidebarWidth')) || 0)
const side = computed(() => Math.round(Math.min(maxSide.value, Math.max(minSide.value,
  preferredSide.value || Math.min(304, Math.max(252, viewport.value * .24))))))
const resizing = ref(false)
let grabOffset = 0
function beginResize(event) {
  if (event.button !== 0 || !event.isPrimary) return
  grabOffset = event.clientX - side.value
  event.currentTarget.setPointerCapture(event.pointerId)
  resizing.value = true
}
function resizeSide(event) {
  const edge = event.currentTarget
  edge.style.setProperty('--pointer-y', (event.clientY - edge.getBoundingClientRect().top) + 'px')
  if (resizing.value && event.isPrimary) {
    preferredSide.value = Math.min(maxSide.value, Math.max(minSide.value, event.clientX - grabOffset))
  }
}
function saveSide(value) {
  resizing.value = false
  preferredSide.value = value ? Math.min(maxSide.value, Math.max(minSide.value, value)) : 0
  localStorage.setItem('manta.sidebarWidth', String(preferredSide.value))
}
const resizeViewport = () => { viewport.value = window.innerWidth }
onMounted(() => window.addEventListener('resize', resizeViewport))
onUnmounted(() => window.removeEventListener('resize', resizeViewport))
const startPage = ref(localStorage.getItem('manta.startPage') || 'network')
watch(startPage, value => localStorage.setItem('manta.startPage',value))
const vpnCounts = ref({ subscriptions: 0, nodes: 0 })
const pageTitles = computed(() => ({ dashboard:tr('连接管理'), subscriptions: tr('订阅管理'), nodes: tr('代理节点'), rules:tr('规则列表'), traffic: tr('流量连接'), settings:tr('代理设置'), appearance:tr('界面设置'), network:tr('网络适配器') }))
const navPages = { dashboard:LayoutDashboard, subscriptions: Rss, nodes: Waypoints, rules:ListFilter, traffic: Activity, settings:Settings2, appearance:Monitor, network:EthernetPort }
const page = ref(Object.hasOwn(navPages, startPage.value) ? startPage.value : 'network')
const navIndex = computed(() => Object.keys(navPages).indexOf(page.value))
const needsAdapters = page.value === 'network'
const booting = computed(() => !subscriptionsReady.value || (needsAdapters && !adaptersReady.value))
function navigate(key) {
  if (floating.value) navigation.value?.hidePopover()
  if (applying.value || page.value === key) return
  page.value = key
  message.value = null
}
const detailsPane = ref()
const stopNavigation = window.windowControls?.onNavigate?.(key=>{
  if (Object.hasOwn(navPages,key)) navigate(key)
})
onUnmounted(()=>stopNavigation?.())

const status = a => ({ Up: tr('已连接'), Disabled: tr('已禁用'), Disconnected: tr('未连接') })[a.status] || tr('不可用')
const groups = computed(() => [
  { title: tr('IP 地址设置'), key: 'ipMode', icon: Globe2, fields: ['ip','mask','gateway'] },
  { title: tr('DNS 服务器设置'), key: 'dnsMode', icon: Server, fields: ['primary','secondary'] }
])
const modes = computed(() => ({ auto: tr('自动获取'), manual: tr('手动设置') }))
const dirty = a => differences(a.config, drafts.value[a.id]).length > 0
const show = (key, value) => key.endsWith('Mode') ? modes.value[value] : value || tr('未设置')
const optional = key => key === 'gateway' || key === 'secondary'
const display = (key, c) => {
  if (['ip','mask','gateway'].includes(key) && c.ipMode === 'auto') return tr('自动获取')
  if (['primary','secondary'].includes(key) && c.dnsMode === 'auto') return tr('自动获取')
  return show(key, c[key])
}

async function load(keepOthers = false, resetId = selected.value) {
  loading.value = true
  readError.value = ''
  if (!keepOthers) message.value = null
  try {
    const data = bridge ? await bridge.list() : structuredClone(sample)
    const priority = a => a.defaultRoute ? 0 : a.type === 'ethernet' ? 1 : a.type === 'wifi' ? 2 : a.type === 'bluetooth' ? 4 : 3
    data.sort((a,b) => priority(a) - priority(b) || a.name.localeCompare(b.name))
    const fresh = {}
    for (const a of data) {
      const old = adapters.value.find(item => item.id === a.id)
      fresh[a.id] = keepOthers && old && old.id !== resetId && !a.blocked &&
        !differences(old.config, a.config).length ? drafts.value[a.id] : { ...a.config }
    }
    adapters.value = data
    drafts.value = fresh
    if (!current.value) selected.value = data[0]?.id ?? null
    if (!data.length) readError.value = tr('没有找到网络适配器，请连接设备后刷新。')
  } catch {
    readError.value = tr('无法读取网卡。请检查 Windows 网络管理服务和 PowerShell 是否可用，然后重试。')
  } finally { loading.value = false }
}

async function open(type) {
  modal.value = type
  await nextTick()
  dialog.value.showModal()
}

function close() {
  dialog.value?.close()
  modal.value = null
}
function refresh() {
  if (adapters.value.some(dirty)) open('refresh')
  else load()
}
function reset() {
  drafts.value[selected.value] = { ...current.value.config }
  message.value = null
}
function select(id) {
  navigate('network')
  if (selected.value === id) return
  selected.value = id
  if (detailsPane.value) detailsPane.value.scrollTop = 0
  message.value = null
}
async function apply(target = form.value, adapter = current.value) {
  if (!bridge || applying.value || loading.value || adapter.blocked ||
      !differences(adapter.config, target).length || Object.keys(validate(target)).length) return
  close()
  applyingName.value = adapter.name
  const before = adapter.config
  const changed = differences(before, target)
  changeSummary.value = changed.length === 1 && changed[0] === 'gateway'
    ? `${tr('网关')} ${before.gateway || tr('未设置')} → ${target.gateway || tr('未设置')}`
    : changed.map(k => tr(labels[k])).join('、')
  stage.value = 'authorize'
  applying.value = true
  message.value = null
  let result
  try {
    result = await bridge.apply(adapter.id, { ...target })
  } catch {
    result = { ok: false, message: tr('未能确认应用结果，请检查网络属性。') }
  } finally {
    message.value = result
    await load(true, adapter.id)
    applying.value = false
  }
  return result
}

function syncTray() {
  if (!bridge?.setTray) return
  const status = loading.value ? tr('正在读取网卡…') : applying.value
    ? (stage.value === 'confirming' ? tr('等待确认连接…') : tr('正在应用配置…')) : ''
  const groups = []
  if (!status && !readError.value) {
    for (const a of adapters.value) {
      try {
        const items = profileShortcuts(localStorage, a)
        if (items.length) groups.push({ id: a.id, items, dirty: dirty(a) })
      } catch { /* A damaged profile on one adapter must not hide other adapters. */ }
    }
  }
  bridge.setTray({ language:language.value, status, groups, readFailed: !!readError.value })
}
watch([language, adapters, loading, applying, stage, readError, () => adapters.value.map(dirty).join()], syncTray)

async function runTrayAction(item) {
  if (loading.value || applying.value) return
  if (document.querySelector('dialog[open]')) return tr('请先处理 Manta 窗口中的对话框。')
  if (item) {
    const previous = adapters.value.find(a => a.id === item.id)
    if (!previous || dirty(previous)) return tr('请先处理该网卡未提交的编辑。')
  }
  // Re-read the live IP, mask and DNS before resolving the clicked shortcut.
  await load(true, null)
  if (readError.value) return readError.value
  if (!item) return tr('已刷新网卡。')
  const adapter = adapters.value.find(a => a.id === item.id)
  if (!adapter || dirty(adapter) || document.querySelector('dialog[open]')) return tr('网卡或编辑状态已变化，请重试。')
  const shortcut = profileShortcuts(localStorage, adapter).find(p => p.name === item.name)
  if (!shortcut?.target || !item.target || differences(shortcut.target,item.target).length)
    return tr('快捷配置已变化，请重新选择。')
  if (shortcut.active) return tr('已在使用该配置。')
  if (!shortcut.enabled) return tr('此网卡暂时无法切换配置。')
  const result = await apply(shortcut.target, adapter)
  return result?.ok ? adapter.name + tr(' 已切换到「') + shortcut.name + tr('」') : tr(result?.message) || tr('配置未切换。')
}
const stopTray = bridge?.onTrayAction?.(async item => {
  let summary
  try { summary = await runTrayAction(item) }
  catch { summary = tr('无法完成托盘操作，请检查网卡和保存的配置。') }
  if (summary) bridge.trayResult(summary)
})
onUnmounted(() => stopTray?.())
onMounted(async () => {
  await load()
  adaptersReady.value = true
})
</script>

<template>
  <GlassFilter v-if="!simpleMode"/>
  <Transition name="splash" appear>
    <div v-if="booting" class="splash" role="status" :aria-label="tr('正在启动 Manta')">
      <span aria-hidden="true"></span>
    </div>
  </Transition>
  <header class="bar" :inert="booting">
      <button class="icon-btn sidebar-toggle" :title="toggleLabel"
        :aria-label="toggleLabel" :aria-expanded="floating ? menuOpen : !collapsed"
        aria-controls="adapter-list" :popovertarget="floating ? 'adapter-list' : null"
        @click="!floating && (collapsed = !collapsed)">
        <span class="manta-mark" :data-proxy="proxyActive" :class="{active:proxyActive}" aria-hidden="true"></span>
        <component :is="floating ? Menu : PanelLeft" :size="18" aria-hidden="true" />
      </button>
      <AboutDialog :proxy="proxyActive"/>
      <TrafficFloat v-if="trafficStyle==='header'" :stats="trafficStats" top />
      <div class="spacer"></div>
      <span v-if="!bridge" class="demo">{{ tr('演示模式 · 不写入系统') }}</span>
      <button class="icon-btn theme" :title="tr(themes[theme].label) + ' · ' + themeLabel" :aria-label="themeLabel" @click="theme = themes[theme].next">
        <component :is="themes[theme].icon" :key="theme" :size="17" />
      </button>
      <WindowControls />
  </header>

  <main :inert="booting">
    <Transition name="toast">
      <div v-if="message" role="status" class="toast" :class="{ warning: !message.ok }">
        <component :is="message.ok ? CircleCheck : AlertTriangle" :size="17" />
        <span>{{ tr(message.message) }}</span>
        <button class="icon-btn" :aria-label="tr('关闭通知')" @click="message = null"><X :size="14" /></button>
      </div>
    </Transition>
    <div class="layout" :class="{ collapsed:collapsed || floating, resizing }" :style="{ '--side': side + 'px' }">
      <aside id="adapter-list" ref="navigation" :class="{'floating-glass':floating}" :popover="floating ? 'auto' : null"
        @toggle="menuOpen=$event.newState==='open'" :inert="!floating && collapsed" :aria-hidden="!floating && collapsed">
        <div class="sidebar-content">
        <div class="side-scroll">
        <nav class="vpn-nav" :aria-label="tr('主导航')" :style="{ '--nav-index': navIndex }">
          <button v-for="(icon,key) in navPages" :key="key" :aria-label="pageTitles[key]"
            :aria-pressed="page === key" :disabled="applying" @click="navigate(key)">
            <component :is="icon" :size="18" />{{ pageTitles[key] }}
            <i v-if="key === 'network' && adapters.some(dirty)" class="pending" :title="tr('有未应用的更改')"></i>
            <span v-if="vpnCounts[key]">{{ vpnCounts[key] }}</span>
          </button>
        </nav>
        </div>
        <div v-if="!floating" class="side-grip" role="separator" tabindex="0" :aria-label="tr('调整侧栏宽度')" aria-orientation="vertical"
          :aria-valuemin="minSide" :aria-valuemax="maxSide" :aria-valuenow="side" :aria-description="tr('拖动调整宽度，双击复原')"
          @pointerenter="resizeSide" @pointerdown="beginResize" @pointermove="resizeSide" @lostpointercapture="saveSide(side)"
          @dblclick="saveSide(0)" @keydown.left.prevent="saveSide(side-12)" @keydown.right.prevent="saveSide(side+12)"
          @keydown.home.prevent="saveSide(minSide)" @keydown.end.prevent="saveSide(maxSide)"></div>
        </div>
      </aside>
      <TrafficFloat v-if="trafficStyle==='window'" :stats="trafficStats" :compact="floating || collapsed" />

      <SubscriptionPanel @ready="subscriptionsReady = true" v-show="page !== 'network' && !applying" :page="page"
        v-model:start-page="startPage" :pages="pageTitles"
        @navigate="navigate" @counts="vpnCounts = $event" @notify="message = $event" @traffic="trafficStats = $event" @proxy-active="proxyActive = $event" />
      <div v-if="applying || (page === 'network' && (!current || readError))" class="empty panel">
        <OperationStatus v-if="applying && !loading" :stage="stage" :name="applyingName" :change="changeSummary" />
        <template v-else-if="loading"><LoaderCircle class="spin" /><p aria-live="polite">{{ applying ? tr('正在刷新网卡，读取最终配置…') : tr('正在读取网络适配器…') }}</p></template>
        <template v-else><Cable /><p>{{ tr(readError) }}</p><button class="primary" @click="refresh">{{ tr('重新读取') }}</button></template>
      </div>
      <template v-else-if="page === 'network' && current">
        <article class="panel" ref="detailsPane">
          <div class="details" :key="current.id">
            <div class="identity">
              <div class="title">
                <div class="line">
                  <h2 class="adapter-picker">
                    <span>{{ current.name }}</span><ChevronDown :size="17" />
                    <select :aria-label="tr('选择网络适配器')" :value="selected" :disabled="loading" @change="select(adapters[$event.target.selectedIndex].id)">
                      <div class="picker-scroll">
                        <option v-for="a in adapters" :key="a.id" :value="a.id">
                          {{ a.name }} · {{ status(a) }}{{ a.config.ip ? ' · ' + a.config.ip : '' }}{{ a.blocked ? tr(' · 只读') : '' }}{{ dirty(a) ? tr(' · 已编辑') : '' }}
                        </option>
                      </div>
                    </select>
                  </h2>
                  <span class="badge" :class="{ connected: current.status === 'Up' }"><i :class="{ up: current.status === 'Up' }"></i>{{ status(current) }}</span>
                </div>
                <p>{{ current.description }}</p>
              </div>
              <span class="meta"><span v-if="current.defaultRoute">{{ tr('默认路由 ·') }} </span>{{ tr('接口 #') }}{{ current.index }}</span>
              <button class="refresh" :disabled="loading" @click="refresh">
                <RefreshCw :size="14" :class="{ spin: loading }" />{{ loading ? tr('正在读取…') : tr('刷新网卡') }}
              </button>
            </div>

            <QuickProfiles :adapter="current" :draft="form" :loading="loading" :demo="!bridge" @switch="apply" @changed="syncTray" />
            <fieldset v-for="g in groups" :key="g.key" :disabled="!!current.blocked || loading">
              <div class="group-title">
                <component :is="g.icon" :size="19" /><h3>{{ g.title }}</h3>
                <div class="toggle" role="group" :aria-label="g.title">
                  <button v-for="(text,mode) in modes" :key="mode" :aria-pressed="form[g.key] === mode"
                    @click="form[g.key] = mode">{{ text }}</button>
                </div>
              </div>
              <div class="fields" :key="form[g.key]">
                <label v-for="key in g.fields" :key="key">
                  <span>{{ tr(labels[key]) }}<em v-if="optional(key)">{{ tr('（可选）') }}</em></span>
                  <input :value="form[g.key] === 'manual' ? form[key] : (current.config[g.key] === 'auto' ? current.config[key] : '')"
                    @input="form[key] = $event.target.value.trim()" :aria-label="tr(labels[key])" :aria-invalid="!!errors[key]"
                    maxlength="15" autocomplete="off" spellcheck="false"
                    :placeholder="form[g.key] === 'auto' ? tr('自动获取') : (optional(key) ? tr('可留空') : tr('请输入') + tr(labels[key]))"
                    :readonly="form[g.key] === 'auto'" />
                  <small v-if="errors[key]" class="invalid">{{ tr(errors[key]) }}</small>
                </label>
              </div>
            </fieldset>
            <div class="protection" :class="{ warn: current.blocked }" aria-live="polite">
              <component :is="current.blocked ? LockKeyhole : ShieldCheck" :size="16" />
              <span v-if="current.blocked">{{ tr(current.blocked) }}</span>
              <span v-else-if="changes.length">{{ tr('已编辑') }} {{ changes.length }} {{ tr('项，尚未应用。') }}{{ Object.keys(errors).length ? tr('请检查标红的输入。') : '' }}</span>
              <span v-else>{{ tr('应用后 60 秒内未确认，将尝试恢复原配置。') }}</span>
            </div>
          </div>
        </article>
        <footer class="adapter-actions">
          <button class="reset floating-glass" :disabled="!changes.length || loading" @click="reset"><RotateCcw :size="15" />{{ tr('重置编辑') }}</button>
          <button class="primary floating-glass" :disabled="!!current.blocked || loading || !changes.length || !!Object.keys(errors).length"
            @click="open('review')">{{ tr('预览更改') }} <ArrowRight :size="16" /></button>
        </footer>
      </template>
    </div>
  </main>

  <dialog ref="dialog" @cancel="modal = null">
    <div class="modal-heading">
      <h2>{{ {review: tr('确认网络更改'), refresh: tr('刷新网卡')}[modal] }}</h2>
      <button class="icon-btn" :aria-label="tr('关闭')" @click="close"><X :size="19" /></button>
    </div>
    <template v-if="modal === 'review'">
      <p class="review-title">{{ current.name }} {{ tr('· 接口 #') }}{{ current.index }}</p>
      <table>
        <thead><tr><th>{{ tr('设置项') }}</th><th>{{ tr('当前配置') }}</th><th>{{ tr('新配置') }}</th></tr></thead>
        <tbody><tr v-for="key in changes" :key="key">
          <td>{{ tr(labels[key]) }}</td><td class="copyable">{{ show(key, current.config[key]) }}</td><td class="copyable">{{ display(key, form) }}</td>
        </tr></tbody>
      </table>
      <div class="notice warn"><AlertTriangle :size="18" /><span>
        {{ current.defaultRoute ? tr('此网卡承载默认路由。') : '' }}{{ tr('更改可能中断网络或代理。请记下原配置，授权后在独立窗口中确认，超时将尝试恢复。') }}
      </span></div>
      <p v-if="!bridge">{{ tr('演示模式仅供预览，无法应用到系统。') }}</p>
      <div class="actions"><button @click="close">{{ tr('返回编辑') }}</button>
        <button class="primary" :disabled="!bridge" @click="apply()"><ShieldCheck :size="16" />{{ tr('授权并应用') }}</button>
      </div>
    </template>
    <template v-if="modal === 'refresh'">
      <p>{{ tr('刷新会清除所有网卡尚未应用的编辑，确定继续吗？') }}</p>
      <div class="actions"><button @click="close">{{ tr('取消') }}</button><button class="primary" @click="close(); load()">{{ tr('放弃编辑并刷新') }}</button></div>
    </template>
  </dialog>
</template>
