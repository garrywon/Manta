<script setup>
import { tr } from './i18n.js'
import StickyCard from './StickyCard.vue'
import { computed, ref } from 'vue'
import { Link2, Unlink2, LoaderCircle, Globe2, EthernetPort, TriangleAlert } from 'lucide-vue-next'
import DataStream from './DataStream.vue'
import ProxySwitch from './ProxySwitch.vue'
import ProxyModes from './ProxyModes.vue'

const method = defineModel('method')
const pinnedSlot = ref(null)
const props = defineProps({
  state:Object, stats:Object, action:String, available:Boolean, status:String, pinned:Boolean,
  modes:Object, mode:String, systemPorts:String
})
const emit = defineEmits(['command'])
const busy = computed(() => !props.available || !!props.action)
const active = computed(() => props.state.running)
const rate = computed(() => {
  const stats = props.stats
  return !stats || stats.unavailable ? 0 : stats.up + stats.down
})
const transitioning = computed(() => ['start','stop','enable','disable','tun','recover'].includes(props.action))
const heading = computed(() => {
  if (transitioning.value) return props.status
  const { pending, system, tun, running } = props.state
  if (pending) return tr('系统代理待恢复')
  if (tun) return tr('TUN 已开启')
  if (system) return tr('系统代理已开启')
  if (running) return tr('本机代理已开启')
  return method.value === 'tun' ? tr('TUN 未开启') : tr('系统代理未开启')
})
const localOnly = computed(() => active.value && !props.state.tun && !props.state.system)
const opposite = computed(() => method.value === 'tun' ? props.state.system : props.state.tun)
const endpoint = computed(() => {
  if (active.value) return {value:'127.0.0.1:' + props.state.port}
  if (props.state.preferredPort) return {value:'127.0.0.1:' + props.state.preferredPort}
  if (method.value === 'system' && /\d/.test(props.systemPorts)) return {label:tr('外部代理端口'), value:props.systemPorts}
  return {label:tr('自动分配端口')}
})
</script>

<template>
  <StickyCard class="core-panel" :class="{active, pendingRestore:state.pending}" :pinned="pinned" :aria-label="heading">
    <div class="overview">
      <div class="toggle method" role="group" :aria-label="tr('连接方式')">
        <button :aria-pressed="method === 'system'" @click="method='system'"><Globe2 :size="14" />{{ tr('系统代理') }}<i v-if="state.system" data-proxy="system" class="up"/></button>
        <button :aria-pressed="method === 'tun'" @click="method='tun'"><EthernetPort :size="14" />TUN<i v-if="state.tun" data-proxy="tun" class="up"/></button>
      </div>
      <div ref="pinnedSlot" class="stream-slot"></div>
      <ProxyModes class="routing-modes" :mode="mode" :modes="modes" :disabled="busy" @change="emit('command','mode',$event)"/>
    </div>
    <div class="secondary" :inert="pinned">
      <div class="routing">
        <div class="endpoint" :title="active ? tr('本机监听地址') : tr('代理未开启')">
          <div class="emblem" aria-hidden="true">
            <Transition name="signal">
              <span :key="transitioning ? 'busy' : state.pending ? 'warning' : active ? 'on' : 'off'">
                <LoaderCircle v-if="transitioning" class="spin" :size="18" />
                <TriangleAlert v-else-if="state.pending" :size="18" />
                <Link2 v-else-if="active" :size="21"/>
                <Unlink2 v-else :size="21"/>
              </span>
            </Transition>
          </div>
          {{ endpoint.label }}
          <span v-if="endpoint.value" class="copyable">{{ endpoint.value }}</span>
        </div>
        <div class="stream-slot">
          <Teleport :to="pinnedSlot" :disabled="!pinned || !pinnedSlot">
            <Transition name="flow" appear>
              <DataStream v-if="active" :compact="pinned" :rate="rate"/>
            </Transition>
          </Teleport>
        </div>
        <button v-if="localOnly && !transitioning" class="refresh" @click="emit('command','stop')" :disabled="busy">{{ tr('关闭本机代理') }}</button>
      </div>
      <p v-if="state.pending" class="rule-info" role="status">{{ heading }}</p>
      <p v-else-if="mode==='rule'" class="rule-info">
        {{ state.ruleCount ? tr('局域网直连 · ') + state.ruleCount + tr(' 条订阅规则') : tr('局域网和国内地址直连，其余走代理') }}
      </p>
      <p v-if="state.portWarning || state.selectionWarning" class="warning">{{ tr(state.portWarning || state.selectionWarning) }}</p>
      <p v-if="opposite" class="warning">{{ tr('请先关闭') }}{{ state.tun ? ' TUN' : tr('系统代理') }}{{ tr('，再切换连接方式。') }}</p>
    </div>
    <div class="power">
      <button v-if="state.pending" class="primary" :disabled="busy" @click="emit('command','recover')">{{ tr('恢复备份') }}</button>
      <ProxySwitch v-else prominent :kind="method" :state="state" :disabled="busy" :loading="pinned && transitioning"
        @command="(...args)=>emit('command',...args)" />
    </div>
  </StickyCard>
