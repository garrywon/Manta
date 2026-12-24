export const labels = {
  ipMode: 'IP 地址分配', ip: 'IP 地址', mask: '子网掩码', gateway: '默认网关',
  dnsMode: 'DNS 服务器分配', primary: '首选 DNS 服务器', secondary: '备用 DNS 服务器'
}

export function validIPv4(str) {
  if (typeof str !== 'string' || str.length > 15) return false
  const parts = str.split('.')
  return parts.length === 4 && parts.every(p => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) < 256)
}

function numberOf(ip) {
  return ip.split('.').reduce((n, byte) => n * 256 + Number(byte), 0)
}

function validHost(ip, dns = false) {
  if (!validIPv4(ip)) return false
  const first = Number(ip.split('.')[0])
  return first > 0 && first < 224 && (dns || first !== 127)
}

export function validate(c) {
  const errors = {}
  if (!['auto', 'manual'].includes(c.ipMode) || !['auto', 'manual'].includes(c.dnsMode)) {
    return { mode: '请选择自动获取或手动设置。' }
  }
  if (c.ipMode === 'manual') {
    if (!validHost(c.ip)) errors.ip = '请输入有效的 IPv4 主机地址'
    const bits = validIPv4(c.mask) ? numberOf(c.mask).toString(2).padStart(32, '0') : ''
    if (!/^1+0*$/.test(bits)) errors.mask = '请输入连续的子网掩码'
    if (c.gateway && !validHost(c.gateway)) errors.gateway = '请输入有效的网关地址'
    if (!errors.ip && !errors.mask) {
      const size = 2 ** (32 - bits.lastIndexOf('1') - 1)
      const address = numberOf(c.ip)
      const reserved = n => size > 2 && [0, size - 1].includes(n % size)
      if (reserved(address)) errors.ip = '不能使用网络地址或广播地址'
      if (c.gateway && !errors.gateway) {
        const gateway = numberOf(c.gateway)
        if (address === gateway) errors.gateway = '网关不能与 IP 地址相同'
        else if (Math.floor(address / size) !== Math.floor(gateway / size)) errors.gateway = '网关应与 IP 地址在同一子网'
        else if (reserved(gateway)) errors.gateway = '不能使用网络地址或广播地址'
      }
    }
  }
  if (c.dnsMode === 'manual') {
    if (!validHost(c.primary, true)) errors.primary = '请输入有效的首选 DNS 地址'
    if (c.secondary && !validHost(c.secondary, true)) errors.secondary = '请输入有效的备用 DNS 地址'
    else if (c.secondary && c.secondary === c.primary) errors.secondary = '两个 DNS 地址不能相同'
  }
  return errors
}

export function normalized(c) {
  return {
    ipMode: c.ipMode, ip: c.ipMode === 'manual' ? c.ip : '',
    mask: c.ipMode === 'manual' ? c.mask : '',
    gateway: c.ipMode === 'manual' ? c.gateway : '',
    dnsMode: c.dnsMode, primary: c.dnsMode === 'manual' ? c.primary : '',
    secondary: c.dnsMode === 'manual' ? c.secondary : ''
  }
}

export function differences(before, after) {
  const a = normalized(before), b = normalized(after)
  return Object.keys(labels).filter(key => a[key] !== b[key])
}

export function prepare(adapter, form) {
  if (!adapter || adapter.blocked) throw new Error('网卡不可用，请刷新后重试。')
  if (!form || !Object.keys(labels).every(k => typeof form[k] === 'string' && form[k].length <= 15)) {
    throw new Error('设置格式不正确。')
  }
  const target = normalized(form)
  const error = Object.values(validate(target))[0]
  if (error) throw new Error(error)
  if (!differences(adapter.config, target).length) throw new Error('没有需要应用的更改。')
  const { id, index, name, status, metric } = adapter
  return { id, index, name, status, metric, expected: adapter.config, target }
}
