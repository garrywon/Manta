import { tr } from './i18n.js'
import { nodeLabel } from './regions.mjs'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { advanceChart } from './trafficDots.mjs'

function useTrafficChart(traffic) {
  const chart = shallowRef(null)
  let received = 0
  watch(traffic, (snapshot,last,cleanup)=>{
    if (snapshot) {
      received = Date.now()
      chart.value = advanceChart(chart.value,snapshot,snapshot.time)
      return
    }
    const tick = () => {
      const time = last.time + Math.max(0,Date.now()-received)
      chart.value = advanceChart(chart.value,null,time)
    }
    tick()
    if (!chart.value) return
    const timer = setInterval(()=>{
      tick()
      if (!chart.value) clearInterval(timer)
    },1000)
    cleanup(()=>clearInterval(timer))
  })
  return chart
}

export function useVpn(emit) {
  const api = window.vpn
  const state = ref({ running: false, testing: [], mode:'global' })
  const delays = ref({})
  // The dashboard shows the most recent result regardless of the test URL.
  const latestDelays = ref({})
  const strategySamples = ref({})
  let manualTarget
  const traffic = shallowRef(null)
  const chart = useTrafficChart(traffic)
  const switching = ref('')
  const requesting = ref('')
  const action = computed(() => state.value.action || requesting.value)
  const testing = computed(() => state.value.testing.length > 0)
  const tested = computed(() => {
    const target = state.value.strategyTest
    const results = target ? strategySamples.value[target] : delays.value
    return state.value.testing.filter(k => results && k in results).length
  })
  const status = computed(() => state.value.picking ? tr('正在检测并选择可用节点…') : ({
    restart: tr('正在重启 Mihomo 内核…'),
    reconcile: tr('正在同步节点…'),
    mode: tr('正在切换模式…'), tun: state.value.tun ? tr('正在释放虚拟网卡…') : tr('正在开启 TUN…'),
    tunInit: tr('正在初始化 TUN 授权…'), tunClear: tr('正在清除 TUN 授权…'),
    start: tr('正在启动本机代理…'), stop: tr('正在关闭本机代理…'), select: tr('正在切换节点…'),
    port: tr('正在检查并保存端口…'),
    enable: tr('正在开启系统代理…'), disable: tr('正在恢复原代理…'), recover: tr('正在恢复备份…')
  })[action.value] || (state.value.running ? '127.0.0.1:' + state.value.port : tr('未启动')))

  function update(data) {
    if (data.state) {
      const target = data.state.strategyTest
      if (target && !state.value.strategyTest) {
        strategySamples.value[target] = {}
        for (const key of data.state.testing) delete latestDelays.value[key]
      }
      state.value = data.state
      if (!data.state.running) traffic.value = null
    }
    if (data.traffic) traffic.value = data.traffic
    if (data.key) {
      delays.value[data.key] = data.ms
      latestDelays.value[data.key] = data.ms
      if (manualTarget) strategySamples.value[manualTarget][data.key] = data.ms
    }
    if (data.samples) {
      strategySamples.value[data.target] ??= {}
      Object.assign(strategySamples.value[data.target],data.samples)
      Object.assign(latestDelays.value,data.samples)
    }
    if (data.error) emit('notify', { ok:false, message:data.error })
    else if (data.message) emit('notify', { ok:true, message:data.message })
  }
  const unsubscribe = api?.onEvent(update)
  onUnmounted(() => unsubscribe?.())
  onMounted(async () => {
    if (api) update(await api.status())
  })

  async function command(kind, value) {
    if (!api) return
    const operation = kind !== 'cancel' && kind !== 'delay'
    if (operation && action.value) return
    if (operation) requesting.value = kind
    if (kind === 'select') switching.value = value
    if (kind === 'delay' && value.keys) {
      if (testing.value) return
      manualTarget = value.unified ? value.target : undefined
      if (manualTarget) strategySamples.value[manualTarget] ??= {}
      for (const key of value.keys) {
        delete delays.value[key]
        delete latestDelays.value[key]
        if (manualTarget) delete strategySamples.value[manualTarget][key]
      }
    }
    try {
      const before = state.value.system
      const result = await api[kind](value)
      update(result)
      if (result.error || result.cancelled) return
      const messages = {
        restart: tr('Mihomo 内核已重启。'),
        start: tr('本机代理已开启。'), stop: tr('本机代理已关闭。'),
        port: state.value.running ? tr('端口已保存，下次启动代理时生效。') : tr('代理端口已保存。'),
        select: !state.value.running ? tr('已预选节点，开启代理后使用。') : state.value.mode === 'direct' ? tr('已选好节点，当前仍为直连。') : tr('已选择节点「') + (state.value.current.key==='auto' ? tr('自动选择') : nodeLabel(state.value.current.name)) + tr('」。'),
        tun: state.value.tun ? tr('TUN 已开启，请检查网络连接。') : tr('已关闭 TUN。'),
        tunInit: tr('TUN 授权已初始化，之后开启和关闭无需再次授权。'),
        tunClear: tr('TUN 授权已清除，下次开启需要重新初始化。'),
        mode: tr('已切换至') + ({rule:tr('规则'),global:tr('全局'),direct:tr('直连')})[value] + tr('模式。'),
        enable: !before && state.value.system && tr('已开启 Manta 系统代理。'),
        disable: tr('已恢复原系统代理设置。'), recover: !state.value.pending && tr('已处理代理备份。')
      }
      if (messages[kind]) emit('notify', { ok:true, message:messages[kind] })
    } catch { emit('notify', { ok:false, message:tr('操作未完成，请检查内核和系统代理状态。') }) }
    finally {
      if (operation) requesting.value = ''
      if (kind === 'select') switching.value = ''
    }
  }
  return { available: !!api, state, command, status, action, switching, testing, tested, traffic, chart, delays, latestDelays, strategySamples }
}
