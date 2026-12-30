import { cards } from './appearance.js'
import { tr } from './i18n.js'
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'

// Keep the result with the connection so reopening the dashboard doesn't send another request.
export function useExitIp(state, action) {
  const geo = shallowRef(null)
  const visible = ref(!document.hidden)
  const visibilityChanged = () => { visible.value = !document.hidden }
  document.addEventListener('visibilitychange', visibilityChanged)
  onUnmounted(() => document.removeEventListener('visibilitychange', visibilityChanged))

  const connection = computed(() => {
    const s = state.value
    if (!cards.value.ip || !s.running || !s.port) return null
    const node = s.mode === 'direct' ? null : s.current?.key === 'auto' ? s.autoNode : s.current
    if (s.mode !== 'direct' && !node) return null
    return JSON.stringify([s.startedAt, s.port, s.system, s.tun, s.mode, node?.key, node?.port])
  })
  const ready = computed(() => !!window.vpn?.diagnose && !!connection.value && !action.value && visible.value)

  async function locate() {
    if (!ready.value || geo.value?.busy) return
    const request = { busy:true }
    geo.value = request
    const result = await window.vpn.diagnose('ip').catch(() => ({ error:tr('查询失败') }))
    // A previous connection may return after the new one.
    if (geo.value === request) geo.value = result
  }
  watch([connection, ready], ([key, enabled], [previous]) => {
    if (key !== previous) geo.value = null
    if (enabled && !geo.value) locate()
  }, { immediate:true })
  return { geo, locate, ready }
}
