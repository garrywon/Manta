import { ref, watch } from 'vue'
import { english } from '../electron/english.mjs'
import { identify } from './regions.mjs'
import { regionLabel } from '../electron/strategy.mjs'

export const language = ref(localStorage.getItem('manta.language') === 'en' ? 'en' : 'zh-CN')
watch(language, value => {
  document.documentElement.lang = value
  localStorage.setItem('manta.language', value)
}, { immediate:true })

export const tr = (text, alternate) => language.value === 'en' ? alternate ?? english(text) : text

const names = new Intl.DisplayNames(['en'], { type:'region', style:'short' })
const englishRegion = code => code === 'tw' ? 'Taiwan, China' : names.of(code.toUpperCase())
export function localizedRegion(name) {
  const region = identify(name)
  if (!region || language.value !== 'en') return region
  return { code:region.code, label:englishRegion(region.code) }
}

export function regionSummary(codes, nodes) {
  if (language.value !== 'en') return regionLabel(codes, nodes)
  if (!codes.length) return tr('全部地区')
  const labels = codes.slice(0,2).map(englishRegion).join(', ')
  return codes.length > 2 ? labels + ' +' + (codes.length - 2) : labels
}
