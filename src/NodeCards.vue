<script setup>
import { tr } from './i18n.js'
import { Globe2, LoaderCircle } from 'lucide-vue-next'
import { displayNodeName } from './regions.mjs'
import LatencyTag from './LatencyTag.vue'

import { flag } from './flags.js'
const props = defineProps({
  nodes: Array, grouped:Boolean, current: String, switching: String, delays: Object,
  testing: Array, disabled: Boolean, available: Boolean
})
const emit = defineEmits(['select', 'delay'])
const active = n => !!n.key && n.key === props.current
const pending = n => props.testing.includes(n.key) && !(n.key in props.delays)
</script>

<template>
  <div class="node-list">
    <section v-for="(n,i) in nodes" :key="n.key || i" class="node-card" :class="{ chosen: active(n) }">
      <button class="pick" :disabled="disabled || !n.key || active(n)"
        :aria-label="tr('选择节点 ') + n.name" :aria-pressed="active(n)"
        :title="[n.name, n.source, n.server + ':' + n.port].join(' · ')" @click="emit('select', n.key)">
        <span class="heading">
          <LoaderCircle v-if="switching && switching === n.key" class="spin" :size="16" />
          <img v-else-if="n.region" :src="flag(n.region.code)" :alt="n.region.label" width="22" height="16" />
          <Globe2 v-else :size="17" />
          <strong>{{ displayNodeName(n.name) }}</strong>
        </span>
        <span class="protocol">{{ n.protocol }}<template v-if="grouped"> · {{ n.source }}</template></span>
      </button>
      <button class="delay" :disabled="!available || !n.key || !!testing.length"
        :aria-label="tr('测试延迟 ') + n.name" :title="tr('单独测试延迟，不切换线路')" @click="emit('delay',[n.key])">
        <LoaderCircle v-if="pending(n)" class="spin" :size="13" />
        <LatencyTag v-else-if="n.key && n.key in delays" :ms="delays[n.key]"/>
        <template v-else>{{ n.key ? tr('测速') : tr('不可用') }}</template>
      </button>
    </section>
    <p v-if="!nodes.length" class="no-match">{{ tr('没有符合条件的节点') }}</p>
  </div>
</template>

<style scoped>
.node-list { display:grid; grid-template-columns:repeat(auto-fill,minmax(178px,1fr)); gap:10px }
.node-card { position:relative; min-width:0; border:1px solid var(--line); border-radius:12px; transition:background .16s,border-color .18s }
.node-card:has(.pick:enabled:hover) { border-color:var(--faint); background:var(--canvas) }
.node-card.chosen { background:var(--soft); border-color:var(--ink); box-shadow:inset 0 0 0 .4px var(--ink) }
.pick .protocol { max-width:calc(100% - 74px); white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.pick { display:flex; flex-direction:column; align-items:stretch; justify-content:space-between; gap:8px; padding:13px 14px 11px; border-radius:inherit; width:100%; height:78px; text-align:left }
.pick:hover:enabled { background:transparent }
.pick, .pick:disabled { color:var(--ink) }
.heading { display:flex; align-items:center; gap:8px }
.heading img { flex:none; border-radius:3px; object-fit:cover; box-shadow:0 0 0 1px #80808020 }
.heading strong { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:13px; font-weight:550 }
.protocol { color:var(--muted); font-size:11px; letter-spacing:.025em }
.delay { position:absolute; right:7px; bottom:6px; min-width:46px; height:27px; padding:0 7px; font-size:12px; color:var(--secondary) }
.delay:has(.latency-tag) { padding:0 3px; bottom:7px }
.no-match { grid-column:1/-1; color:var(--muted); text-align:center; padding:40px 0 }
</style>
