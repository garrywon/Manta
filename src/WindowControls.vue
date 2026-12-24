<script setup>
import { tr } from './i18n.js'
import { computed, ref, onUnmounted } from 'vue'

const controls = window.windowControls
const maximized = ref(false)
const toggleLabel = computed(() => maximized.value ? tr('向下还原') : tr('最大化'))
const unsubscribe = controls?.onMaximized(value => { maximized.value = value })
onUnmounted(() => unsubscribe?.())
</script>

<template>
  <div v-if="controls" class="window-controls" role="group" :aria-label="tr('窗口控制')">
    <button :title="tr('最小化')" :aria-label="tr('最小化')" @click="controls.minimize()">
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5h10" /></svg>
    </button>
    <button :title="toggleLabel" :aria-label="toggleLabel" @click="controls.toggleMaximize()">
      <svg viewBox="0 0 14 14" aria-hidden="true">
        <g v-if="maximized">
          <rect x="1.5" y="4.5" width="8" height="8" rx="1.2" />
          <path d="M4.5 3v-.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H11" />
        </g>
        <rect v-else x="2.5" y="2.5" width="9" height="9" rx="1.4" />
      </svg>
    </button>
    <button class="close-window" :title="tr('关闭窗口并隐藏到托盘')" :aria-label="tr('关闭窗口')" @click="controls.close()">
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d="m2.5 2.5 9 9m0-9-9 9" /></svg>
    </button>
  </div>
</template>

<style scoped>
.window-controls {
  display: flex;
  align-self: stretch;
  -webkit-app-region: no-drag;
}
button {
  --glow: light-dark(#28283030, #ffffff42);
  position: relative;
  width: 44px;
  color: var(--secondary);
  cursor: default;
}
button::before {
  content: '';
  position: absolute;
  width: 34px;
  height: 32px;
  background: radial-gradient(ellipse, var(--glow), transparent 70%);
  transform: scale(.6);
  opacity: 0;
  transition: opacity .15s, transform .18s;
}
button:hover:enabled, button:focus-visible { color: var(--ink); background: transparent }
button:is(:hover, :focus-visible)::before { opacity: 1; transform: scale(1) }
button:active::before { transform: scale(.8) }
button.close-window { --glow: light-dark(#ef444449, #ff565654) }
button.close-window:is(:hover, :focus-visible) { color: light-dark(#c92626, #ff8888) }
svg { position: relative; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.15; stroke-linecap: round }
</style>
