<script setup>
import { language, regionSummary, tr } from './i18n.js'
import { computed, ref, watch } from 'vue'
import { Activity, Check, ChevronDown, ChevronLeft, ChevronRight, Globe2, LoaderCircle, Rss, SlidersHorizontal } from 'lucide-vue-next'
import { displayNodeName, nodeLabel } from './regions.mjs'
import { currentIntervals, toleranceOptions } from '../electron/strategy.mjs'
import { flag } from './flags.js'
import LatencyTag from './LatencyTag.vue'
const props = defineProps({ plans:Array, nodes:Array, settings:Object, targets:Object, active:Boolean, state:Object, disabled:Boolean, samples:Object, tested:Number, available:Boolean })
const emit = defineEmits(['apply','detect','cancel'])
const draft = ref({...props.settings})
watch(()=>props.settings, value=>{draft.value={...value}})
const expanded = ref(false)
const editing = ref(false)
const page = ref(0)
const excluded = computed(()=>new Set(draft.value.excludedSubscriptions))
const included = computed(()=>props.plans.filter(p=>!excluded.value.has(p.id)))
const subscriptionLabel = computed(()=>{
  if (!included.value.length) return tr('未选择订阅','No subscriptions selected')
  if (included.value.length===props.plans.length) return tr('全部可用订阅')
  return included.value.map(p=>p.name).join('、')
})
function togglePlan(id) {
  const ids = draft.value.excludedSubscriptions
  draft.value.excludedSubscriptions = excluded.value.has(id) ? ids.filter(v=>v!==id) : [...ids,id].sort()
}
const scopedNodes = computed(()=>props.nodes.filter(n=>!excluded.value.has(n.subscriptionId)))
const pageCount = computed(()=>Math.ceil(scopedNodes.value.length/12))
watch(pageCount, count=>{page.value=Math.max(0,Math.min(count-1,page.value))})
const regions = computed(()=>[...new Map(scopedNodes.value.filter(n=>n.region).map(n=>[n.region.code,n.region])).values()]
  .sort((a,b)=>a.label.localeCompare(b.label,language.value)))
const inScope = node=>!draft.value.region.length || draft.value.region.includes(node.region?.code)
const count = computed(()=>scopedNodes.value.filter(inScope).length)
const label = computed(()=>regionSummary(draft.value.region,props.nodes))
const missing = computed(()=>draft.value.region.filter(code=>!regions.value.some(r=>r.code===code)))
function toggle(code) {
  const codes = draft.value.region
  draft.value.region = (codes.includes(code) ? codes.filter(c=>c!==code) : [...codes,code]).sort()
}
const changed = computed(()=>Object.keys(draft.value).some(k=>Array.isArray(draft.value[k])
  ? draft.value[k].join()!==props.settings[k].join() : draft.value[k]!==props.settings[k]))
const selected = computed(()=>props.active && props.state.current?.key==='auto')
const currentKey = computed(()=>{
  const {running,mode,current,autoNode} = props.state
  if (!running || mode==='direct') return
  return current?.key==='auto' ? (autoNode?.alive ? autoNode.key : undefined) : current?.key
})
const catalog = computed(()=>{
  const nodes = scopedNodes.value
  const current = nodes.find(n=>n.key===currentKey.value)
  return current ? [current,...nodes.filter(n=>n!==current)] : nodes
})
const measuring = computed(()=>!!props.state.strategyTest)
const blocked = computed(()=>props.state.tun && (!selected.value || props.state.mode==='direct' || draft.value.target!==props.settings.target))
const results = computed(()=>props.samples[draft.value.target] || {})
const pending = computed(()=>new Set(measuring.value ? props.state.testing : []))
function detect() {
  if (measuring.value) return emit('cancel')
  expanded.value = true
  emit('detect',{target:draft.value.target,excludedSubscriptions:[...draft.value.excludedSubscriptions]})
}
const intervalText = n=>n<60 ? n+tr(' 秒') : n/60+tr(' 分钟')
</script>

