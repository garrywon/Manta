<script setup>
import { tr } from './i18n.js'
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowRightLeft, Bookmark, Check, Ellipsis, Plus, Trash2, X } from 'lucide-vue-next'
import { differences, labels } from '../electron/config.mjs'
import { makeProfile, readProfiles, resolveProfile, writeProfiles } from './profiles.mjs'
import { motion, pinLeavingCard } from './motion.js'

const props = defineProps({
  adapter: { type: Object, required: true },
  draft: { type: Object, required: true },
  loading: Boolean,
  demo: Boolean
})
const emit = defineEmits(['switch', 'changed'])
const saved = ref([])
const grid = ref(null)
const unavailable = ref(false)
const dialog = ref()
const mode = ref('')
const index = ref(-1)
const draft = ref(null)
const name = ref('')
const warning = ref('')
const headings = { save: tr('保存配置'), edit: tr('管理配置'), remove: tr('删除配置'), replace: tr('切换配置') }
const groups = [
  { title:tr('IP 地址设置'), key:'ipMode', fields:['ip','mask','gateway'] },
  { title:tr('DNS 服务器设置'), key:'dnsMode', fields:['primary','secondary'] }
]
const items = computed(() => saved.value.map(p => ({ ...p, ...resolveProfile(props.adapter, p) })))
const chosen = computed(() => items.value[index.value])
const shortDescription = ({config,gateway}) => {
  if (!config) return tr('待补全 · ') + gateway
  const ip = config.ipMode === 'auto' ? 'DHCP' : config.ip
  return ip + ' · ' + (config.dnsMode === 'auto' ? tr('自动 DNS') : config.primary)
}

watch(() => props.adapter, adapter => {
  try {
    saved.value = readProfiles(localStorage, adapter)
    unavailable.value = false
  } catch {
    unavailable.value = true
    saved.value = []
  }
}, { immediate: true })

// Animate the space occupied by whole rows as well as the individual cards.
watch(()=>saved.value.length, async (_, __, cleanup)=>{
  const list = grid.value
  if (!list || !motion.value) return
  const before = list.offsetHeight
  await nextTick()
  if (list !== grid.value || !motion.value || before === list.offsetHeight) return
  const resize = list.animate({height:[before+'px',list.offsetHeight+'px']},
    {duration:280,easing:'cubic-bezier(.22,.75,.28,1)'})
  cleanup(()=>resize.cancel())
})

async function open(action, i = -1) {
  index.value = i
  mode.value = action
  warning.value = ''
  name.value = chosen.value?.name || ''
  const item = chosen.value
  draft.value = !item ? { ...props.draft } : item.target ? { ...item.target } :
    { ...props.adapter.config, ipMode:'manual', gateway:item.gateway }
  await nextTick()
  dialog.value.showModal()
  dialog.value.querySelector('input')?.select()
}

function close() {
  dialog.value.close()
  mode.value = ''
}

function save() {
  const next = [...saved.value]
  try {
    if (mode.value === 'save') {
      next.unshift(makeProfile(name.value, draft.value))
    } else if (mode.value === 'edit') {
      next[index.value] = makeProfile(name.value, draft.value)
    } else if (mode.value === 'remove') {
      next.splice(index.value, 1)
    } else return
    saved.value = writeProfiles(localStorage, props.adapter.id, next)
    emit('changed')
    close()
  } catch (error) {
    warning.value = error instanceof DOMException ? tr('本地存储失败，请检查磁盘空间和应用权限。') : error.message
  }
}

function switchTo(i) {
  const item = items.value[i]
  if (props.loading || props.demo || !item || item.reason || item.active) return
  if (mode.value !== 'replace' && differences(props.adapter.config, props.draft).length &&
      differences(props.draft, item.target).length) {
    open('replace', i)
    return
  }
  if (dialog.value.open) close()
  emit('switch', { ...item.target })
}
</script>

