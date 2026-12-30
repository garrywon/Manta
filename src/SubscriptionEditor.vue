<script setup>
import { tr } from './i18n.js'
import { ref, onMounted } from 'vue'
import { Eye, EyeOff, X, LoaderCircle } from 'lucide-vue-next'

const props = defineProps({ initial:Object })
const emit = defineEmits(['close','saved'])
const dialog = ref()
const form = ref({...props.initial})
const reveal = ref(false)
const saving = ref(false)
const error = ref('')
const routes = { system:tr('使用系统代理更新'), core:tr('使用内核代理更新') }
onMounted(() => dialog.value.showModal())

async function save() {
  if (saving.value) return
  error.value = ''
  saving.value = true
  try {
    const result = await window.subscriptions.edit({...form.value})
    if (result.error) { error.value = result.error; return }
    emit('saved',result.item)
    dialog.value.close()
  } catch { error.value = tr('无法保存订阅，请稍后重试。') }
  finally { saving.value = false }
}
</script>

<template>
  <dialog ref="dialog" :aria-label="tr('编辑订阅')" @close="emit('close')" @cancel="saving && $event.preventDefault()">
    <form @submit.prevent="save" autocomplete="off">
      <div class="modal-heading">
        <h2>{{ tr('编辑订阅') }}</h2>
        <button type="button" class="icon-btn" :aria-label="tr('关闭')" :disabled="saving" @click="dialog.close()"><X :size="17"/></button>
      </div>
      <fieldset :disabled="saving">
        <div class="pair">
          <label>{{ tr('类型') }}<select v-model="form.type" :aria-label="tr('类型')">
            <div class="picker-scroll">
              <option value="remote">{{ tr('Remote · 远程') }}</option>
              <option value="local">{{ tr('Local · 本地') }}</option>
            </div>
          </select></label>
          <label>{{ tr('名称') }}<input v-model="form.name" maxlength="48" required /></label>
        </div>
        <label>{{ tr('描述') }}<input v-model="form.description" maxlength="240" :placeholder="tr('可选')" /></label>
        <template v-if="form.type==='remote'">
          <label>{{ tr('订阅链接') }}
            <span class="link">
              <input v-model="form.url" :aria-label="tr('订阅链接')" :type="reveal ? 'text' : 'password'" maxlength="8192"
                required spellcheck="false" autocomplete="off" @input="form.insecure=false"/>
              <button type="button" class="icon-btn" :aria-label="reveal ? tr('隐藏链接') : tr('显示链接')" @click="reveal=!reveal">
                <component :is="reveal ? EyeOff : Eye" :size="16"/>
              </button>
            </span>
          </label>
          <p v-if="/^http:\/\//i.test(form.url.trim())" class="warning">{{ tr('HTTP 会明文传输订阅信息，建议使用 HTTPS。') }}</p>
          <div class="pair options">
            <label>User Agent<input v-model="form.userAgent" placeholder="clash.meta/Manta" maxlength="512" spellcheck="false" /></label>
            <label>{{ tr('更新间隔') }} <em>{{ tr('（分钟）') }}</em><input v-model.number="form.intervalMinutes" :aria-label="tr('更新间隔')" type="number" min="0" max="525600" step="1" required /></label>
          </div>
          <small>{{ tr('间隔填 0 关闭自动更新。两个代理都关闭时直连更新。') }}</small>
          <div class="switches">
            <div v-for="(text,key) in routes" :key="key">{{ text }}
              <button type="button" role="switch" :aria-label="text" :aria-checked="form.route===key"
                @click="form.route = form.route===key ? 'direct' : key" />
            </div>
            <div>{{ tr('允许无效证书') }} <em class="warning">{{ tr('（危险）') }}</em>
              <button type="button" role="switch" :aria-label="tr('允许无效证书')" :aria-checked="form.insecure" @click="form.insecure=!form.insecure" />
            </div>
          </div>
          <p v-if="form.insecure" class="warning">{{ tr('此订阅将跳过证书验证，链接和配置可能被窃取或篡改。') }}</p>
        </template>
        <p v-else>{{ tr('本地配置保留当前节点、规则和用量快照。保存后将移除订阅链接并停止更新。') }}</p>
      </fieldset>
      <p v-if="error" role="alert">{{ tr(error) }}</p>
      <div class="actions">
        <button type="button" :disabled="saving" @click="dialog.close()">{{ tr('取消') }}</button>
        <button class="primary" :disabled="saving || !form.name.trim()">
          <LoaderCircle v-if="saving" class="spin" :size="15"/>{{ saving ? tr('正在保存…') : tr('保存') }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
dialog { width:500px; padding:19px 23px 22px; max-height:calc(100dvh - 32px) }
fieldset { display:grid; gap:14px; border:0; padding:0; margin:15px 0 0; min-width:0 }
.pair { display:grid; gap:14px; grid-template-columns:155px minmax(0,1fr) }
.options { grid-template-columns:minmax(0,1fr) 145px }
select,input { margin-top:6px; height:37px; width:100%; font-size:13px; color:var(--ink) }
.link { display:block; position:relative }
.link input { padding-right:39px }
.link button { position:absolute; right:3px; top:2px }
small,p { margin:0; font-size:12px; color:var(--muted); line-height:1.6 }
small,.warning { margin-top:-6px }
.warning { color:var(--warning) }
[role=alert] { color:var(--danger); margin-top:12px }
.switches { border-top:1px solid var(--line); padding-top:10px }
.switches div { display:flex; align-items:center; height:35px; font-size:13px }
.switches em { margin:0 }
[role=switch] { width:34px; height:20px; margin-left:auto; background:var(--faint); border-radius:12px; justify-content:flex-start }
[role=switch]:hover:enabled { background:var(--muted) }
[role=switch]::after { content:''; width:16px; height:16px; margin-left:2px; border-radius:50%; background:white; transition:transform .2s }
[role=switch][aria-checked=true], [role=switch][aria-checked=true]:hover:enabled { background:var(--ink) }
[aria-checked=true]::after { transform:translateX(14px); background:var(--canvas) }
.actions { margin-top:16px }
</style>
