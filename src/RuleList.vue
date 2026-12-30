<script setup>
import { tr } from './i18n.js'
import { computed, ref, shallowRef, watch } from 'vue'
import ListDock from './ListDock.vue'
import { ListFilter } from 'lucide-vue-next'

const props = defineProps({ items:Array, plan:Object, scrolled:Boolean })
const emit = defineEmits(['top','import'])
const chosen = ref('')
const plan = computed(() => props.items.find(item => item.id === chosen.value) || props.plan)
const query = ref('')
const kind = ref('')
const rows = shallowRef([])
const legacy = ref(false)
const loading = ref(false)
const error = ref('')
const index = ref(0)
const size = 80
const policies = { DIRECT:tr('直连'), REJECT:tr('拒绝'), GLOBAL:tr('当前节点') }
const types = computed(() => [...new Set(rows.value.map(r => r.kind))].sort())
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase()
  return rows.value.filter(r => (!kind.value || kind.value === r.kind) &&
    (!term || r.text.toLowerCase().includes(term) || r.action.includes(term)))
})
const page = computed(() => filtered.value.slice(index.value * size, (index.value+1) * size))
const count = computed(() => rows.value.filter(r => r.policy).length)

watch(() => props.plan?.id, () => { chosen.value = '' })
watch([query,kind,chosen], () => { index.value = 0; emit('top') })
watch(plan, async (item, old, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true })
  error.value = ''
  legacy.value = false
  rows.value = []
  index.value = 0
  if (old?.id !== item?.id) query.value = kind.value = ''
  loading.value = !!item
  if (!item) return
  try {
    const result = await window.subscriptions.rules(item.id)
    if (stale) return
    if (result.error) { error.value = result.error; return }
    legacy.value = !!result.legacy
    const accepted = new Map(result.indexes.map((n,i) => [n,result.policies[i]]))
    rows.value = result.lines.map((text,i) => {
      const separator = text.indexOf(',')
      const type = separator < 0 ? tr('其他') : text.slice(0, separator).trim().toUpperCase()
      const policy = accepted.get(i)
      const parts = text.slice(separator+1).split(',').map(part => part.trim())
      const option = parts.at(-1) === 'no-resolve' ? parts.pop() : ''
      const target = parts.length > 1 || type === 'MATCH' ? parts.pop() : ''
      return { number:i+1, text, kind:type, value:parts.join(','), target, option,
        policy, action:policies[policy] || tr('未采用') }
    })
    if (!types.value.includes(kind.value)) kind.value = ''
  } catch { if (!stale) error.value = tr('无法读取本地规则，请重新打开客户端。') }
  finally { if (!stale) loading.value = false }
}, { immediate:true })
</script>

<template>
  <ListDock v-if="items.length" :name="tr('规则')" :placeholder="tr('搜索规则、域名或策略')" v-model:query="query"
    v-model:index="index" :size="size" :count="filtered.length" :unit="tr('条规则')" :scrolled="scrolled"
    :filtered="!!(kind || chosen)" @clear="kind=chosen=''" @top="emit('top',$event)">
    <label>{{ tr('订阅') }}<select :aria-label="tr('查看订阅规则')" :value="plan?.id" @change="chosen=$event.target.value">
      <div class="picker-scroll">
        <option v-for="s in items" :key="s.id" :value="s.id">{{ s.name }}</option>
      </div>
    </select></label>
    <label>{{ tr('规则类型') }}<select :aria-label="tr('规则类型')" v-model="kind">
      <div class="picker-scroll">
        <option value="">{{ tr('全部类型') }}</option>
        <option v-for="type in types" :key="type">{{ type }}</option>
      </div>
    </select></label>
  </ListDock>
  <div v-if="!plan" class="blank"><ListFilter/><p>{{ tr('暂无订阅') }}</p><button class="refresh" @click="emit('import')">{{ tr('去导入订阅') }}</button></div>
  <p v-else-if="loading || error" class="blank">{{ tr(error) || tr('正在读取规则…') }}</p>
  <template v-else>
    <div class="meta">
      <span>{{ plan.name }} {{ tr('· 共') }} {{ rows.length }} {{ tr('条 · 规则模式采用') }} {{ count }} {{ tr('条') }}</span>
      <span v-if="query || kind">{{ tr('筛选结果') }} {{ filtered.length }} {{ tr('条') }}</span>
      <p v-if="legacy">{{ tr('旧版仅保存了转换后的规则。下次更新此订阅后可查看完整列表。') }}</p>
      <p v-else-if="count < rows.length">{{ tr('不支持的规则和兜底规则之后的条目仅供查看。外部规则集只展示引用。') }}</p>
    </div>
    <div v-if="page.length" class="rule-cards">
      <section v-for="row in page" :key="row.number" class="rule-card" :title="row.text">
        <div><span>#{{ row.number }}</span><strong>{{ row.kind }}</strong><span class="policy" :class="row.policy">{{ row.action }}</span></div>
        <b :class="{copyable:row.value}">{{ row.value || tr('其余全部') }}</b>
        <div>{{ tr('订阅策略 ·') }} {{ row.target || '—' }}<span v-if="row.option">{{ row.option }}</span></div>
      </section>
    </div>
    <p v-else class="blank">{{ rows.length ? tr('没有匹配的规则') : legacy ? tr('暂无已保存规则') : tr('此订阅未提供规则') }}</p>
  </template>
</template>

<style scoped>
.blank { display:grid; justify-items:center; gap:16px; padding:9vh 0; color:var(--muted) }
.meta { display:flex; gap:6px 16px; align-items:center; justify-content:space-between; flex-wrap:wrap; font-size:12px; color:var(--muted) }
.meta { white-space:normal }
.meta p { flex-basis:100% }
.rule-cards { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(245px,100%),1fr)); gap:10px }
.rule-card { border:1px solid var(--line); border-radius:13px; padding:13px 15px; min-width:0 }
.rule-card div { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--muted); overflow-wrap:anywhere }
.rule-card strong { color:var(--secondary); font-size:11px; font-weight:550 }
.rule-card b { display:block; margin:10px 0; font-size:14px; font-weight:550; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.policy { margin-left:auto; flex:none; font-weight:500 }
.DIRECT { color:var(--green) }
.REJECT { color:var(--danger) }
.GLOBAL { color:light-dark(#2667ae,#83bfff) }
</style>
