<script setup>
import { tr } from './i18n.js'
import { nodeLabel } from './regions.mjs'
import { computed, ref, watch } from 'vue'
import { Cable, Cpu, Gauge, Network, LoaderCircle, RotateCw, ShieldCheck } from 'lucide-vue-next'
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
  ['system',tr('系统代理'),tr('使用 Windows 系统代理的应用将通过 Manta 连接')],
  ['tun',tr('TUN 模式'),tr('开启时接管路由和 DNS；首次使用需一次管理员授权')],
  ['local',tr('仅本机代理'),tr('仅监听本机端口，供手动配置代理的应用使用')]
]
</script>

<template>
  <div class="settings-grid">
    <section>
      <h3><Network :size="17"/>{{ tr('代理方式') }}</h3>
      <label v-for="[kind,title,description] in methods" :key="kind">
        <span>{{ title }}<small>{{ description }}</small></span>
        <ProxySwitch :kind="kind" :state="state" :disabled="disabled" @command="(...args)=>emit('command',...args)" />
      </label>
      <div class="row">{{ tr('代理模式') }}
        <ProxyModes :mode="state.mode" :modes="modes" :disabled="disabled" @change="emit('command','mode',$event)"/>
      </div>
      <small v-if="action && action!=='port'" role="status">{{ status }}</small>
      <small v-else-if="!state.current && state.mode!=='direct'">{{ tr('开启时将从当前订阅中自动选择可连接的节点。') }}</small>
      <small v-else-if="state.current">{{ tr('已选节点 ·') }} {{ state.current.key==='auto' ? tr('自动选择') : nodeLabel(state.current.name) }}</small>
    </section>
    <section>
      <h3><Cable :size="17"/>{{ tr('端口设置') }}</h3>
      <div class="row">{{ tr('混合端口') }}
        <div class="toggle">
          <button :aria-pressed="auto" @click="auto=true">{{ tr('自动分配') }}</button>
          <button :aria-pressed="!auto" @click="auto=false">{{ tr('固定端口') }}</button>
        </div>
      </div>
      <form @submit.prevent="save">
        <label>HTTP / SOCKS
          <input v-if="!auto" :aria-label="tr('混合端口')" type="text" inputmode="numeric" autocomplete="off"
            placeholder="1 – 65535" v-model.trim="port" :aria-invalid="invalid && !!port"/>
          <span v-else>{{ tr('自动') }}</span>
        </label>
        <small v-if="invalid && port" class="invalid" role="alert">{{ tr('请输入 1 至 65535 的整数。') }}</small>
        <small v-else-if="state.portWarning" class="invalid">{{ tr(state.portWarning) }}</small>
        <small v-else>{{ auto ? tr('每次开启时分配空闲端口。') : tr('首次启动自动选定，之后始终使用此端口。') }}{{ tr('更改在下次开启代理时生效。') }}</small>
        <div class="row">
          <span class="current"><template v-if="state.running">{{ tr('监听中 ·') }} <span class="copyable">127.0.0.1:{{ state.port }}</span></template><template v-else>{{ tr('当前未监听') }}</template></span>
          <button class="primary" :disabled="disabled || !dirty || invalid">
            <LoaderCircle v-if="action==='port'" class="spin" :size="14"/>{{ tr('保存端口') }}
          </button>
        </div>
      </form>
    </section>
    <section>
      <h3><Gauge :size="17"/>{{ tr('延迟测试') }}</h3>
      <label>{{ tr('测速地址') }}<select v-model="target" :disabled="!!state.testing?.length">
        <div class="picker-scroll">
          <option v-for="(title,key) in targets" :key="key" :value="key">{{ title }}</option>
        </div>
      </select></label>
      <label>{{ tr('测速方式') }}<select v-model="unified" :disabled="!!state.testing?.length || state.tun"
        :title="state.tun ? tr('TUN 使用运行中内核的统一延迟','TUN uses unified delay from the running core') : ''">
        <div class="picker-scroll">
          <option :value="true">{{ tr('统一延迟') }}</option><option :value="false">{{ tr('首次延迟') }}</option>
        </div>
      </select></label>
    </section>
    <section v-if="typeof state.tunReady === 'boolean'">
      <h3><ShieldCheck :size="17"/>{{ tr('TUN 授权') }}</h3>
      <div class="row">
        <span>{{ state.tunReady ? tr('已初始化') : tr('未初始化') }}
          <small>{{ state.tunReady ? tr('开启、关闭和重启 TUN 不再弹窗或请求管理员授权。') : tr('首次开启 TUN 时需要一次 Windows 管理员授权。') }}</small>
        </span>
        <button class="refresh" :disabled="disabled" @click="emit('command', state.tunReady ? 'tunClear' : 'tunInit')">
          <LoaderCircle v-if="action==='tunInit' || action==='tunClear'" class="spin" :size="14"/>
          {{ action==='tunInit' ? tr('正在初始化…') : action==='tunClear' ? tr('正在清除…') : state.tunReady ? tr('清除授权') : tr('初始化授权') }}
        </button>
      </div>
      <small>{{ state.tunReady ? tr('清除授权会停止 TUN 并卸载 Windows 服务，下次开启前需重新初始化。') : tr('初始化后会安装一个仅在需要时启动的 Windows 服务。') }}</small>
    </section>
    <section>
      <h3><Cpu :size="17"/>{{ tr('Mihomo 内核') }}</h3>
      <div class="row">
        <span>{{ state.running ? tr('运行中') : tr('未运行') }}<small v-if="state.version">{{ state.version }}</small></span>
        <button class="refresh" :disabled="disabled || !state.running || state.pending || !!state.testing?.length"
          @click="emit('command','restart')">
          <RotateCw :class="{spin:action==='restart'}" :size="14"/>
          {{ action==='restart' ? tr('正在重启…') : tr('重启内核') }}
        </button>
      </div>
      <small v-if="state.testing?.length">{{ tr('测速结束后可重启内核。') }}</small>
      <small v-else-if="state.running">{{ tr('重启会短暂中断连接，并应用已保存的端口设置。') }}{{ state.tun ? tr('TUN 会短暂中断。') : '' }}</small>
      <small v-else>{{ tr('开启代理后可重启内核。') }}</small>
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
