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
export const trafficStyle = preference('manta.trafficStyle', 'header', 'window')