</template>

<style scoped>
.core-panel { padding:16px 18px 5px; --space:60px }
.core-panel.pendingRestore { --space:98px }
.stream-slot { flex:1; min-width:0; overflow:hidden }
.overview .stream-slot { height:36px }
.pinned .overview .stream-slot { animation:fade .32s ease-out }
.flow-enter-active,.flow-leave-active { transition:opacity .5s,transform .65s cubic-bezier(.22,.68,.35,1) }
.flow-enter-from { opacity:0; transform:translateX(-7%) }
.flow-leave-to { opacity:0; transform:translateX(8%) }
.emblem span { grid-area:1/1; display:flex }
.signal-enter-active,.signal-leave-active { transition:opacity .2s, transform .28s }
.signal-enter-from { opacity:0; transform:scale(.65) rotate(-20deg) }
.signal-leave-to { opacity:0; transform:scale(.65) rotate(20deg) }
.overview,.routing,.endpoint { display:flex; align-items:center }
.overview { gap:10px; height:40px; pointer-events:auto; transition:transform .32s var(--ease),padding .32s var(--ease) }
.pinned .overview { transform:translateY(-5px); padding-right:var(--space) }
.power {
  position:absolute; top:78px; right:18px; height:30px; display:flex; align-items:center;
  pointer-events:auto; transition:transform .32s var(--ease);
}
.pinned .power { transform:translateY(-62px) }
.power .primary { height:30px; padding-inline:12px }
.emblem {
  flex:none; width:21px; height:21px; display:grid; place-items:center;
  color:var(--muted); transition:color .25s;
}
.active .emblem { color:var(--green) }
.pendingRestore .emblem { color:var(--warning) }
.method { margin:0 auto 0 0 }
.method .up { background:var(--proxy-color) }
.method button { height:32px; gap:6px }
.secondary { transition:transform .28s var(--ease),opacity .22s; pointer-events:auto }
.pinned .secondary { transform:translateY(-14px); opacity:0; pointer-events:none }
.routing { border-top:1px solid var(--line); margin-top:12px; height:50px; padding-right:var(--space); gap:10px }
.endpoint { gap:7px; font-size:13px; color:var(--secondary); overflow-wrap:anywhere; min-width:0 }
.routing-modes :deep(button) { height:32px }
.rule-info,.warning { color:var(--muted); font-size:12px; margin:0 0 9px }
.warning { color:var(--warning) }
@container (max-width:550px) {
  .overview { gap:6px }
  .method button,.routing-modes :deep(button) { padding-inline:7px; gap:4px }
}
@container (max-width:465px) {
  .method button,.routing-modes :deep(button) { padding-inline:5px }
  .pinned .method svg { display:none }
}
@container (max-width:425px) {
  .pinned .routing-modes :deep(svg) { display:none }
}
@container (max-width:395px) {
  .method svg { display:none }
}
</style>
