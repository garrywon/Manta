<script setup>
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
  const result = await window.vpn.diagnose('site',host).catch(()=>({error:'失败'}))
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
  <section>
    <div class="cap"><Wifi/><h3>网站测试</h3>
      <button class="icon-btn" aria-label="添加测试网站" title="添加测试网站" :disabled="custom.length>=8" @click="editing=!editing;invalid=false"><Plus :size="16"/></button>
      <button class="icon-btn" aria-label="测试所有网站" title="测试所有网站" :disabled="!available" @click="sites.forEach(check)"><RefreshCw :size="15"/></button>
    </div>
    <form v-if="editing" @submit.prevent="addSite">
      <input v-model="entry" placeholder="example.com" aria-label="测试域名" required maxlength="260"/>
      <button class="refresh">添加</button>
    </form>
    <small v-if="editing && invalid">请填写未添加过的有效域名。</small>
    <div v-for="host in sites" :key="host" class="site">
      <Globe2 :size="14"/><span :title="host">{{ defaults[host] || host }}</span>
      <button class="test" :aria-label="'测试 '+host" :disabled="!available || checks[host]?.busy" @click="check(host)"
        :title="checks[host]?.statusCode ? 'HTTP '+checks[host].statusCode : host">
        <LoaderCircle v-if="checks[host]?.busy" class="spin" :size="13"/>
        <template v-else>{{ !checks[host] ? '测试' : checks[host].error || checks[host].ms+' ms' }}</template>
      </button>
      <button v-if="!defaults[host]" class="icon-btn" :aria-label="'移除 '+host" @click="save(custom.filter(s=>s!==host))"><X :size="14"/></button>
    </div>
    <small>通过当前内核测试 HTTPS 响应时间</small>
  </section>
  <section>
    <div class="cap ip-header"><Earth/><h3>出口 IP</h3>
      <label title="每 5 分钟自动查询">
        <input type="checkbox" v-model="auto" aria-label="每 5 分钟自动查询" :disabled="!ready && !auto"/>
        <span>每 5 分钟<span class="auto-detail">自动查询</span></span>
      </label>
      <button class="icon-btn" title="通过 ipwho.is 查询" aria-label="刷新出口 IP" :disabled="!ready || geo?.busy" @click="locate">
        <RefreshCw :class="{spin:geo?.busy}" :size="15"/>
      </button>
    </div>
    <template v-if="geo?.ip">
      <div class="line"><span>IP 地址</span>
        <button class="ip" :aria-label="reveal?'隐藏 IP':'显示 IP'" @click="reveal=!reveal"><span v-if="reveal" class="copyable" @click.stop>{{ geo.ip }}</span><template v-else>••••••••</template><component :is="reveal?EyeOff:Eye" :size="14"/></button>
      </div>
      <div class="line"><span>位置</span>{{ [geo.country,geo.region,geo.city].filter(Boolean).join(' · ') || '—' }}</div>
      <div class="line"><span>服务商</span>{{ geo.isp || '—' }}</div>
      <div class="line"><span>组织</span>{{ geo.org || '—' }} {{ geo.asn ? '· AS'+geo.asn : '' }}</div>
      <div class="line"><span>时区</span>{{ geo.zone || '—' }}</div>
      <div class="line" v-if="geo.coords"><span>坐标</span>{{ geo.coords }}</div>
    </template>
    <div v-else class="geo-empty">
      <p>{{ geo?.busy ? '查询中…' : geo?.error || '查询当前线路的公网 IP 和所在地' }}</p>
      <button class="refresh" :disabled="!ready || geo?.busy" @click="locate">通过 ipwho.is 查询</button>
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