<template>
  <section class="strategy" :class="{selected}">
    <div class="head">
      <span class="symbol"><Activity :size="19"/></span>
      <div class="name">
        <h3>{{ tr('自动选择') }}<Check v-if="selected" :size="15" :aria-label="tr('当前策略')"/></h3>
        <small>{{ count }} {{ tr('个候选节点','candidate nodes') }}</small>
      </div>
      <button class="apply" :class="{use:changed}" :disabled="disabled || !count"
        @click="emit('apply',{...draft,region:[...draft.region],excludedSubscriptions:[...draft.excludedSubscriptions]})">
        {{ changed ? tr('保存并使用') : selected ? tr('当前策略') : tr('使用策略') }}
      </button>
      <button class="icon-btn" :aria-label="tr('设置自动选择')" :title="tr('设置自动选择')" :aria-expanded="editing" @click="editing=!editing">
        <SlidersHorizontal :size="16"/>
      </button>
    </div>
    <Transition name="fold">
      <div v-if="editing" class="fold">
        <div>
          <div class="config">
            <div class="region-field">{{ tr('包含订阅','Included subscriptions') }}
              <button class="picker subscriptions" :aria-label="tr('包含订阅','Included subscriptions')" :title="subscriptionLabel"
                popovertarget="strategy-subscriptions" :disabled="!plans.length || measuring">
                <span>{{ subscriptionLabel }}</span><ChevronDown :size="15"/>
              </button>
              <div class="frost picker-menu" id="strategy-subscriptions" popover="auto" role="group" :aria-label="tr('选择多个订阅','Select subscriptions')">
                <div class="picker-scroll">
                  <button :aria-pressed="!excluded.size" @click="draft.excludedSubscriptions=[]">
                    <Rss :size="15"/>{{ tr('全部可用订阅') }}<Check v-if="!excluded.size" :size="15"/>
                  </button>
                  <button v-for="p in plans" :key="p.id" :title="p.name" :aria-pressed="!excluded.has(p.id)" @click="togglePlan(p.id)">
                    <span>{{ p.name }}</span><Check v-if="!excluded.has(p.id)" :size="15"/>
                  </button>
                </div>
              </div>
            </div>
            <div class="region-field">{{ tr('固定地区') }}
              <button class="picker" :aria-label="tr('固定地区')" :title="label" popovertarget="strategy-regions">
                <span>{{ label }}</span><ChevronDown :size="15"/>
              </button>
              <div class="frost picker-menu region-menu" id="strategy-regions" popover="auto" role="group" :aria-label="tr('选择多个地区')">
                <div class="picker-scroll">
                  <button :aria-pressed="!draft.region.length" @click="draft.region=[]">
                    <Globe2 :size="16"/>{{ tr('全部地区') }}<Check v-if="!draft.region.length" :size="15"/>
                  </button>
                  <button v-for="code in missing" :key="code" aria-pressed="true" @click="toggle(code)">
                    {{ code.toUpperCase() }} {{ tr('· 暂无节点') }}<Check :size="15"/>
                  </button>
                  <button v-for="r in regions" :key="r.code" :aria-pressed="draft.region.includes(r.code)" @click="toggle(r.code)">
                    <img :src="flag(r.code)" alt=""/>{{ r.label }}<Check v-if="draft.region.includes(r.code)" :size="15"/>
                  </button>
                </div>
              </div>
            </div>
            <label>{{ tr('当前节点检测间隔','Current node interval') }}<select v-model="draft.currentInterval" :aria-label="tr('当前节点检测间隔','Current node interval')">
              <div class="picker-scroll">
                <option v-for="n in currentIntervals" :key="n" :value="n">{{ intervalText(n) }}</option>
              </div>
            </select></label>
            <label>{{ tr('全局检测间隔','Global interval') }}<select v-model="draft.interval" :aria-label="tr('全局检测间隔','Global interval')">
              <div class="picker-scroll">
                <option v-for="n in [30,60,180,300,600,900]" :key="n" :value="n">{{ intervalText(n) }}</option>
              </div>
            </select></label>
            <label>{{ tr('切换阈值') }}<select v-model="draft.tolerance" :aria-label="tr('切换阈值')">
              <div class="picker-scroll">
                <option v-for="n in toleranceOptions" :key="n" :value="n">{{ n }} ms</option>
              </div>
            </select></label>
            <label>{{ tr('检测地址') }}<select v-model="draft.target" :aria-label="tr('策略检测地址')" :disabled="measuring">
              <div class="picker-scroll">
                <option v-for="(label,key) in targets" :key="key" :value="key">{{ label }}</option>
              </div>
            </select></label>
          </div>
        </div>
      </div>
    </Transition>
    <div class="foot">
      <button class="disclose" :aria-expanded="expanded" @click="expanded=!expanded">
        {{ tr('全部节点 ·') }} {{ scopedNodes.length }}<ChevronDown :size="14"/>
      </button>
      <small v-if="plans.length && !included.length">{{ tr('请至少选择一个订阅','Select at least one subscription') }}</small>
      <small v-else-if="blocked">{{ tr('TUN 下仅支持检测运行中的自动策略及其检测地址') }}</small>
      <small v-else-if="state.tun">{{ tr('TUN 下仅检测当前策略的候选节点') }}</small>
      <small v-else-if="!count">{{ tr('暂无可用节点，请调整地区或更新订阅') }}</small>
      <small v-else-if="selected && state.autoNode" class="live-node">
        <span>{{ state.autoNode.source }} · {{ displayNodeName(state.autoNode.name) }}</span>
        <LatencyTag v-if="!state.autoNode.alive || state.autoNode.delay != null" :ms="state.autoNode.alive ? state.autoNode.delay : null"/>
      </small>
      <small v-else-if="active && !selected">{{ tr('已手动选择，点击「使用策略」恢复') }}</small>
      <small v-else-if="selected && state.running && state.mode!=='direct'">{{ tr('检测中…') }}</small>
      <button class="detect" :disabled="!measuring && (!available || disabled || blocked || !scopedNodes.length)"
        :title="state.tun ? tr('检测运行中的策略候选') : tr('检测全部可用节点，包含其他分页')" @click="detect">
        <LoaderCircle v-if="measuring" class="spin" :size="14"/><Activity v-else :size="14"/>
        {{ measuring ? tr('取消 ')+tested+'/'+state.testing.length : tr('立即检测') }}
      </button>
    </div>
    <Transition name="fold">
      <div v-if="expanded" class="fold">
        <div>
          <div class="catalog">
            <div v-for="n in catalog.slice(page*12,page*12+12)" :key="n.key" class="entry" :class="{current:n.key===currentKey}" :aria-current="n.key===currentKey || undefined" :title="nodeLabel(n.name)+' · '+n.source">
              <img v-if="n.region" :src="flag(n.region.code)" alt=""/><Globe2 v-else :size="15"/>
              <div class="node-info"><span>{{ displayNodeName(n.name) }}</span><small>{{ n.source }} · {{ n.protocol }}</small></div>
              <div class="metrics">
                <LatencyTag v-if="n.key in results" :ms="results[n.key]"/>
                <span v-else>{{ pending.has(n.key) ? tr('检测中') : tr('未检测') }}</span>
                <b v-if="n.key===currentKey">{{ tr('使用中') }}</b>
                <Check v-else-if="inScope(n)" :size="14" :aria-label="tr('候选节点')"/>
              </div>
            </div>
            <div v-if="pageCount>1" class="pager">
              <button class="icon-btn" :aria-label="tr('上一页节点')" :disabled="!page" @click="page--"><ChevronLeft :size="15"/></button>
              {{ page+1 }} / {{ pageCount }}
              <button class="icon-btn" :aria-label="tr('下一页节点')" :disabled="page+1>=pageCount" @click="page++"><ChevronRight :size="15"/></button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.strategy { padding:18px 21px 15px; border:1px solid var(--line); border-radius:15px }
