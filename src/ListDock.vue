<script setup>
import { tr } from './i18n.js'
import { computed } from 'vue'
import { Search, SlidersHorizontal, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-vue-next'
const props = defineProps({ name:String, placeholder:String, count:Number, unit:String, size:Number,
  scrolled:Boolean, filtered:Boolean, title:{type:String,default:'筛选'} })
const query = defineModel('query')
const index = defineModel('index')
const emit = defineEmits(['top','clear'])
const pages = computed(()=>props.size ? Math.ceil(props.count/props.size) : 0)
function go(delta) {
  index.value += delta
  emit('top')
}
</script>

<template>
  <Teleport to="#list-tools">
    <div class="dock" :class="{simple:count==null}">
      <div class="node-tools">
        <label class="search frost">
          <Search :size="16"/>
          <input v-model="query" type="search" :aria-label="tr('搜索','Search ')+name" :placeholder="placeholder"/>
        </label>
        <button v-if="$slots.default" class="frost filter-trigger" :aria-label="tr(title)+tr('设置',' settings')" popovertarget="list-filter">
          <SlidersHorizontal :size="17"/><i v-if="filtered" class="up"/>
        </button>
        <div v-if="$slots.default" id="list-filter" popover="auto" class="frost filter-card">
          <div><h3>{{ tr(title) }}</h3><button @click="query='';emit('clear')">{{ tr('清除筛选') }}</button></div>
          <slot/>
        </div>
      </div>
      <div class="page-controls">
        <div v-if="pages>1" class="pager frost">
          <button class="icon-btn" :disabled="!index" :aria-label="tr('上一页')" @click="go(-1)"><ChevronLeft :size="15"/></button>
          {{ index+1 }} / {{ pages }}
          <button class="icon-btn" :disabled="index>=pages-1" :aria-label="tr('下一页')" @click="go(1)"><ChevronRight :size="15"/></button>
        </div>
        <slot name="actions"/>
        <button v-if="count!=null" class="frost back-top" :aria-label="tr('返回顶部')" :title="tr('返回顶部')" @click="emit('top',true)">
          {{ count }} {{ unit }}<Transition name="lift"><ArrowUp v-if="scrolled" :size="14"/></Transition>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.dock {
  position:absolute; bottom:var(--dock-inset); inset-inline:var(--dock-inset);
  display:grid; align-items:end; column-gap:12px; pointer-events:none; container-type:inline-size;
  grid-template-columns:minmax(var(--dock-clear,0px),1fr) minmax(0,430px) minmax(max-content,1fr);
  transition:grid-template-columns .22s ease;
}
.dock.simple {
  grid-template-columns:minmax(max(130px,var(--dock-clear,0px)),1fr) minmax(0,382px) minmax(130px,1fr);
}
.node-tools,.page-controls,.pager { display:flex; align-items:center; gap:8px; pointer-events:auto }
.node-tools { grid-column:2; min-width:0 }
.page-controls { justify-self:end }
.pager,.back-top { white-space:nowrap; font-size:12px; gap:0 }
.pager { padding-inline:3px; gap:3px }
.back-top { padding-inline:12px }
.back-top svg { margin-left:5px }
.lift-enter-active,.lift-leave-active { transition:width .22s,margin .22s,transform .22s,opacity .18s }
.lift-enter-from,.lift-leave-to { opacity:0; width:0; margin-left:0!important; transform:translateY(5px) }
.search { display:flex; flex:1; min-width:0; align-items:center; gap:9px; padding:0 14px; color:var(--muted) }
.search:focus-within { border-color:var(--faint) }
.search input,.search input:enabled:focus { flex:1; min-width:0; color:var(--ink); padding:0; margin:0; font-size:13px; border:0; background:none; outline:none; box-shadow:none; height:36px }
.filter-trigger { position:relative; flex:none; width:var(--dock-size); anchor-name:--list-filter }
.filter-trigger i { position:absolute; top:7px; right:8px }
.filter-card { position:fixed; margin:0; inset:auto; position-anchor:--list-filter; bottom:calc(anchor(top) + 10px); right:anchor(right); width:298px; padding:16px; border-radius:18px }
.filter-card:popover-open { display:grid; gap:12px; animation:enter .18s ease }
.filter-card > div,.filter-card :slotted(label) { display:flex; align-items:center; justify-content:space-between; gap:12px }
.filter-card > div button { color:var(--muted); font-size:12px; padding:4px 6px }
.filter-card :deep(select) { width:176px; background:var(--hover); text-overflow:ellipsis }
.dock .search,.dock .filter-trigger,.dock .back-top,.dock .pager {
  height:var(--dock-size); border-radius:14px;
  --glass-color:inherit;
}
.dock .frost:hover:enabled,.dock .search:focus-within { --glass-color:light-dark(#ffffffcc,#363636cc) }
@media(max-width:740px) {
  .dock { column-gap:10px }
  .search { padding-inline:10px; gap:6px }
  .pager .icon-btn { width:26px }
  .back-top { padding-inline:9px }
}
@container (max-width:560px) {
  .pager { position:absolute; bottom:calc(var(--dock-size) + 8px); right:0 }
}
</style>
