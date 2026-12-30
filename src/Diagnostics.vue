<script setup>
import { cards } from './appearance.js'
import { tr } from './i18n.js'
import { computed, inject, onUnmounted, ref, watch } from 'vue'
import { Earth, Eye, EyeOff, Globe2, LoaderCircle, Plus, RefreshCw, Wifi, X } from 'lucide-vue-next'

const props = defineProps({state:Object})
const available = computed(()=>!!window.vpn?.diagnose && props.state.running && (props.state.current || props.state.mode==='direct') && !props.state.action)
const defaults = {'www.apple.com':'Apple','github.com':'GitHub','www.google.com':'Google','www.youtube.com':'YouTube'}
const custom = ref([])
try {
  const saved = JSON.parse(localStorage.getItem('manta.sites'))
  if (Array.isArray(saved)) custom.value = saved.filter(s=>typeof s==='string').slice(0,8)
} catch { /* Ignore malformed local preferences. */ }
const sites = computed(()=>[...Object.keys(defaults),...custom.value])
const checks = ref({})
const entry = ref('')
const editing = ref(false)
const invalid = ref(false)
const { geo, locate, ready } = inject('exitIp')
const reveal = ref(false)
const auto = ref(false)
let revision = 0
function save(list) {
  custom.value = list
  localStorage.setItem('manta.sites',JSON.stringify(list))
}
function addSite() {
  const host = entry.value.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'')
  invalid.value = !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ||
    host.length > 253 || sites.value.includes(host) || /\.(local|internal|localhost|lan|home|arpa)$/.test(host)
  if (invalid.value) return
  save([...custom.value,host])
  entry.value = ''
  editing.value = false
}
async function check(host) {
  if (!available.value || checks.value[host]?.busy) return
  const id = revision
  checks.value[host] = {busy:true}
  const result = await window.vpn.diagnose('site',host).catch(()=>({error:tr('失败')}))
  if (revision===id) checks.value[host] = result
}
watch(geo, () => { reveal.value = false })
watch(()=>[props.state.current?.key,props.state.port,props.state.mode,props.state.tun].join(':'),()=>{
  revision++
  checks.value = {}
})
watch([auto, ready], ([enabled, connected], _, cleanup) => {
  if (!enabled || !connected) return
  const timer = setInterval(locate, 300000)
  cleanup(() => clearInterval(timer))
})
onUnmounted(()=>{ revision++ })
</script>

<template>
  <section v-if="cards.sites" :class="{wide:!cards.ip}">
    <div class="cap"><Wifi/><h3>{{ tr('网站测试') }}</h3>
      <button class="icon-btn" :aria-label="tr('添加测试网站')" :title="tr('添加测试网站')" :disabled="custom.length>=8" @click="editing=!editing;invalid=false"><Plus :size="16"/></button>
      <button class="icon-btn" :aria-label="tr('测试所有网站')" :title="tr('测试所有网站')" :disabled="!available" @click="sites.forEach(check)"><RefreshCw :size="15"/></button>
    </div>
    <form v-if="editing" @submit.prevent="addSite">
      <input v-model="entry" placeholder="example.com" :aria-label="tr('测试域名')" required maxlength="260"/>
      <button class="refresh">{{ tr('添加') }}</button>
    </form>
    <small v-if="editing && invalid">{{ tr('请填写未添加过的有效域名。') }}</small>
    <div v-for="host in sites" :key="host" class="site">
      <Globe2 :size="14"/><span :title="host">{{ defaults[host] || host }}</span>
      <button class="test" :aria-label="tr('测试 ')+host" :disabled="!available || checks[host]?.busy" @click="check(host)"
        :title="checks[host]?.statusCode ? 'HTTP '+checks[host].statusCode : host">
        <LoaderCircle v-if="checks[host]?.busy" class="spin" :size="13"/>
        <template v-else>{{ !checks[host] ? tr('测试') : tr(checks[host].error) || checks[host].ms+' ms' }}</template>
      </button>
      <button v-if="!defaults[host]" class="icon-btn" :aria-label="tr('移除 ')+host" @click="save(custom.filter(s=>s!==host))"><X :size="14"/></button>
    </div>
    <small>{{ tr('通过当前内核测试 HTTPS 响应时间') }}</small>
  </section>
  <section v-if="cards.ip" :class="{wide:!cards.sites}">
    <div class="cap ip-header"><Earth/><h3>{{ tr('出口 IP') }}</h3>
      <label :title="tr('每 5 分钟自动查询')">
        <input type="checkbox" v-model="auto" :aria-label="tr('每 5 分钟自动查询')" :disabled="!ready && !auto"/>
        <span>{{ tr('每 5 分钟') }}<span class="auto-detail">{{ tr('自动查询') }}</span></span>
      </label>
      <button class="icon-btn" :title="tr('通过 ipwho.is 查询')" :aria-label="tr('刷新出口 IP')" :disabled="!ready || geo?.busy" @click="locate">
        <RefreshCw :class="{spin:geo?.busy}" :size="15"/>
      </button>
    </div>
    <template v-if="geo?.ip">
      <div class="line"><span>{{ tr('IP 地址') }}</span>
        <button class="ip" :aria-label="reveal?tr('隐藏 IP'):tr('显示 IP')" @click="reveal=!reveal"><span v-if="reveal" class="copyable" @click.stop>{{ geo.ip }}</span><template v-else>••••••••</template><component :is="reveal?EyeOff:Eye" :size="14"/></button>
      </div>
      <div class="line"><span>{{ tr('位置') }}</span>{{ [geo.country,geo.region,geo.city].filter(Boolean).join(' · ') || '—' }}</div>
      <div class="line"><span>{{ tr('服务商') }}</span>{{ geo.isp || '—' }}</div>
      <div class="line"><span>{{ tr('组织') }}</span>{{ geo.org || '—' }} {{ geo.asn ? '· AS'+geo.asn : '' }}</div>
      <div class="line"><span>{{ tr('时区') }}</span>{{ geo.zone || '—' }}</div>
      <div class="line" v-if="geo.coords"><span>{{ tr('坐标') }}</span>{{ geo.coords }}</div>
    </template>
    <div v-else class="geo-empty">
      <p>{{ geo?.busy ? tr('查询中…') : tr(geo?.error) || tr('查询当前线路的公网 IP 和所在地') }}</p>
      <button class="refresh" :disabled="!ready || geo?.busy" @click="locate">{{ tr('通过 ipwho.is 查询') }}</button>
    </div>
  </section>
</template>

<style scoped>
.site,form,label {display:flex;align-items:center;gap:9px}
.site {min-height:33px;color:var(--secondary)}
.site span {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.test {margin-left:auto; padding:5px 6px; font-size:12px}
.test:hover:enabled {color:var(--green)}
small,label,.geo-empty {font-size:12px;color:var(--muted)}
small {display:block;margin-top:9px}
form input {margin:0;height:32px;font-size:13px}
.geo-empty {display:grid;justify-items:center;gap:15px;padding:26px 0}
.ip {max-width:73%;white-space:normal;overflow-wrap:anywhere;font-size:12px}
.ip-header {white-space:nowrap}
label {flex:none;gap:6px;cursor:pointer}
label input {width:13px;height:13px;margin:0;accent-color:var(--green)}
@container (max-width:620px) {
  .ip-header.cap {gap:5px}
  .auto-detail {display:none}
}
</style>
