<script setup>
import { tr } from './i18n.js'
import { computed } from 'vue'
import { LoaderCircle } from 'lucide-vue-next'
const props = defineProps({ kind:String, state:Object, disabled:Boolean, prominent:Boolean, loading:Boolean })
const emit = defineEmits(['command'])
const name = computed(() => ({system:tr('系统代理'), tun:tr('TUN 模式'), local:tr('仅本机代理')})[props.kind])
const on = computed(() => props.kind === 'local'
  ? !!props.state.running && !props.state.system && !props.state.tun
  : !!props.state[props.kind])
const blocked = computed(() => {
  const {state,kind} = props
  if (on.value) return ''
  if (state.pending) return tr('请先处理代理备份')
  if (state.tun) return tr('请先关闭 TUN')
  if (state.system) return tr('请先关闭系统代理')
  if (state.candidateCount === 0 && state.mode !== 'direct') return tr('请调整自动选择地区或更新订阅')
  if (!state.current && state.mode !== 'direct' && state.testing?.length) return tr('请等待测速结束')
  if (kind === 'tun' && state.testing?.length) return tr('请等待测速结束')
  return ''
})
function toggle() {
  if (props.kind === 'tun') emit('command','tun',!on.value)
  else if (props.kind === 'local') emit('command',on.value ? 'stop' : 'start')
  else emit('command',on.value ? 'disable' : 'enable')
}
</script>

<template>
  <button class="proxy-switch" :class="{prominent}" :data-proxy="kind" role="switch" :aria-label="name" :aria-checked="on" :disabled="disabled || !!blocked"
    :aria-busy="loading" :title="blocked || (on ? tr('关闭','Turn off ') : tr('开启','Turn on ')) + name" @click="toggle">
    <span class="thumb" aria-hidden="true">
      <LoaderCircle v-if="loading" class="spin" :size="14"/>
    </span>
  </button>
</template>

<style scoped>
.proxy-switch {
  --size:20px; --travel:15px; flex:none; height:var(--size); width:calc(var(--size) + var(--travel));
  padding:2px; border-radius:30px; justify-content:flex-start; background:var(--faint);
  transition:background-color .2s, box-shadow .2s;
}
.prominent { --size:26px; --travel:21px; padding:3px }
.proxy-switch:hover:enabled { background:var(--muted) }
.thumb {
  display:grid; place-items:center; height:100%; aspect-ratio:1; background:white; border-radius:50%;
  box-shadow:0 1px 3px #0003; transition:transform .24s cubic-bezier(.22,.82,.25,1);
}
.thumb .spin { color:var(--proxy-color); stroke-width:3 }
.proxy-switch[aria-checked=true], .proxy-switch[aria-checked=true]:hover:enabled { background:var(--proxy-color) }
.proxy-switch[aria-checked=true] .thumb { transform:translateX(var(--travel)) }
.proxy-switch:hover:enabled { box-shadow:0 0 0 4px var(--hover) }
.proxy-switch:disabled:not([aria-busy=true]) { opacity:.5 }
</style>
