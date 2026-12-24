<script setup>
import { computed, ref, watch } from 'vue'
import { Cable, Cpu, Gauge, Network, LoaderCircle, RotateCw } from 'lucide-vue-next'
import ProxySwitch from './ProxySwitch.vue'
import ProxyModes from './ProxyModes.vue'

const props = defineProps({ state:Object, disabled:Boolean, action:String, status:String,
  modes:Object, targets:Object })
const emit = defineEmits(['command'])
const target = defineModel('target')
const unified = defineModel('unified')
const auto = ref(true)
const port = ref('')
watch(() => props.state.preferredPort, value => {
  auto.value = !value
  port.value = value ? String(value) : ''
}, { immediate:true })
const invalid = computed(() => !auto.value && (!/^[1-9]\d{0,4}$/.test(port.value) || Number(port.value)>65535))
const value = computed(() => auto.value ? 0 : Number(port.value))
const dirty = computed(() => value.value !== (props.state.preferredPort || 0))
function save() {
  if (!props.disabled && !invalid.value && dirty.value) emit('command','port',value.value)
}
const methods = [
  ['system','系统代理','使用 Windows 系统代理的应用将通过 Manta 连接'],
  ['tun','TUN 模式','开启时请求 Windows 管理员授权，接管路由和 DNS'],
  ['local','仅本机代理','仅监听本机端口，供手动配置代理的应用使用']
]
</script>

<template>
  <div class="settings-grid">
    <section>
      <h3><Network :size="17"/>代理方式</h3>
      <label v-for="[kind,title,description] in methods" :key="kind">
        <span>{{ title }}<small>{{ description }}</small></span>
        <ProxySwitch :kind="kind" :state="state" :disabled="disabled" @command="(...args)=>emit('command',...args)" />
      </label>
      <div class="row">代理模式
        <ProxyModes :mode="state.mode" :modes="modes" :disabled="disabled" @change="emit('command','mode',$event)"/>
      </div>
      <small v-if="action && action!=='port'" role="status">{{ status }}</small>
      <small v-else-if="!state.current && state.mode!=='direct'">请先选择代理节点，或切换至直连模式。</small>
      <small v-else-if="state.current">已选节点 · {{ state.current.name }}</small>
    </section>
    <section>
      <h3><Cable :size="17"/>端口设置</h3>
      <div class="row">混合端口
        <div class="toggle">
          <button :aria-pressed="auto" @click="auto=true">自动分配</button>
          <button :aria-pressed="!auto" @click="auto=false">固定端口</button>
        </div>
      </div>
      <form @submit.prevent="save">
        <label>HTTP / SOCKS
          <input v-if="!auto" aria-label="混合端口" type="text" inputmode="numeric" autocomplete="off"
            placeholder="1 – 65535" v-model.trim="port" :aria-invalid="invalid && !!port"/>
          <span v-else>自动</span>
        </label>
        <small v-if="invalid && port" class="invalid" role="alert">请输入 1 至 65535 的整数。</small>
        <small v-else-if="state.portWarning" class="invalid">{{ state.portWarning }}</small>
        <small v-else>{{ auto ? '每次开启时分配空闲端口。' : '首次启动自动选定，之后始终使用此端口。' }}更改在下次开启代理时生效。</small>
        <div class="row">
          <span class="current"><template v-if="state.running">监听中 · <span class="copyable">127.0.0.1:{{ state.port }}</span></template><template v-else>当前未监听</template></span>
          <button class="primary" :disabled="disabled || !dirty || invalid">
            <LoaderCircle v-if="action==='port'" class="spin" :size="14"/>保存端口
          </button>
        </div>
      </form>
    </section>
    <section>
      <h3><Gauge :size="17"/>延迟测试</h3>
      <label>测速地址<select v-model="target" :disabled="!!state.testing?.length">
        <option v-for="(title,key) in targets" :key="key" :value="key">{{ title }}</option>
      </select></label>
      <label>测速方式<select v-model="unified" :disabled="!!state.testing?.length">
        <option :value="true">统一延迟</option><option :value="false">首次延迟</option>
      </select></label>
    </section>
    <section>
      <h3><Cpu :size="17"/>Mihomo 内核</h3>
      <div class="row">
        <span>{{ state.running ? '运行中' : '未运行' }}<small v-if="state.version">{{ state.version }}</small></span>
        <button class="refresh" :disabled="disabled || !state.running || state.pending || !!state.testing?.length"
          @click="emit('command','restart')">
          <RotateCw :class="{spin:action==='restart'}" :size="14"/>
          {{ action==='restart' ? '正在重启…' : '重启内核' }}
        </button>
      </div>
      <small v-if="state.testing?.length">测速结束后可重启内核。</small>
      <small v-else-if="state.running">重启会短暂中断连接，并应用已保存的端口设置。{{ state.tun ? 'TUN 需要重新授权。' : '' }}</small>
      <small v-else>开启代理后可重启内核。</small>
    </section>
  </div>
</template>

<style scoped>
.settings-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,348px),1fr)); gap:16px }
section { padding:19px 20px; border:1px solid var(--line); border-radius:16px; min-width:0 }
h3, label, .row { display:flex; align-items:center; gap:10px }
h3 { margin-bottom:10px }
label,.row { justify-content:space-between; padding:9px 0; color:var(--ink); font-size:13px }
small { display:block; font-size:12px; margin-top:4px; color:var(--muted); overflow-wrap:anywhere }
.invalid { color:var(--danger) }
input { margin:0; height:34px; font-size:14px; width:124px; text-align:right }
select { width:170px }
.toggle button { padding-inline:11px }
.primary { padding-inline:14px; height:34px; border-radius:9px }
.current { font-size:12px; color:var(--secondary) }
form .row { margin-top:12px }
</style>
