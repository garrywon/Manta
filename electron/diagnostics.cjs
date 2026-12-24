const { request, ProxyAgent } = require('undici')
const { isIP } = require('node:net')
const { domainToASCII } = require('node:url')
const { performance } = require('node:perf_hooks')

function siteHost(value) {
  if (typeof value !== 'string' || value.length > 253 || !/^[\p{L}0-9.-]+$/u.test(value)) return
  const host = domainToASCII(value)
  const labels = host.split('.')
  if (labels.length < 2 || isIP(host) || !/^[a-z]{2,63}$/.test(labels.at(-1))) return
  if (!labels.every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s))) return
  if (/\.(localhost|local|internal|home|lan|arpa)$/.test(host)) return
  return host
}
const text = value => typeof value === 'string' ? value.slice(0,100) : ''
function location(data) {
  if (!data?.success || !isIP(data.ip)) throw Error('No IP')
  return { ip:data.ip, country:text(data.country), code:text(data.country_code),
    city:text(data.city), region:text(data.region), isp:text(data.connection?.isp),
    org:text(data.connection?.org), asn:Number(data.connection?.asn)||null, zone:text(data.timezone?.id),
    coords:[data.latitude,data.longitude].every(Number.isFinite) ? [data.latitude,data.longitude].map(n=>n.toFixed(2)).join(', ') : '' }
}

// User-initiated checks only. Never bypass the local mixed port, follow redirects,
// pass cookies, or send the subscription URL or node credentials.
async function diagnose(state, kind, input) {
  if (!state.running || !state.port || (!state.current && state.mode !== 'direct')) return {error:'请先开启代理。'}
  const ip = kind === 'ip'
  const host = ip ? 'ipwho.is' : kind === 'site' && siteHost(input)
  if (!host) return {error:'请输入网站域名。'}
  const dispatcher = new ProxyAgent({uri:'http://127.0.0.1:' + state.port, requestTls:{rejectUnauthorized:true}})
  try {
    const start = performance.now()
    const {statusCode,body} = await request('https://' + host + '/', {
      dispatcher, method:ip ? 'GET' : 'HEAD', signal:AbortSignal.timeout(8500), maxRedirections:0
    })
    if (!ip) return {ms:Math.round(performance.now()-start),statusCode}
    if (statusCode !== 200) throw Error('IP lookup failed')
    let bytes = 0
    const parts = []
    for await (const part of body) {
      bytes += part.length
      if (bytes > 65536) throw Error('Too large')
      parts.push(part)
    }
    return location(JSON.parse(Buffer.concat(parts).toString()))
  } catch { return {error:ip ? '查询失败，请稍后重试。' : '无法访问'} }
  finally { await dispatcher.destroy() }
}

module.exports = {diagnose,siteHost,location}
