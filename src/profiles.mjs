import { differences, labels, normalized, validate, validIPv4 } from '../electron/config.mjs'

const gateways = ['192.168.0.3', '192.168.0.4']
const storageKey = id => 'manta.profiles.v2.' + id

function checkProfile(item) {
  const name = typeof item?.name === 'string' ? item.name.trim() : ''
  if (!name || name.length > 32) throw new Error('请填写 1 到 32 个字符的配置名称。')
  // Only legacy records can lack a full snapshot. Keep them recoverable.
  if (item.kind === 'gateway' && validIPv4(item.gateway)) {
    return { name, kind: 'gateway', gateway: item.gateway }
  }
  if (item.kind === 'full' && Object.keys(labels).every(key => typeof item.config?.[key] === 'string')) {
    const config = normalized(item.config)
    const problem = Object.values(validate(config))[0]
    if (problem) throw new Error(problem)
    return { name, kind: 'full', config }
  }
  throw new Error('配置格式不正确。')
}

function checkedList(list) {
  const checked = list.map(checkProfile)
  if (new Set(checked.map(p => p.name)).size !== checked.length) throw new Error('此网卡已有同名配置，请换一个名称。')
  return checked
}

export function makeProfile(name, form) {
  return checkProfile({ name, kind:'full', config:form })
}

export function resolveProfile(adapter, item) {
  if (!item.config) return { target:null, reason:'请先补全旧配置', active:false }
  const target = { ...item.config }
  const reason = adapter.blocked || Object.values(validate(target))[0] || ''
  return { target, reason, active: !reason && differences(adapter.config, target).length === 0 }
}

export function writeProfiles(storage, id, list) {
  const checked = checkedList(list)
  storage.setItem(storageKey(id), JSON.stringify(checked))
  return checked
}

export function readProfiles(storage, adapter) {
  const { config, id } = adapter
  const raw = storage.getItem(storageKey(id))
  const legacy = raw ?? storage.getItem('manta.profiles.v1.' + id) ?? storage.getItem('net-switch.profiles.v1.' + id)
  if (legacy !== null) {
    const list = checkedList(JSON.parse(legacy))
    // Never turn a DHCP lease into a static address without user review.
    if (adapter.blocked || config.ipMode !== 'manual') return list
    const migrated = list.map(item => {
      if (item.config) return item
      const full = { ...config, gateway:item.gateway }
      return Object.keys(validate(full)).length ? item : makeProfile(item.name, full)
    })
    return migrated.some((item,i)=>item !== list[i]) ? writeProfiles(storage,id,migrated) : list
  }
  if (adapter.type !== 'ethernet' || config.ipMode !== 'manual' || !gateways.includes(config.gateway)) return []
  const defaults = gateways.map(gateway => ({ ...config, gateway }))
  if (adapter.blocked || defaults.some(c => Object.keys(validate(c)).length)) return []
  return writeProfiles(storage, id, defaults.map(c=>makeProfile('网关 ' + c.gateway,c)))
}

export function profileShortcuts(storage, adapter) {
  return readProfiles(storage, adapter).map(item => {
    const { active, reason, target } = resolveProfile(adapter, item)
    return { name:item.name, target, active, enabled:!reason && !active }
  })
}
