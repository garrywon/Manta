import { computed, ref, watch } from 'vue'

// Delegation includes teleported tools, modal dialogs and top-layer popovers.
export function trackGlow(event) {
  if (simpleMode.value || document.documentElement.dataset.glow === 'off') return
  const surface = event.target.closest('.floating-glass,.frost,.sticky-card.pinned,dialog,.toast,select .picker-scroll')
  if (!surface) return
  const box = surface.getBoundingClientRect()
  if (!box.width || !box.height) return
  const x = (event.clientX-box.left)*surface.offsetWidth/box.width
  const y = (event.clientY-box.top)*surface.offsetHeight/box.height
  surface.style.setProperty('--glow-position', x+'px '+y+'px')
}

// Keep a departing card in its old cell while the other cards move into place.
export function pinLeavingCard(el) {
  const {offsetLeft,offsetTop,offsetWidth,offsetHeight} = el
  el.inert = true
  Object.assign(el.style,{
    left:offsetLeft+'px', top:offsetTop+'px', width:offsetWidth+'px', height:offsetHeight+'px'
  })
}

export const simpleMode = ref(localStorage.getItem('manta.simpleMode') === 'on')
export const animations = ref(localStorage.getItem('manta.motion') !== 'off')
export const motion = computed(()=>animations.value && !simpleMode.value)
watch(animations, enabled=>localStorage.setItem('manta.motion', enabled ? 'on' : 'off'))
watch(simpleMode, enabled=>{
  document.documentElement.dataset.simple = enabled ? 'on' : 'off'
  localStorage.setItem('manta.simpleMode', enabled ? 'on' : 'off')
}, {immediate:true})
watch(motion, enabled => {
  document.documentElement.dataset.motion = enabled ? 'on' : 'off'
}, { immediate:true })
