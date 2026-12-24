<script setup>
import { tr } from './i18n.js'
import { ArrowRightLeft, Globe, Navigation } from 'lucide-vue-next'
const icons = { rule:ArrowRightLeft, global:Globe, direct:Navigation }
defineProps({ mode:String, disabled:Boolean, modes:Object })
defineEmits(['change'])
</script>

<template>
  <div class="toggle" role="group" :aria-label="tr('代理模式')">
    <button v-for="(title, key) in modes" :key="key" :aria-pressed="mode === key"
      :disabled="disabled" @click="mode !== key && $emit('change', key)">
      <component :is="icons[key]" :size="14" aria-hidden="true"/>{{ title }}
    </button>
  </div>
</template>

<style scoped>
.toggle button { padding-inline:11px; gap:6px }
</style>
