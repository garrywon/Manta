<script setup>
import { tr } from './i18n.js'
import { computed } from 'vue'
import { Check, LoaderCircle } from 'lucide-vue-next'

const props = defineProps({ stage: String, name: String, change: String })
const stages = {
  authorize: [0, tr('正在请求管理员权限'), tr('请查看 Windows 授权提示。')],
  checking: [1, tr('正在核对网卡'), tr('检查网卡和当前配置是否与提交时一致。')],
  'route-add': [2, tr('正在添加新网关'), tr('核对当前路由和永久路由，暂时保留原网关。')],
  'route-remove': [2, tr('正在移除原网关'), tr('正在更新所选网卡的默认路由。')],
  address: [2, tr('正在更新 IPv4 地址'), tr('连接可能短暂中断，请勿关闭程序。')],
  dns: [2, tr('正在更新 DNS 服务器'), tr('正在写入所选网卡的 DNS 设置。')],
  verifying: [3, tr('正在验证新配置'), tr('等待系统更新后重新读取网卡设置。')],
  confirming: [4, tr('等待你确认连接'), tr('请检查网络和代理，在独立确认窗口选择「保留设置」或「立即恢复」。')],
  restoring: [0, tr('正在恢复原配置'), tr('请等待系统恢复，暂时不要关闭程序。')],
  'checking-restore': [1, tr('正在核对恢复结果'), tr('正在重新读取网卡和路由设置。')]
}
const state = computed(() => stages[props.stage] ?? stages.authorize)
const steps = computed(() => ['restoring','checking-restore'].includes(props.stage)
  ? [tr('恢复设置'),tr('核对结果')] : [tr('授权'),tr('核对'),tr('写入'),tr('验证'),tr('确认')])
</script>

<template>
  <section class="operation" aria-live="polite">
    <LoaderCircle class="spin" />
    <p class="subject">{{ name }} · {{ change }}</p>
    <h2 :key="stage">{{ state[1] }}</h2>
    <p>{{ state[2] }}</p>
    <ol>
      <li v-for="(text,i) in steps" :key="text" :class="{ done: i < state[0] }"
        :aria-current="i === state[0] ? 'step' : undefined">
        <span><Check v-if="i < state[0]" :size="14"/>{{ text }}</span>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.operation { width: min(480px,85%); text-align: center; color: var(--muted) }
.operation .spin { color: var(--ink); margin-bottom: 20px }
.subject { font-size: 13px; overflow-wrap: anywhere }
h2 { margin: 8px 0; font-size: 21px; color: var(--ink); animation: enter .2s ease-out }
ol { list-style: none; margin: 32px 0 0; padding: 0; display: flex; gap: 6px }
li { flex: 1; font-size: 12px; padding-top: 10px; border-top: 3px solid var(--line) }
li.done { color: var(--green); border-color: currentColor }
li[aria-current] { color: var(--ink); border-color: currentColor; font-weight: 600 }
span { display: inline-flex; gap: 3px; align-items: center }
</style>
