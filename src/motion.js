import { ref, watch } from 'vue'

// Keep a departing card in its old cell while the other cards move into place.
export function pinLeavingCard(el) {
  const {offsetLeft,offsetTop,offsetWidth,offsetHeight} = el
  el.inert = true
  Object.assign(el.style,{
    left:offsetLeft+'px', top:offsetTop+'px', width:offsetWidth+'px', height:offsetHeight+'px'
  })
}

export const motion = ref(localStorage.getItem('manta.motion') !== 'off')
watch(motion, enabled => {
  document.documentElement.dataset.motion = enabled ? 'on' : 'off'
  localStorage.setItem('manta.motion', enabled ? 'on' : 'off')
}, { immediate:true })
