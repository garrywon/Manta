import { ref, watch } from 'vue'

export const motion = ref(localStorage.getItem('manta.motion') !== 'off')
watch(motion, enabled => {
  document.documentElement.dataset.motion = enabled ? 'on' : 'off'
  localStorage.setItem('manta.motion', enabled ? 'on' : 'off')
}, { immediate:true })
