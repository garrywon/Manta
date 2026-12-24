<script setup>
import { tr } from './i18n.js'
import { computed } from 'vue'

const props = defineProps({ ms:Number })
// No sample is undefined. A completed request that timed out is null.
const tone = computed(() => props.ms === null ? 'timeout' :
  props.ms < 100 ? 'fast' : props.ms < 300 ? 'moderate' : 'slow')
</script>

<template>
  <span v-if="ms === null || Number.isFinite(ms)" class="latency-tag" :data-tone="tone">
    {{ ms === null ? tr('超时') : ms + ' ms' }}
  </span>
</template>

<style scoped>
.latency-tag {
  display:inline-flex; align-items:center; justify-content:center; flex:none;
  width:max-content; padding:0 7px; border-radius:6px; line-height:20px;
  font-size:11px; font-weight:550; font-variant-numeric:tabular-nums; white-space:nowrap;
  color:var(--tone); background:color-mix(in srgb, var(--tone) 12%, transparent);
}
[data-tone="fast"] { --tone:light-dark(#08734e,#69dfab) }
[data-tone="moderate"] { --tone:light-dark(#576f08,#c3dd66) }
[data-tone="slow"] { --tone:light-dark(#a54806,#ffb06b) }
[data-tone="timeout"] { --tone:light-dark(#b32f35,#ff858a) }
</style>
