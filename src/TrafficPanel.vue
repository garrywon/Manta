<script setup>
import { tr } from './i18n.js'
import { computed, ref, watch } from 'vue'
import ListDock from './ListDock.vue'
import ConnectionTopology from './ConnectionTopology.vue'
import { connectionView } from './appearance.js'
import { ArrowDown, ArrowUp, Unplug, X } from 'lucide-vue-next'
import { formatBytes } from './format.mjs'

const props = defineProps({ stats:Object, running:Boolean, scrolled:Boolean })
const emit = defineEmits(['notify','nodes','top'])
const query = ref('')
const closing = ref('')
const confirm = ref()
const size = connectionView.value === 'topology' ? 24 : 50
const index = ref(0)
const network = ref('')
const process = ref('')
watch([query,network,process], () => { index.value=0; emit('top') })
watch(() => props.running, running => { if (!running) confirm.value.close() })
const rows = computed(() => props.stats?.connections || [])
const options = key => computed(()=>[...new Set(rows.value.map(c=>c[key]).filter(Boolean))].sort())
const networks = options('network')
const processes = options('process')
const matches = computed(() => {
  const key = query.value.trim().toLowerCase()
  return rows.value.filter(c => (!network.value || c.network===network.value) && (!process.value || c.process===process.value) &&
    (!key || [c.host,c.port,c.process,c.network,c.type,c.rule].join(' ').toLowerCase().includes(key)))
})
watch(()=>matches.value.length, count=>{ index.value=Math.max(0,Math.min(index.value,Math.ceil(count/size)-1)) })
const page = computed(()=>matches.value.slice(index.value*size,(index.value+1)*size))
function age(start) {
  if (!start) return '—'
  const seconds = Math.max(0, Math.floor((props.stats.time - start) / 1000))
  const pad = n => String(n).padStart(2,'0')
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':')
}
async function disconnect(id) {
  if (closing.value) return
  closing.value = id
  try {
    const { error } = await window.vpn.disconnect(id)
    emit('notify', {ok:!error, message:error || (id === 'all' ? tr('已断开全部连接。') : tr('已断开连接。'))})
  } catch { emit('notify', {ok:false, message:tr('断开失败，请检查内核状态。')}) }
  finally { closing.value = '' }
}
</script>

<template>
  <ConnectionTopology v-if="connectionView==='topology'" :rows="page" :unavailable="stats?.unavailable"
    :total="rows.length" :count="matches.length" :size="size" :age="age" :closing="!!closing"
    v-model:query="query" v-model:index="index" @disconnect="disconnect" @confirm="confirm.showModal()" />
  <section v-else-if="!running" class="traffic-box blank">
    <p>{{ tr('开启代理后可查看活动连接。点击左下角按钮展开实时流量。') }}</p>
    <button class="primary" @click="emit('nodes')">{{ tr('选择节点') }}</button>
  </section>
  <section v-else class="traffic-box">
    <p v-if="stats?.unavailable" class="stale" role="status">{{ tr('读取失败，正在重试…') }}</p>
    <div class="head">
      <h3>{{ tr('活动连接') }} <small>{{ rows.length }}</small></h3>
      <ListDock :name="tr('连接')" :placeholder="tr('搜索地址、进程或协议')" v-model:query="query" v-model:index="index"
        :size="size" :count="matches.length" :unit="tr('条连接')" :scrolled="scrolled" :filtered="!!(network || process)"
        @top="emit('top',$event)" @clear="network=process=''">
        <label>{{ tr('协议') }}<select v-model="network" :aria-label="tr('连接协议')">
          <div class="picker-scroll">
            <option value="">{{ tr('全部协议') }}</option><option v-for="n in networks" :key="n">{{ n }}</option>
            <option v-if="network && !networks.includes(network)">{{ network }}</option>
          </div>
        </select></label>
        <label>{{ tr('进程') }}<select v-model="process" :aria-label="tr('连接进程')">
          <div class="picker-scroll">
            <option value="">{{ tr('全部进程') }}</option><option v-for="p in processes" :key="p">{{ p }}</option>
            <option v-if="process && !processes.includes(process)">{{ process }}</option>
          </div>
        </select></label>
      </ListDock>
      <button class="refresh" :disabled="!rows.length || !!closing || stats?.unavailable" @click="confirm.showModal()">
        <Unplug :size="14" />{{ tr('断开全部') }}
      </button>
    </div>
    <div v-if="stats?.history" class="totals">
      <ArrowDown :size="13" />{{ tr('累计下载') }} {{ formatBytes(stats.download) }}
      <ArrowUp :size="13" />{{ tr('累计上传') }} {{ formatBytes(stats.upload) }}
    </div>
    <div class="connection-grid">
    <div v-for="c in page" :key="c.id" class="connection">
      <div class="summary">
        <b class="copyable" :title="c.host">{{ c.host }}{{ c.port ? ':' + c.port : '' }}</b>
        <small>{{ [c.process, c.network, c.type, c.rule].filter(Boolean).join(' · ') }}</small>
      </div>
      <div class="volume"><span><ArrowDown :size="12" />{{ formatBytes(c.download) }}</span>
        <span><ArrowUp :size="12" />{{ formatBytes(c.upload) }}</span></div>
      <small>{{ age(c.start) }}</small>
      <button class="icon-btn" :aria-label="tr('断开 ') + c.host" :title="tr('断开连接')" :disabled="!!closing || stats?.unavailable" @click="disconnect(c.id)"><X :size="15" /></button>
    </div>
    </div>
    <p v-if="!matches.length" class="blank">{{ rows.length ? tr('没有匹配的连接') : stats?.unavailable ? tr('暂时无法读取连接') : tr('暂无活动连接') }}</p>
  </section>
  <dialog ref="confirm" :aria-label="tr('断开全部连接')">
    <h2>{{ tr('断开全部连接？') }}</h2>
    <p>{{ tr('将断开此刻通过 Manta 的所有连接，包括搜索结果之外的连接。正在进行的下载可能中断，应用也可能自动重连。') }}</p>
    <div class="actions">
      <button @click="confirm.close()">{{ tr('取消') }}</button>
      <button class="primary" :disabled="!rows.length || stats?.unavailable" @click="confirm.close(); disconnect('all')">{{ tr('确认断开') }}</button>
    </div>
  </dialog>
</template>

<style scoped>
.traffic-box.blank { padding: 18px 21px; border: 1px solid var(--line); border-radius: 15px }
.head, .totals, .connection, .volume, .volume span { display:flex; align-items:center; gap:10px }
.head { flex-wrap:wrap; margin-bottom:15px }
.head h3 { margin-right:auto }
small, .blank { font-weight:400; font-size:12px; color:var(--muted) }
.head h3 small { margin-left:5px }
.blank { text-align:center; padding:30px 0; font-size:13px }
.blank button { margin-top:18px }
.totals, .stale { margin-bottom:15px; font-size:12px; color:var(--muted) }
.totals svg + svg { margin-left:14px }
.connection-grid { display:grid; gap:10px; grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr)) }
.connection { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:13px 6px; border:1px solid var(--line); border-radius:14px; padding:15px; font-size:14px }
.connection .icon-btn { grid-area:1/2; margin-left:auto }
.summary { min-width:0 }
.summary b,.summary small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.summary small { margin-top:5px }
.volume { font-size:12px; color:var(--secondary); flex-wrap:wrap }
.volume span { gap:4px }
.volume span:first-child svg { color:var(--traffic-down) }
.volume span:last-child svg { color:var(--traffic-up) }
.icon-btn:hover:enabled { color:var(--danger) }
</style>
