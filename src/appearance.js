import { computed, ref, watch } from 'vue'
import { Monitor, Moon, Sun } from 'lucide-vue-next'

export const themes = {
  light: { label:'浅色', icon:Sun, next:'dark' },
  dark: { label:'深色', icon:Moon, next:'system' },
  system: { label:'跟随系统', icon:Monitor, next:'light' }
}
export const theme = ref('light')
try {
  const saved = localStorage.getItem('manta.theme') ?? localStorage.getItem('net-switch.theme')
  if (Object.hasOwn(themes, saved)) theme.value = saved
} catch { /* Storage unavailable. */ }
watch(theme, value => {
  document.documentElement.dataset.theme = value
  window.network?.setTheme?.(value)
  try { localStorage.setItem('manta.theme', value) } catch { /* Session only. */ }
}, { immediate:true })

function preference(key, alternate, fallback) {
  const value = ref(localStorage.getItem(key) === alternate ? alternate : fallback)
  watch(value, next => localStorage.setItem(key, next))
  return value
}

export const menuStyle = preference('manta.menuStyle', 'floating', 'sidebar')
export const floating = computed(()=>menuStyle.value === 'floating')
export const glassStyle = window.trafficWidget ? ref('frost') : preference('manta.glassStyle', 'frost', 'liquid')
watch(glassStyle, value => { document.documentElement.dataset.glass = value }, { immediate:true })
export const trafficStyle = preference('manta.trafficStyle', 'header', 'window')
export const desktopTraffic = preference('manta.desktopTraffic','on','off')
export const connectionView = preference('manta.connectionView', 'topology', 'list')

export const dashboardLabels = {
  subscription:'当前订阅', node:'当前节点', traffic:'流量统计',
  sites:'网站测试', ip:'出口 IP', core:'内核信息', system:'系统信息'
}
const defaults = { subscription:true, node:true, traffic:true, sites:false, ip:false, core:true, system:true }
export const cards = ref({...defaults})
try {
  const saved = JSON.parse(localStorage.getItem('manta.dashboard'))
  for (const key of Object.keys(defaults)) {
    if (typeof saved?.[key] === 'boolean') cards.value[key] = saved[key]
  }
} catch { /* Ignore invalid preferences. */ }
watch(cards, value=>localStorage.setItem('manta.dashboard', JSON.stringify(value)), {deep:true})
export const idleDots = preference('manta.idleDots','off','on')
export const glow = preference('manta.glow','off','on')
const radius = Number(localStorage.getItem('manta.glowRadius'))
export const glowRadius = ref(radius>=24 && radius<=120 ? radius : 68)
watch([glow,glowRadius], ([enabled,size])=>{
  document.documentElement.dataset.glow = enabled
  document.documentElement.style.setProperty('--glow-size',size+'px')
  localStorage.setItem('manta.glowRadius',size)
}, {immediate:true})
