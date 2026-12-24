const YAML = require('yaml')
const { importRules } = require('./routing.cjs')
const { fromClash, fromLink } = require('./outbound.cjs')
const { parentPort, workerData } = require('node:worker_threads')

function text(value, limit = 120) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, limit)
    : ''
}

function decode(value) {
  try { return decodeURIComponent(value) } catch { return value }
}

function base64(value) {
  if (typeof value !== 'string' || !/^[\w+/=-]+$/.test(value)) return ''
  return Buffer.from(value, 'base64').toString('utf8')
}

function usage(header) {
  const values = {}
  for (const part of (header || '').split(/[;,]/)) {
    const match = part.match(/^\s*(upload|download|total|expire)\s*=\s*(\d+)\s*$/i)
    if (match && Number.isSafeInteger(Number(match[2]))) values[match[1].toLowerCase()] = Number(match[2])
  }
  const { upload, download, total, expire } = values
  const used = upload != null && download != null ? upload + download : null
  return {
    upload: upload ?? null, download: download ?? null, used,
    total: total || null, expiresAt: expire && expire < 253402300800 ? expire * 1000 : null
  }
}

// Return display fields only. Never pass an entire provider record to the renderer.
function node(name, type, host, port) {
  const server = text(host, 255)
  const protocol = text(type, 24).toUpperCase()
  const number = typeof port === 'number' || typeof port === 'string' ? Number(port) : NaN
  if (!server || /[\s/@?#\\]/.test(server) || !/^[A-Z0-9_-]+$/.test(protocol) ||
      !Number.isInteger(number) || number < 1 || number > 65535) return null
  return { name: text(name) || server, protocol, server, port: number }
}

const schemes = new Set(['ss', 'ssr', 'vmess', 'vless', 'trojan', 'hysteria', 'hysteria2', 'hy2',
  'tuic', 'anytls', 'socks', 'socks5', 'wireguard'])

function shareLink(line) {
  const scheme = line.split(':', 1)[0].toLowerCase()
  if (!schemes.has(scheme)) return null
  const payload = line.slice(scheme.length + 3)
  if (scheme === 'vmess' && !payload.includes('@')) {
    const config = JSON.parse(base64(payload.split('#')[0]))
    return node(config.ps, scheme, config.add, config.port)
  }
  if (scheme === 'ssr') {
    const [address, query] = base64(payload).split('/?')
    const [host, port] = address.split(':')
    return node(base64(new URLSearchParams(query).get('remarks')), scheme, host, port)
  }
  let address = line
  if (scheme === 'ss' && !payload.split('#')[0].includes('@')) {
    const [encoded, name] = payload.split('#')
    address = 'ss://' + base64(encoded.split('?')[0]) + '#' + (name || '')
  }
  const url = new URL(address)
  return node(decode(url.hash.slice(1)), scheme === 'hy2' ? 'hysteria2' : scheme,
    url.hostname, url.port || (['hy2', 'hysteria2', 'trojan'].includes(scheme) ? 443 : ''))
}

function parseSubscription(body, headers = {}, privateNodes, privateRules, ruleList) {
  let source = body.trim()
  if (/^[\w+/=\s-]+$/.test(source)) source = base64(source.replace(/\s/g, '')).trim()
  const nodes = []
  let skipped = 0
  let external = 0
  function add(item, source) {
    if (!item) { skipped++; return }
    if (privateNodes) {
      let config
      try { config = typeof source === 'string' ? fromLink(source, item) : fromClash(source, item) }
      catch { /* Unsupported options remain viewable. */ }
      privateNodes.push(config || null)
    }
    nodes.push(item)
    if (nodes.length > 10000) throw Error('limit')
  }
  if (/^(?:[a-z0-9]+):\/\//im.test(source)) {
    for (const row of source.split(/\r?\n/)) {
      const line = row.trim()
      if (!line || line.startsWith('#')) continue
      let entry
      try { entry = shareLink(line) } catch { /* Keep the other valid nodes. */ }
      add(entry, line)
    }
  } else {
    const doc = YAML.parse(source, {
      schema: 'core', maxAliasCount: 100, logLevel: 'error', prettyErrors: false
    })
    const collect = list => {
      if (Array.isArray(list)) {
        for (const item of list) add(node(item?.name, item?.type, item?.server, item?.port), item)
      }
    }
    if (privateRules) {
      const lines = Array.isArray(doc?.rules) ? doc.rules.filter(line => typeof line === 'string') : []
      privateRules.push(...importRules(lines, ruleList?.indexes))
      // Never feed the display copy back into Mihomo. Hide embedded URLs in nonstandard rules.
      if (ruleList) ruleList.lines = lines.map(line => line.replace(/[a-z][a-z0-9+.-]{0,30}:\/\/[^\s,]+/gi, '[链接已隐藏]'))
    }
    collect(Array.isArray(doc) ? doc : doc?.proxies)
    for (const provider of Object.values(doc?.['proxy-providers'] || {})) {
      if (provider?.type === 'inline') collect(provider.payload)
      else external++
    }
  }
  if (!nodes.length) throw Error(external ? 'external' : 'empty')
  const title = headers.title || ''
  return {
    title: text(/^base64:/i.test(title) ? base64(title.slice(7)) : decode(title), 80),
    nodes, usage: usage(headers.userinfo), skipped, external
  }
}

if (parentPort && workerData?.parseSubscription) {
  try {
    const privateNodes = []
    const rules = []
    const ruleList = { lines:[], indexes:[] }
    const data = parseSubscription(workerData.body, workerData.headers, privateNodes, rules, ruleList)
    parentPort.postMessage({ data: { ...data, privateNodes, rules, ruleList } })
  }
  catch (error) {
    parentPort.postMessage({ failure: ['limit', 'external'].includes(error.message) ? error.message : 'empty' })
  }
}

module.exports = { parseSubscription, usage }
