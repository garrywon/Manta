import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'

export function useVpn(emit) {
  const api = window.vpn
  const state = ref({ running: false, testing: [], mode:'global' })
  const delays = ref({})
  // The dashboard shows the most recent result regardless of the test URL.
  const latestDelays = ref({})
  const strategySamples = ref({})
  let manualTarget
  const traffic = shallowRef(null)
  const switching = ref('')
  const requesting = ref('')
  const action = computed(() => state.value.action || requesting.value)
  const testing = computed(() => state.value.testing.length > 0)
  const tested = computed(() => {
    const target = state.value.strategyTest
    const results = target ? strategySamples.value[target] : delays.value
    return state.value.testing.filter(k => results && k in results).length
  })
  const status = computed(() => ({
    restart: '正在重启 Mihomo 内核…',
    reconcile: '正在同步节点…',
    mode: '正在切换模式…', tun: state.value.tun ? '正在释放虚拟网卡…' : '正在请求管理员授权并开启 TUN…',
    start: '正在启动本机代理…', stop: '正在关闭本机代理…', select: '正在切换节点…',
    port: '正在检查并保存端口…',
    enable: '正在开启系统代理…', disable: '正在恢复原代理…', recover: '正在恢复备份…'
  })[action.value] || (state.value.running ? '127.0.0.1:' + state.value.port : '未启动'))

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
        restart: 'Mihomo 内核已重启。',
        start: '本机代理已开启。', stop: '本机代理已关闭。',
        port: state.value.running ? '端口已保存，下次启动代理时生效。' : '代理端口已保存。',
        select: !state.value.running ? '已预选节点，开启代理后使用。' : state.value.mode === 'direct' ? '已选好节点，当前仍为直连。' : '已选择节点「' + state.value.current.name + '」。',
        tun: state.value.tun ? 'TUN 已开启，请检查网络连接。' : '已关闭 TUN。',
        mode: '已切换至' + ({rule:'规则',global:'全局',direct:'直连'})[value] + '模式。',
        enable: !before && state.value.system && '已开启 Manta 系统代理。',
        disable: '已恢复原系统代理设置。', recover: !state.value.pending && '已处理代理备份。'
      }
      if (messages[kind]) emit('notify', { ok:true, message:messages[kind] })
    } catch { emit('notify', { ok:false, message:'操作未完成，请检查内核和系统代理状态。' }) }
    finally {
      if (operation) requesting.value = ''
      if (kind === 'select') switching.value = ''
    }
  }
  return { available: !!api, state, command, status, action, switching, testing, tested, traffic, delays, latestDelays, strategySamples }
}
