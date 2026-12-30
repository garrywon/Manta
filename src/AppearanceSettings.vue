<script setup>
import { language, tr } from './i18n.js'
import { LayoutTemplate, List, Menu, Palette, PanelLeft, PanelTop, PictureInPicture2, Waypoints } from 'lucide-vue-next'
import { cards, connectionView, dashboardLabels, desktopTraffic, floating, glassStyle, glow, glowRadius,
  idleDots, menuStyle, theme, themes, trafficStyle } from './appearance.js'
import { animations, simpleMode } from './motion.js'

defineProps({ pages:Object })
const hasDesktop = !!window.desktopTraffic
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
      <div>{{ tr('流量窗口') }}<small>{{ tr('显示最近 60 秒的上传和下载速率，悬浮窗还显示内核内存。','Show the last 60 seconds of traffic. The floating window also shows core memory.') }}</small></div>
      <div class="toggle" role="group" :aria-label="tr('流量窗口')">
        <button :aria-pressed="trafficStyle==='window'" @click="trafficStyle='window'"><PictureInPicture2 :size="14"/>{{ tr('悬浮窗') }}</button>
        <button :aria-pressed="trafficStyle==='header'" @click="trafficStyle='header'"><PanelTop :size="14"/>{{ tr('顶部栏') }}</button>
      </div>
    </div>
    <label v-if="hasDesktop" class="row">
      <span>{{ tr('桌面悬浮窗','Desktop widget') }}
        <small>{{ tr('小窗固定使用毛玻璃。单击点阵展开或收起，拖动可移动，右键打开菜单。','The widget always uses frosted glass. Click the dots to expand or collapse, drag to move, and right-click for options.') }}</small>
      </span>
      <input type="checkbox" :aria-label="tr('桌面悬浮窗','Desktop widget')" v-model="desktopTraffic" true-value="on" false-value="off"/>
    </label>
    <div class="row">{{ tr('流量连接视图','Connection view') }}
      <div class="toggle" role="group" :aria-label="tr('流量连接视图','Connection view')">
        <button :aria-pressed="connectionView==='list'" @click="connectionView='list'"><List :size="14"/>{{ tr('列表','List') }}</button>
        <button :aria-pressed="connectionView==='topology'" @click="connectionView='topology'"><Waypoints :size="14"/>{{ tr('拓扑图','Topology') }}</button>
      </div>
    </div>
    <label class="row">{{ tr('启动页面') }}<select v-model="startPage">
      <div class="picker-scroll">
        <option v-for="(title,key) in pages" :key="key" :value="key">{{ title }}</option>
      </div>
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
    <div class="row">{{ tr('玻璃质感','Glass style') }}
      <div class="toggle" role="group" :aria-label="tr('玻璃质感','Glass style')">
        <button :disabled="simpleMode" :aria-pressed="glassStyle==='frost'" @click="glassStyle='frost'">{{ tr('毛玻璃','Frosted') }}</button>
        <button :disabled="simpleMode" :aria-pressed="glassStyle==='liquid'" @click="glassStyle='liquid'">{{ tr('液态玻璃','Liquid') }}</button>
      </div>
    </div>
    <div class="row">
      <label class="simple"><input type="checkbox" v-model="simpleMode"/>
        <span>{{ tr('简洁模式','Simple mode') }}
          <small>{{ tr('关闭动画、玻璃模糊和光晕，图表按采样刷新。退出后恢复原有外观。','Disable animations, glass blur and glow. Charts update with samples. Turn off to restore your preferences.') }}</small>
        </span>
      </label>
    </div>
    <div class="row">{{ tr('界面动画') }}<div class="toggle" role="group" :aria-label="tr('界面动画')">
      <button :aria-pressed="animations" :disabled="simpleMode" @click="animations=true">{{ tr('开启') }}</button>
      <button :aria-pressed="!animations" :disabled="simpleMode" @click="animations=false">{{ tr('关闭','Off') }}</button>
    </div></div>
    <div class="row">
      <label><input type="checkbox" v-model="glow" :disabled="simpleMode" true-value="on" false-value="off"/>{{ tr('深色模式悬浮光晕','Hover glow in dark mode') }}</label>
      <label class="radius">{{ tr('光晕半径','Glow radius') }}
        <input type="range" min="24" max="120" step="4" v-model.number="glowRadius" :disabled="simpleMode || glow==='off'"/>
        <output>{{ glowRadius }} px</output>
      </label>
    </div>
    <div class="row">
      <label><input type="checkbox" v-model="idleDots" true-value="on" false-value="off"/>{{ tr('零速时点亮流量分隔线','Highlight the traffic divider at zero speed') }}</label>
    </div>
  </section>
  <section>
    <h3><PanelTop :size="17"/>{{ tr('连接管理卡片','Dashboard cards') }}</h3>
    <div class="cards">
      <label><input type="checkbox" checked disabled/>{{ tr('代理开关（必选）','Proxy switch (required)') }}</label>
      <label v-for="(name,key) in dashboardLabels" :key="key">
        <input type="checkbox" v-model="cards[key]"/>{{ tr(name) }}
      </label>
    </div>
  </section>
</template>

<style scoped>
section { padding:19px 20px 5px; border:1px solid var(--line); border-radius:16px }
h3,.row { display:flex; align-items:center; gap:10px }
h3 { margin-bottom:6px }
.row { justify-content:space-between; padding:14px 0; font-size:14px; flex-wrap:wrap }
.row > div:first-child:not(.toggle) { flex:1 1 160px }
.row > span:has(small) { flex:1 1 160px }
.row + .row { border-top:1px solid var(--line) }
small { display:block; margin-top:5px; font-size:12px; color:var(--muted) }
.toggle button { padding-inline:14px }
select { width:183px }
.cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(155px,1fr)); gap:16px; padding-block:14px 17px }
label:not(.row) { display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer }
label:has(:disabled) { color:var(--muted); cursor:default }
input[type=checkbox],input[type=range] { margin:0; padding:0; width:15px; height:15px; accent-color:var(--accent) }
input[type=range] { width:116px }
.simple input { flex:none }
.simple span { font-size:14px; color:var(--ink) }
.radius output { min-width:42px; text-align:right; font-variant-numeric:tabular-nums }
</style>
