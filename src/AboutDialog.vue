<script setup>
import { tr } from './i18n.js'
import { ref } from 'vue'
import { X } from 'lucide-vue-next'
import { author, homepage, productName, version } from '../package.json'

defineProps({proxy:String})
const dialog = ref()
const failed = ref(false)
async function follow(event, destination) {
  if (!window.windowControls) return
  event.preventDefault()
  failed.value = false
  try {
    await window.windowControls.openAboutLink(destination)
  } catch {
    failed.value = true
  }
}
</script>

<template>
  <h1><button class="brand" :data-proxy="proxy" :title="tr('关于 Manta')" :aria-label="tr('关于 Manta')" aria-haspopup="dialog"
    @click="dialog.showModal()">{{ productName }}<Transition name="suffix"><span v-if="proxy==='tun'" aria-hidden="true">·TUN</span></Transition></button></h1>
  <Teleport to="body">
    <dialog class="about frost" ref="dialog" :aria-label="tr('关于 Manta')" closedby="any" @close="failed=false">
      <button class="icon-btn dismiss" :aria-label="tr('关闭关于窗口')" @click="dialog.close()"><X :size="16"/></button>
      <div class="logo" aria-hidden="true"></div>
      <h2>{{ productName }}</h2>
      <div class="version">{{ tr('版本') }} {{ version }}</div>
      <dl>
        <dt>{{ tr('开发者') }}</dt><dd>{{ author.name }}</dd>
        <dt>{{ tr('联系邮箱') }}</dt>
        <dd><a :href="'mailto:'+author.email" @click="follow($event,'email')">{{ author.email }}</a></dd>
        <dt>GitHub</dt>
        <dd><a :href="homepage" target="_blank" rel="noopener noreferrer" @click="follow($event,'github')">{{ homepage.replace('https://','') }}</a></dd>
      </dl>
      <p v-if="failed" role="alert">{{ tr('无法打开默认应用，请复制上方地址。') }}</p>
    </dialog>
  </Teleport>
</template>

<style scoped>
.brand { font:inherit; letter-spacing:inherit; padding:2px 4px; margin-inline:-4px; border-radius:6px; gap:0; transition:color .24s,background-color .14s }
.bar .brand[data-proxy] { color:var(--proxy-color,var(--ink)) }
.brand span { overflow:hidden; max-width:3em }
.suffix-enter-active,.suffix-leave-active { transition:max-width .24s ease,opacity .18s,transform .24s ease }
.brand .suffix-enter-from,.brand .suffix-leave-to { opacity:0; max-width:0; transform:translateX(-6px) }
.about {
  width:400px; max-width:calc(100vw - 40px); max-height:calc(100dvh - 32px);
  padding:30px 26px 24px; text-align:center; border-radius:18px;
}
.about::backdrop { background:light-dark(#10131b38,#0006); backdrop-filter:blur(6px) }
/* Keep both layers in the top layer until the native dialog finishes fading out. */
dialog.about, dialog.about::backdrop {
  animation:none;
  opacity:0;
  transition:opacity .18s ease, transform .18s ease, display .18s allow-discrete, overlay .18s allow-discrete;
}
dialog.about { transform:translateY(5px) scale(.975) }
dialog.about[open], dialog.about[open]::backdrop { opacity:1; transform:none }
@starting-style {
  dialog.about[open], dialog.about[open]::backdrop { opacity:0 }
  dialog.about[open] { transform:translateY(5px) scale(.975) }
}
.dismiss { position:absolute; top:10px; right:10px; color:var(--muted) }
.logo {
  display:grid; place-items:center; width:72px; height:72px; margin:auto; border-radius:19px;
  background:light-dark(#ffffff8c,#ffffff0a); border:1px solid light-dark(#0000000c,#ffffff12);
  box-shadow:0 6px 18px #0000000c,inset 0 1px #ffffff20;
}
.logo::before {
  content:''; width:49px; height:49px; background:currentColor;
  mask:url('../electron/assets/manta.svg') center / contain no-repeat;
}
h2 { margin:8px 0 4px; font:600 26px/1.45 "Segoe Print","Segoe Script",cursive }
.version,dt { color:var(--muted) }
.version { font-size:13px }
dl {
  margin:22px 0 0; padding-top:18px; border-top:1px solid light-dark(#0002,#fff2);
  display:grid; grid-template-columns:85px 1fr; gap:13px 6px; text-align:left; font-size:14px;
}
dd { margin:0; overflow-wrap:anywhere }
a { color:light-dark(#0866cb,#77baff); text-decoration:none; user-select:text }
a:hover { text-decoration:underline; text-underline-offset:3px }
p { color:var(--danger); margin-bottom:0; font-size:12px }
</style>
