<script setup>
import { language, tr } from './i18n.js'
import { LayoutTemplate, Menu, Palette, PanelLeft, PanelTop, PictureInPicture2 } from 'lucide-vue-next'
import { floating, menuStyle, theme, themes, trafficStyle } from './appearance.js'
import { motion } from './motion.js'

defineProps({ pages:Object })
const startPage = defineModel('startPage')
</script>

<template>
  <section>
    <h3><LayoutTemplate :size="17"/>{{ tr('窗口布局') }}</h3>
    <div class="row">
      <div>{{ tr('菜单样式') }}
        <small v-if="floating">{{ tr('点击左上角图标打开悬浮菜单。') }}</small>
        <small v-else>{{ tr('点击左上角图标收起或展开侧边栏。') }}</small>
      </div>
      <div class="toggle" role="group" :aria-label="tr('菜单样式')">
        <button :aria-pressed="!floating" @click="menuStyle='sidebar'"><PanelLeft :size="14"/>{{ tr('侧边栏') }}</button>
        <button :aria-pressed="floating" @click="menuStyle='floating'"><Menu :size="14"/>{{ tr('悬浮菜单') }}</button>
      </div>
    </div>
    <div class="row">
      <div>{{ tr('流量窗口') }}<small>{{ tr('显示上传、下载、最近 60 秒的流量及内核内存。') }}</small></div>
      <div class="toggle" role="group" :aria-label="tr('流量窗口')">
        <button :aria-pressed="trafficStyle==='window'" @click="trafficStyle='window'"><PictureInPicture2 :size="14"/>{{ tr('悬浮窗') }}</button>
        <button :aria-pressed="trafficStyle==='header'" @click="trafficStyle='header'"><PanelTop :size="14"/>{{ tr('顶部栏') }}</button>
      </div>
    </div>
    <label class="row">{{ tr('启动页面') }}<select v-model="startPage">
      <option v-for="(title,key) in pages" :key="key" :value="key">{{ title }}</option>
    </select></label>
  </section>
  <section>
    <h3><Palette :size="17"/>{{ tr('外观与动画') }}</h3>
    <div class="row">{{ tr('语言') }}
      <div class="toggle" role="group" :aria-label="tr('语言')">
        <button lang="zh-CN" :aria-pressed="language==='zh-CN'" @click="language='zh-CN'">中文</button>
        <button lang="en" :aria-pressed="language==='en'" @click="language='en'">English</button>
      </div>
    </div>
    <div class="row">{{ tr('主题模式') }}<div class="toggle" role="group" :aria-label="tr('主题模式')">
      <button v-for="(option,key) in themes" :key="key" :aria-pressed="theme===key" @click="theme=key">
        <component :is="option.icon" :size="14"/>{{ tr(option.label) }}
      </button>
    </div></div>
    <div class="row">{{ tr('界面动画') }}<div class="toggle" role="group" :aria-label="tr('界面动画')">
      <button :aria-pressed="motion" @click="motion=true">{{ tr('开启') }}</button>
      <button :aria-pressed="!motion" @click="motion=false">{{ tr('关闭','Off') }}</button>
    </div></div>
  </section>
</template>

<style scoped>
section { padding:19px 20px 5px; border:1px solid var(--line); border-radius:16px }
h3,.row { display:flex; align-items:center; gap:10px }
h3 { margin-bottom:6px }
.row { justify-content:space-between; padding:14px 0; font-size:14px; flex-wrap:wrap }
.row > div:first-child:not(.toggle) { flex:1 1 160px }
.row + .row { border-top:1px solid var(--line) }
small { display:block; margin-top:5px; font-size:12px; color:var(--muted) }
.toggle button { padding-inline:14px }
select { width:183px }
</style>
