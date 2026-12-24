// Copy only outbound transport settings. Provider listeners, routes, scripts, files,
// DNS, dialer overrides, tunnel devices and remote providers never enter the core.
const types = new Set(['http','socks5','ss','ssr','trojan','vmess','vless','hysteria','hysteria2','tuic','anytls','wireguard'])
const fields = new Set(('username password cipher protocol protocol-param obfs obfs-param obfs-password ' +
  'udp tls skip-cert-verify sni servername alpn client-fingerprint fingerprint network flow uuid alterId ' +
  'packet-encoding xudp global-padding authenticated-length encryption security reality-opts ws-opts ' +
  'grpc-opts http-opts h2-opts http-upgrade fast-open tfo ip-version smux plugin plugin-opts ' +
  'auth-str auth up down ports hop-interval congestion-controller udp-relay-mode reduce-rtt ' +
  'disable-sni token heartbeat-interval ip ipv6 private-key public-key pre-shared-key reserved mtu ' +
  'idle-session-check-interval idle-session-timeout min-idle-session').split(' '))
const nested = new Set(('path headers host method max-early-data early-data-header-name v2ray-http-upgrade ' +
  'v2ray-http-upgrade-fast-open grpc-service-name public-key short-id enabled protocol max-connections ' +
  'min-streams max-streams padding mode tls mux skip-cert-verify servername').split(' '))

function clean(value, filter, depth = 0) {
  if (depth > 4 || value == null) return undefined
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) return value.filter(v => ['number','string'].includes(typeof v)).slice(0, 64)
  const out = Object.create(null)
  for (const [key, item] of Object.entries(value)) {
    if (!filter) {
      if (/^[\w-]+$/.test(key) && (typeof item === 'string' || Array.isArray(item))) out[key] = clean(item, null, depth + 1)
    } else if (filter.has(key)) out[key] = clean(item, key === 'headers' ? null : nested, depth + 1)
  }
  return out
}

function fromClash(item, view) {
  const type = view.protocol.toLowerCase()
  if (!types.has(type)) return null
  const config = clean(item, fields)
  if (config.plugin && !['obfs','v2ray-plugin'].includes(config.plugin)) return null
  if (type === 'wireguard') config['system-interface'] = false
  for (const k of ['password','uuid','token','auth-str']) {
    if (config[k] != null) config[k] = String(config[k])
  }
  return { ...config, type, server: view.server.replace(/^\[|\]$/g, ''), port: view.port }
}

const b64 = s => Buffer.from(s || '', 'base64').toString('utf8')
function fromLink(line, view) {
  const type = view.protocol.toLowerCase()
  const payload = line.slice(line.indexOf('://') + 3).split('#')[0]
  if (type === 'vmess' && !payload.includes('@')) {
    const v = JSON.parse(b64(payload))
    const options = { uuid:v.id, alterId:Number(v.aid || 0), cipher:v.scy || 'auto', tls:v.tls === 'tls',
      servername:v.sni || v.host, network:v.net || 'tcp', 'client-fingerprint':v.fp }
    if (v.net === 'ws') options['ws-opts'] = { path:v.path || '/', headers:v.host ? {Host:v.host} : {} }
    if (v.net === 'grpc') options['grpc-opts'] = { 'grpc-service-name':v.path }
    return fromClash(options, view)
  }
  if (type === 'ssr') {
    const [address, query] = b64(payload).split('/?')
    const [, , protocol, cipher, obfs, secret] = address.split(':')
    const p = new URLSearchParams(query)
    return fromClash({protocol, cipher, obfs, password:b64(secret),
      'protocol-param':b64(p.get('protoparam')), 'obfs-param':b64(p.get('obfsparam'))}, view)
  }
  const url = new URL(type === 'ss' && !payload.includes('@') ? 'ss://' + b64(payload.split('?')[0]) : line)
  const user = decodeURIComponent(url.username)
  const pass = decodeURIComponent(url.password)
  const get = key => url.searchParams.get(key) || undefined
  const settings = { udp:true }
  if (type === 'ss') {
    const pair = pass ? user + ':' + pass : b64(user)
    const split = pair.indexOf(':')
    if (split < 1) return null
    settings.cipher = pair.slice(0, split)
    settings.password = pair.slice(split + 1)
    const plugin = get('plugin')
    if (plugin) {
      const [kind, ...args] = plugin.split(';')
      settings.plugin = kind === 'obfs-local' ? 'obfs' : kind
      settings['plugin-opts'] = Object.fromEntries(args.map(arg => {
        const [key, value] = arg.split('=')
        return [({obfs:'mode','obfs-host':'host'})[key] || key, value || true]
      }))
    }
  } else if (type === 'socks5' || type === 'socks') {
    Object.assign(settings, {username:user, password:pass})
    return fromClash(settings, { ...view, protocol:'SOCKS5' })
  } else {
    if (['vmess','vless','tuic'].includes(type)) settings.uuid = user
    if (type === 'tuic') settings.password = pass
    else if (type === 'hysteria') settings['auth-str'] = get('auth') || user
    else if (!settings.uuid) settings.password = pass ? user + ':' + pass : user
    if (['vmess','vless','trojan'].includes(type)) {
      settings.network = get('type') || 'tcp'
      if (!['tcp','ws','h2','grpc','http'].includes(settings.network)) return null
      if (type !== 'trojan') settings.tls = ['tls','reality'].includes(get('security'))
      if (type === 'vmess') settings.cipher = 'auto'
      if (get('flow')) settings.flow = get('flow')
      if (get('pbk')) settings['reality-opts'] = { 'public-key':get('pbk'), 'short-id':get('sid') || '' }
      if (settings.network === 'ws') settings['ws-opts'] = {path:get('path') || '/', headers:get('host') ? {Host:get('host')} : {}}
      if (settings.network === 'grpc') settings['grpc-opts'] = { 'grpc-service-name':get('serviceName') || '' }
    }
    if (type === 'hysteria2') Object.assign(settings, { obfs:get('obfs'), 'obfs-password':get('obfs-password') })
    const sniKey = ['vless','vmess'].includes(type) ? 'servername' : 'sni'
    if (get('sni')) settings[sniKey] = get('sni')
    if (get('fp')) settings['client-fingerprint'] = get('fp')
    if (get('alpn')) settings.alpn = get('alpn').split(',')
    if (get('insecure') === '1' || get('allowInsecure') === '1') settings['skip-cert-verify'] = true
  }
  return fromClash(settings, view)
}
module.exports = { fromClash, fromLink }