.selected { border-color:light-dark(#bfc9d9,#495465); background:light-dark(#4877ba05,#80acff05) }
.head,.foot,.entry,.pager { display:flex; align-items:center; gap:9px }
.name { margin-right:auto; min-width:0 }
h3 { display:flex; align-items:center; gap:5px; font-size:16px }
h3 svg { color:var(--green) }
.symbol { display:grid; place-items:center; width:36px;height:36px; border-radius:11px; background:var(--soft) }
.selected .symbol,.metrics svg { color:light-dark(#2867bd,#81b6ff) }
.head button { border:1px solid var(--line); border-radius:9px }
.apply { padding-inline:11px; height:32px; font-size:12px }
.use:enabled { color:var(--surface); background:var(--ink) }
small,.disclose,.pager { color:var(--muted); font-size:12px }
.disclose { color:var(--secondary) }
.disclose svg { transition:transform .22s }
.disclose[aria-expanded=true] svg { transform:rotate(180deg) }
.foot { margin-top:15px; justify-content:space-between }
.foot small { margin-left:auto }
.disclose,.detect { height:32px; border-radius:9px; padding:0 11px; font-size:12px; border:1px solid var(--line) }
small,.node-info span,.live-node span:first-child { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.foot .live-node { display:flex; align-items:center; gap:7px }
.fold { display:grid; grid-template-rows:1fr }
.fold > div { min-height:0; overflow:hidden }
.fold-enter-active,.fold-leave-active {
  transition:grid-template-rows .3s cubic-bezier(.22,.75,.28,1), opacity .22s ease, transform .28s ease;
}
.fold-enter-from,.fold-leave-to { grid-template-rows:0fr; opacity:0; transform:translateY(-5px) }
.fold-leave-active { pointer-events:none }
.config,.catalog { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:12px; margin-top:16px; padding-top:14px; border-top:1px solid var(--line) }
.config { grid-template-columns:repeat(auto-fit,minmax(min(100%,max(130px,30%)),1fr)) }
.config label,.region-field { min-width:0; font-size:12px; color:var(--secondary) }
.config select { width:100%; margin-top:6px }
.config .picker-scroll > * + * { margin-top:4px }
.pager { grid-column:1/-1; white-space:normal; justify-content:center }
.picker { anchor-name:--strategy-regions; display:flex; justify-content:space-between; width:100%; margin-top:6px; height:34px; padding:0 10px; border:1px solid var(--line); border-radius:10px; background:var(--surface) }
.picker span,.picker-menu span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.picker.subscriptions { anchor-name:--strategy-subscriptions }
#strategy-subscriptions { position-anchor:--strategy-subscriptions; min-width:220px }
.picker-menu { position:fixed; position-anchor:--strategy-regions; inset:auto; top:anchor(bottom); left:anchor(left); position-try-fallbacks:flip-block,flip-inline; margin:5px 0; width:max(190px, anchor-size(width)); padding:5px; --picker-limit:min(39vh,320px); border-radius:13px; overflow:hidden }
.picker-menu button { display:flex; width:100%; height:32px; padding:0 9px; justify-content:flex-start; gap:10px }
.picker-menu button[aria-pressed=true] { background:var(--hover); color:light-dark(#2867bd,#91bfff) }
.picker-menu button .lucide-check { margin-left:auto; flex-shrink:0 }
.catalog { grid-template-columns:repeat(auto-fill,minmax(182px,1fr)); gap:5px 8px }
img { width:18px; border-radius:3px }
.entry { min-width:0; font-size:13px; padding:8px; border-radius:10px; gap:7px }
.entry.current { background:var(--success); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--green) 30%,transparent) }
.node-info { min-width:0; flex:1 }
.metrics { display:grid; justify-items:end; align-content:center; gap:2px; color:var(--muted); font-size:11px }
.metrics b { color:var(--green) }
</style>
