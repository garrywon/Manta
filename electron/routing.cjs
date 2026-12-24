const { isIP } = require('node:net')

const modes = ['rule', 'global', 'direct']
// Only allow categories present in the bundled MetaCubeX lite data.
const categories = {
  GEOIP: new Set('APPLE BILIBILI CLOUDFLARE CLOUDFRONT CN FACEBOOK GOOGLE JP NETFLIX PRIVATE TELEGRAM TWITTER'.split(' ')),
  GEOSITE: new Set('ABEMA APPLE APPLEMUSIC BAHAMUT BILIBILI BILIINTL CLOUDFLARE CN EHENTAI GITHUB GOOGLE MICROSOFT NETFLIX ONEDRIVE OPENAI PIXIV PRIVATE PROXY PROXYMEDIA SPOTIFY TELEGRAM TIKTOK TWITTER YOUTUBE'.split(' '))
}
const targets = {
  http: 'http://www.gstatic.com/generate_204',
  https: 'https://www.gstatic.com/generate_204',
  google: 'http://www.google.com/generate_204',
  cloudflare: 'https://cp.cloudflare.com/generate_204'
}
const local = ['DOMAIN,localhost,DIRECT','DOMAIN-SUFFIX,local,DIRECT','DOMAIN-SUFFIX,lan,DIRECT',
  ...['127.0.0.0/8','10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','169.254.0.0/16',
    '::1/128','fc00::/7','fe80::/10'].map(cidr => 'IP-CIDR,' + cidr + ',DIRECT,no-resolve')]

// Compile only literal rules. Provider group names cannot introduce listeners,
// remote resources, scripts, additional proxies or file paths.
function importRules(input, acceptedIndexes) {
  const rules = []
  if (!Array.isArray(input)) return rules
  for (const [index, line] of input.entries()) {
    if (typeof line !== 'string' || line.length > 512) continue
    const parts = line.split(',').map(v => v.trim())
    const kind = parts.shift().toUpperCase()
    let value = ''
    if (kind !== 'MATCH') {
      const arg = parts.shift()
      if (!arg) continue
      if (['DOMAIN','DOMAIN-SUFFIX','DOMAIN-KEYWORD'].includes(kind)) {
        if (!/^[a-z0-9_.-]{1,253}$/i.test(arg)) continue
      } else if (['IP-CIDR','IP-CIDR6'].includes(kind)) {
        const [ip, length, extra] = arg.split('/')
        const family = isIP(ip)
        if (!family || extra != null || !/^\d{1,3}$/.test(length) || +length > (family === 4 ? 32 : 128)) continue
      } else if (kind === 'GEOIP' || kind === 'GEOSITE') {
        if (!categories[kind].has(arg.toUpperCase())) continue
      } else if (kind === 'DST-PORT') {
        if (!/^\d{1,5}$/.test(arg) || !+arg || +arg > 65535) continue
      } else continue
      value = ',' + arg
    }
    const target = parts.shift()
    if (!target || (parts.length && !((kind.startsWith('IP-CIDR') || kind === 'GEOIP') && parts.join(',') === 'no-resolve'))) continue
    const name = target.replace(/^[^a-zA-Z0-9\u4e00-\u9fff]+/u, '')
    const policy = /^(direct|直连|全球直连|国内直连)$/i.test(name) ? 'DIRECT'
      : /^(reject(-drop)?|广告拦截|拒绝)$/i.test(name) ? 'REJECT' : 'GLOBAL'
    acceptedIndexes?.push(index)
    rules.push(kind + value + ',' + policy + (parts.length ? ',no-resolve' : ''))
    if (kind === 'MATCH' || rules.length >= 20000) break
  }
  return rules
}

function routing(entry, mode, tun) {
  if (!modes.includes(mode)) throw Error('Invalid mode')
  const rules = entry?.rules || []
  const fallback = ['DOMAIN-SUFFIX,cn,DIRECT','GEOSITE,CN,DIRECT','GEOIP,CN,DIRECT','MATCH,GLOBAL']
  const policy = rules.length ? [...rules, ...(!rules.at(-1).startsWith('MATCH,') ? ['MATCH,GLOBAL'] : [])] : fallback
  const selected = entry?.members && (mode === 'direct' || !entry.members.length) ? 'REJECT' : entry?.node.key || 'REJECT'
  const groups = [{name:'GLOBAL',type:'select',proxies:[selected]}]
  if (entry?.members?.length && mode !== 'direct') {
    const { interval, tolerance, target } = entry.strategy
    groups.push({
      name:'auto', type:'url-test', proxies:entry.members.map(m=>m.node.key),
      url:targets[target], interval,
      tolerance, timeout:5000, lazy:false, 'max-failed-times':1, 'expected-status':204
    })
  }
  return {
    mode, 'geodata-mode':true,
    'proxy-groups': groups,
    rules: mode === 'rule' && entry ? [...local, ...policy] : ['MATCH,' + selected],
    tun: tun ? {
      enable:true, device:'Manta', stack:'gvisor', 'auto-route':true, 'auto-detect-interface':true,
      'strict-route':false, 'dns-hijack':['any:53','tcp://any:53']
    } : {enable:false},
    dns: tun ? {
      enable:true, ipv6:false, 'enhanced-mode':'fake-ip', 'fake-ip-range':'198.18.0.1/16',
      'fake-ip-filter':['localhost','+.lan','+.local'],
      nameserver:['223.5.5.5','119.29.29.29']
    } : {enable:false}
  }
}
module.exports = { routing, importRules, targets, modes }