<template>
  <section class="quick" :aria-label="tr('快捷配置')">
    <div class="group-title">
      <Bookmark :size="18" /><h3>{{ tr('快捷配置') }}</h3>
      <button class="save" :disabled="loading || !!adapter.blocked || unavailable" @click="open('save')">
        <Plus :size="16" />{{ tr('保存配置') }}
      </button>
    </div>
    <p v-if="unavailable" class="invalid">{{ tr('无法读取本地配置，原数据已保留。') }}</p>
    <div v-else ref="grid" class="profiles">
      <TransitionGroup name="preset" @before-leave="pinLeavingCard">
        <p v-if="!items.length" key="empty" class="hint">{{ tr('保存完整的 IPv4 与 DNS 设置，下次可直接切换。') }}</p>
        <div v-for="(p,i) in items" :key="'preset:'+p.name" class="profile" :class="{ active: p.active }">
          <div class="summary" :title="p.name + ' · ' + shortDescription(p)">
            <b>{{ p.name }}</b>
            <small>{{ shortDescription(p) }}</small>
          </div>
          <button v-if="!p.config" class="switch" :disabled="loading || !!adapter.blocked" @click="open('edit',i)">{{ tr('补全') }}</button>
          <span v-else-if="p.active" class="current"><Check :size="15" />{{ tr('使用中') }}</span>
          <button v-else class="switch" :disabled="loading || !!p.reason || demo"
            :aria-label="tr('切换到') + p.name" :title="tr(p.reason) || (demo ? tr('演示模式仅供预览') : tr('直接请求应用此配置'))"
            @click="switchTo(i)">
            <ArrowRightLeft :size="14" />{{ p.reason ? tr('不可用') : tr('切换') }}
          </button>
          <button class="icon-btn" :disabled="loading" :aria-label="tr('管理','Manage ') + p.name" :title="tr('编辑或删除配置')" @click="open('edit',i)">
            <Ellipsis :size="17" />
          </button>
        </div>
      </TransitionGroup>
    </div>

    <dialog ref="dialog" @cancel="mode = ''" aria-labelledby="profile-title">
      <div class="modal-heading">
        <h2 id="profile-title">{{ headings[mode] }}</h2>
        <button class="icon-btn" :aria-label="tr('关闭')" @click="close"><X :size="19" /></button>
      </div>
      <form v-if="mode === 'save' || mode === 'edit'" @submit.prevent="save">
        <label>{{ tr('配置名称') }}
          <input v-model="name" maxlength="32" :placeholder="tr('例如：办公网络')" autocomplete="off" required />
        </label>
        <p v-if="chosen && !chosen.config" class="hint">{{ tr('旧配置只记录了网关。请核对 IP、掩码和 DNS，避免将临时租约误设为静态地址。') }}</p>
        <div v-for="group in groups" :key="group.key" class="config-group">
          <div class="group-title">
            <strong>{{ group.title }}</strong>
            <div class="toggle" role="group" :aria-label="group.title">
              <button v-for="(text,key) in {auto:tr('自动获取'),manual:tr('手动设置')}" :key="key" type="button"
                :aria-pressed="draft[group.key] === key" @click="draft[group.key] = key; warning = ''">{{ text }}</button>
            </div>
          </div>
          <div v-if="draft[group.key] === 'manual'" class="fields">
            <label v-for="key in group.fields" :key="key">{{ tr(labels[key]) }}
              <input v-model.trim="draft[key]" :aria-label="tr(labels[key])" maxlength="15" autocomplete="off"
                :placeholder="key === 'gateway' || key === 'secondary' ? tr('可留空') : tr('必填')" />
            </label>
          </div>
        </div>
        <p class="hint">{{ adapter.name }} {{ tr('· 切换时应用整套 IPv4 和 DNS 设置。保存不会更改网络。') }}</p>
        <p v-if="warning" role="alert" class="invalid">{{ tr(warning) }}</p>
        <div class="actions">
          <button v-if="mode === 'edit'" type="button" class="remove" @click="mode = 'remove'; warning = ''"><Trash2 :size="15" />{{ tr('删除') }}</button>
          <button type="button" @click="close">{{ tr('取消') }}</button>
          <button class="primary" :disabled="!name.trim()">{{ tr('保存') }}</button>
        </div>
      </form>
      <template v-else-if="mode === 'remove'">
        <p>{{ tr('确定删除「') }}{{ chosen.name }}{{ tr('」吗？当前网络设置不会改变。') }}</p>
        <div class="invalid" role="alert">{{ tr(warning) }}</div>
        <div class="actions"><button @click="close">{{ tr('取消') }}</button><button class="primary danger" @click="save">{{ tr('确认删除') }}</button></div>
      </template>
      <template v-else-if="mode === 'replace'">
        <p>{{ tr('当前网卡有未应用的编辑。切换到「') }}{{ chosen.name }}{{ tr('」会放弃这些编辑。') }}</p>
        <div class="actions"><button @click="close">{{ tr('返回编辑') }}</button><button class="primary" @click="switchTo(index)">{{ tr('放弃编辑并切换') }}</button></div>
      </template>
    </dialog>
  </section>
