import { computed, onUnmounted, watchEffect } from 'vue'
import { desktopTraffic, glow, glowRadius, idleDots, theme } from './appearance.js'
import { language } from './i18n.js'
import { animations, simpleMode } from './motion.js'
import { displayNodeName, identify } from './regions.mjs'

export function useDesktopTraffic({chart, state, route, dashboardDelays, measure, automatic, busy, action, testing, method, plan, select, onFailure}) {
  const bridge = window.desktopTraffic
  if (!bridge) return
  const locked = computed(()=>automatic.value || state.value.current?.key==='auto')
  const canTest = computed(()=>!!route.value?.key && !locked.value && !busy.value &&
    !action.value && !testing.value && !state.value.selectionWarning)
  const options = computed(()=>locked.value ? [] : (plan.value?.nodes || []).filter(n=>n.key))
  const canSelect = computed(()=>!busy.value && !action.value && !testing.value && options.value.length>0)
  // Keep node keys in the main renderer. A stale menu must not switch to
  // the same row of a different subscription after an update.
  let generation = 0
  const menu = computed(()=>{
    const list = options.value
    const version = ++generation
    return list.map((n,i)=>({id:version+'-'+i,name:displayNodeName(n.name),code:identify(n.name)?.code}))
  })
  const unsubscribe = bridge.listen((event,value)=>{
    if (event==='hide' || event==='failed') desktopTraffic.value = 'off'
    if (event==='failed') onFailure()
    if (event==='measure' && canTest.value) measure([route.value.key])
    if (event==='select' && canSelect.value && !locked.value) {
      const index = menu.value.findIndex(n=>n.id===value)
      const key = options.value[index]?.key
      if (key && key!==state.value.current?.key) select(key)
    }
  })
  onUnmounted(unsubscribe)
  watchEffect(()=>{
    if (desktopTraffic.value !== 'on') return bridge.update(null)
    const sample = chart.value
    // The running route can belong to a different subscription from the one being browsed.
    const current = state.value.current
    const node = current?.key==='auto' ? state.value.autoNode : current
    // Do not send connection metadata, addresses, subscription URLs or node keys.
    const stats = sample && {
      time:sample.time, up:sample.up, down:sample.down, memory:sample.memory,
      paused:sample.paused, unavailable:sample.unavailable,
      history:sample.history?.filter(p=>sample.time-p.time<=60000)
        .map(({time,up,down,breakBefore})=>({time,up,down,breakBefore}))
    }
    const {running,system,tun,pending,candidateCount,mode} = state.value
    bridge.update({
      stats, name:node?.name, delay:dashboardDelays.value[node?.key],
      testing:!!node && state.value.testing.includes(node.key), canTest:canTest.value,
      automatic:locked.value, method:method.value, busy:!!busy.value || !!action.value,
      proxy:{running,system,tun,pending,candidateCount,mode,current:!!current,testing:{length:state.value.testing.length}},
      choices:canSelect.value ? menu.value.map((item,i)=>({...item,
        selected:options.value[i].key===current?.key, delay:dashboardDelays.value[options.value[i].key]})) : [],
      theme:theme.value, language:language.value,
      glow:glow.value, radius:glowRadius.value, idleDots:idleDots.value,
      animations:animations.value, simple:simpleMode.value
    })
  })
}