</template>

<style scoped>
.group-title { margin-bottom: 10px }
.save { gap: 4px; margin-left: auto; padding: 5px 8px; font-size: 13px; color: var(--secondary) }
.hint { color: var(--muted); font-size: 13px }
.profiles {
  position:relative; display:grid; grid-template-columns:repeat(2,minmax(0,1fr));
  align-content:start; gap:12px;
}
.profiles .hint { grid-column:1/-1 }
.preset-move,.preset-enter-active { transition:transform .28s cubic-bezier(.22,.75,.28,1),opacity .2s }
.preset-leave-active { position:absolute; pointer-events:none; transition:transform .18s ease-in,opacity .15s }
.preset-enter-from { opacity:0; transform:translateY(-12px) scale(.97) }
.preset-leave-to { opacity:0; transform:translateY(9px) scale(.96) }
.profile { display: flex; align-items: center; gap: 7px; border: 1px solid var(--line); border-radius: 14px; padding: 14px 10px 14px 17px; min-width: 0 }
.profile.active { background: var(--soft); border-color: var(--selected) }
.summary small { margin-top: 2px; display: block; overflow: hidden; text-overflow: ellipsis }
.current, .switch { display: inline-flex; align-items: center; gap: 4px; flex: none; font-size: 13px }
.current { color: var(--green) }
.switch { padding: 6px 12px; border-radius: 9px; color: var(--canvas); background: var(--accent) }
.switch:hover:enabled { background: var(--accent-hover); color: var(--canvas) }
.switch:disabled { background: var(--soft) }
.profile .icon-btn { width: 27px; height: 30px; flex: none }
.quick button:disabled { color: var(--faint) }
dialog { width:560px; max-height:calc(100vh - 24px); overflow-wrap:anywhere }
form > label { display:block; margin-top:16px }
.config-group { border-top:1px solid var(--line); margin-top:16px; padding-top:14px }
.config-group .group-title { margin-bottom:0; font-size:14px }
.fields { gap:10px; margin-top:10px }
.fields input { height:36px; font-size:13px; padding:0 8px }
form .hint { margin-bottom:0; font-size:12px }
@media (max-height:620px) {
  dialog { padding:16px 20px }
  .config-group { margin-top:12px; padding-top:10px }
  .actions { margin-top:12px }
}
.actions .remove { margin-right: auto; color: var(--danger); border: none }
.danger { background: #b63932; color: white }
.danger:enabled:hover { background: #982e28; color: white }
@media (max-width: 1000px), (max-height: 720px) {
  .group-title { margin-bottom: 7px }
  .profile { padding: 10px 5px 10px 12px; gap: 4px }
  .switch { padding: 5px 9px }
}
</style>
