const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { Worker } = require('node:worker_threads')
const { nodeMemory } = require('./node-memory.cjs')

const { aggregate, defaults, regionCodes, validStrategy, usable } = require('./strategy.mjs')
const { routing } = require('./routing.cjs')

class SubscriptionError extends Error {}
const maxBytes = 4 * 1024 * 1024
const failures = {
  limit: '节点数量超过 10,000，请使用精简订阅。',
  external: '此配置仅引用外部节点源。请直接导入节点订阅链接。',
  empty: '未识别到可展示的节点，请检查链接是否返回 Clash 配置或节点列表。'
}

function subscriptionURL(input, base) {
  try {
    if (typeof input !== 'string' || input.length > 8192 || !input.trim()) throw Error()
    const url = new URL(input.trim(), base)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error()
    if (base?.protocol === 'https:' && url.protocol !== 'https:') throw Error()
    url.hash = ''
    return url
  } catch { throw new SubscriptionError('请输入有效的 HTTP 或 HTTPS 订阅链接。') }
}

function download(url, request, {userAgent, insecure} = {}) {
  let timer
  return new Promise((resolve, reject) => {
    const req = request({
      url: url.href, redirect: 'manual', credentials: 'omit',
      headers: { 'User-Agent': userAgent || 'clash.meta/Manta', Accept: 'application/yaml, text/yaml, text/plain, */*' }
    })
    function fail(message) {
      reject(new SubscriptionError(message))
      req.abort()
    }
    timer = setTimeout(() => fail('下载订阅超时，请稍后重试。'), 20000)
    let hops = 0
    req.on('redirect', (_code, _method, location) => {
      if (++hops > 4) return fail('订阅链接重定向次数过多。')
      try {
        const next = subscriptionURL(location, url)
        if (insecure && next.origin !== url.origin) return fail('允许无效证书时禁止跨站重定向。')
        url = next
        req.followRedirect()
      } catch { fail('订阅重定向地址无效或安全性降低，已停止下载。') }
    })
    req.on('error', () => reject(new SubscriptionError('无法下载订阅，请检查地址、网络或证书。')))
    req.on('response', response => {
      const chunks = []
      let length = 0
      response.on('error', () => reject(new SubscriptionError('下载中断，请稍后重试。')))
      if (response.statusCode < 200 || response.statusCode >= 300) {
        return fail('服务商返回 HTTP ' + response.statusCode + '，请检查订阅地址或有效期。')
      }
      response.on('data', chunk => {
        length += chunk.length
        if (length > maxBytes) return fail('订阅内容超过 4 MB，请使用精简订阅。')
        chunks.push(chunk)
      })
      response.on('end', () => {
        const get = key => {
          const value = response.headers[key]
          return Array.isArray(value) ? value[0] : value
        }
        resolve({ body: Buffer.concat(chunks).toString('utf8'), headers: {
          userinfo: get('subscription-userinfo'), title: get('profile-title')
        } })
      })
    })
    req.end()
  }).finally(() => clearTimeout(timer))
}

// Parse remote YAML off the Electron main thread. Never expose parser errors containing credentials.
function parse(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'subscription-parser.cjs'), {
      workerData: { parseSubscription: true, ...data }, resourceLimits: { maxOldGenerationSizeMb: 128 }
    })
    const timeout = setTimeout(() => {
      reject(new SubscriptionError('解析订阅超时，请使用精简订阅。'))
      worker.terminate()
    }, 10000)
    worker.once('message', result => {
      if (result.data) resolve(result.data)
      else reject(new SubscriptionError(failures[result.failure] || failures.empty))
    })
    worker.once('error', () => reject(new SubscriptionError(failures.empty)))
    worker.once('exit', code => {
      clearTimeout(timeout)
      if (code !== 0) reject(new SubscriptionError(failures.empty))
    })
  })
}

function details(record) {
  const {view, url, userAgent, route, insecure} = record
  return {
    id:view.id, type:view.type || 'remote', name:view.name, description:view.description || '',
    url:url || '', userAgent:userAgent || '', intervalMinutes:view.intervalMinutes ?? (view.hours || 0) * 60,
    route:route || 'system', insecure:insecure === true
  }
}

function validateEdit(input) {
  if (!['remote','local'].includes(input.type) || typeof input.name !== 'string' ||
      !input.name.trim() || input.name.length > 48 || typeof input.description !== 'string' ||
      input.description.length > 240) throw new SubscriptionError('请检查订阅类型、名称和描述。')
  if (input.type === 'local') return
  if (!Number.isSafeInteger(input.intervalMinutes) || input.intervalMinutes < 0 ||
      input.intervalMinutes > 525600) throw new SubscriptionError('更新间隔应为 0 到 525600 之间的整数分钟。')
  if (!['core','system','direct'].includes(input.route) || typeof input.insecure !== 'boolean')
    throw new SubscriptionError('更新方式无效。')
  if (typeof input.userAgent !== 'string' || input.userAgent.length > 512 || /[^ -~]/.test(input.userAgent))
    throw new SubscriptionError('User Agent 只能包含可打印的英文字符、数字和符号。')
}

function createSubscriptions(directory, storage, fetchSubscription) {
  const file = path.join(directory, 'subscriptions.v1.dat')
  const memory = nodeMemory(directory)
  let records
  let busy = false

  async function load() {
    if (records) return
    let bytes
    try { bytes = await fs.readFile(file) }
    catch (error) {
      if (error.code !== 'ENOENT') throw error
      records = []
      return
    }
    const { result } = await storage.decryptStringAsync(bytes)
    const saved = JSON.parse(result)
    if (!Array.isArray(saved)) throw Error()
    records = saved
  }

  function active() {
    if (records?.[0]?.automatic) return {id:'auto',name:'自动选择'}
    return (records?.find(record => record.active) || records?.[0])?.view
  }

  const strategy = () => {
    const saved = records?.[0]?.strategy || defaults
    return {...defaults,...saved,region:regionCodes(saved.region)}
  }
  const list = () => ({items:execute.views(), activeId:active()?.id, strategy:strategy()})

  async function save(next, activeId = active()?.id, settings = strategy()) {
    const ids = new Set(next.map(r=>r.view.id))
    const id = ids.has(activeId) ? activeId : next[0]?.view.id
    settings = {...settings,excludedSubscriptions:settings.excludedSubscriptions.filter(id=>ids.has(id))}
    // Store aggregate preferences once, even when the first record changes.
    next = next.map(({automatic, strategy, ...record},i) => ({...record, active:record.view.id === id,
      ...(i === 0 ? {automatic:activeId === 'auto',strategy:settings} : {})}))
    const bytes = await storage.encryptStringAsync(JSON.stringify(next))
    const temp = file + '.tmp'
    await fs.writeFile(temp, bytes)
    await fs.rename(temp, file)
    memory.reconcile(records, next)
    records = next
  }

  async function run(action, input) {
    await load()
    if (action === 'list') return list()
    if (action === 'strategy') {
      if (!validStrategy(input)) throw new SubscriptionError('自动选择参数无效。')
      const {region,excludedSubscriptions=[],interval,currentInterval=defaults.currentInterval,tolerance,target} = input
      if (!aggregate(execute.views(),region,Date.now(),excludedSubscriptions).length) throw new SubscriptionError('该范围内没有可用节点，请更新订阅或更换地区。')
      await save(records,'auto',{region:regionCodes(region),excludedSubscriptions,interval,currentInterval,tolerance,target})
      return {activeId:'auto',strategy:strategy()}
    }
    const editing = action === 'edit'
    const previous = records.find(record => record.view.id === (editing ? input?.id : input))
    if (action !== 'import' && !previous) throw new SubscriptionError('该订阅已不存在。')
    if (action === 'activate') {
      await save(records, previous.view.id)
      return {activeId:active().id}
    }
    if (action === 'details') return { details:details(previous) }
    if (action === 'remove') {
      await save(records.filter(record => record !== previous))
      return {activeId:active()?.id,strategy:strategy()}
    }
    if (!editing && action !== 'refresh' && action !== 'import') throw new SubscriptionError('不支持的订阅操作。')
    if (action === 'refresh' && previous.view.type === 'local') throw new SubscriptionError('本地配置无需更新。')
    if (editing) validateEdit(input)
    const local = editing && input.type === 'local'
    const url = local ? null : subscriptionURL(action === 'refresh' ? previous.url : input?.url)
    const duplicate = url && records.find(record => record.url === url.href)
    if (editing && duplicate && duplicate !== previous) throw new SubscriptionError('该链接已属于另一个订阅。')
    const existing = action === 'import' ? duplicate : previous
    const settings = editing ? input : existing ? details(existing) : {}
    const alias = (editing ? input.name.trim() : action === 'import' && typeof input?.name === 'string' && input.name.trim().slice(0, 48))
      || existing?.alias || ''
    const options = local ? {} : {
      url:url.href, route:settings.route || 'system', insecure:settings.insecure === true,
      userAgent:settings.userAgent?.trim() || ''
    }
    const metadata = {
      type:local ? 'local' : 'remote', host:local ? '本地配置' : url.hostname,
      description:settings.description?.trim() || '', intervalMinutes:local ? 0 : settings.intervalMinutes || 0
    }
    // Keep the existing revision, node keys and download timestamp on settings-only edits.
    if (editing && (local || previous.url === url.href)) {
      const {hours, ...old} = previous.view
      const view = { ...old, ...metadata, name:alias }
      const {privateNodes, rules, ruleList} = previous
      const next = { ...options, alias, view, privateNodes, rules, ruleList }
      await save(records.map(record => record === previous ? next : record))
      return { item:view, replaced:true }
    }
    const parsed = await parse(await fetchSubscription(url, options))
    const { title, privateNodes, rules, ruleList, ...summary } = parsed
    // A quota-only update must not invalidate an active selection or pending latency results.
    const same = existing?.view.revision && JSON.stringify(existing.privateNodes) === JSON.stringify(privateNodes)
      && JSON.stringify(existing.rules || []) === JSON.stringify(rules)
    const revision = same ? existing.view.revision : randomUUID()
    summary.nodes.forEach((node, index) => {
      node.key = privateNodes[index] ? revision + '-' + index : null
    })
    const view = {
      id: existing?.view.id || randomUUID(), name: alias || title || url.hostname, revision,
      ...metadata, updatedAt: Date.now(), ...summary
    }
    // The IPC response only contains the public view. Connection secrets stay in the encrypted record.
    const next = { ...options, alias, view, privateNodes, rules, ruleList }
    await save(existing ? records.map(r => r === existing ? next : r) : [next, ...records])
    return { item: view, replaced: !!existing, activeId:active()?.id }
  }

  const execute = async (action, input) => {
    if (action === 'list' && records) return list()
    if (busy) return { error: '订阅正在更新，请稍后重试。' }
    busy = true
    try { return await run(action, input) }
    catch (error) {
      return { error: error instanceof SubscriptionError ? error.message : '无法读写加密订阅，请检查本机账户和存储权限。' }
    } finally { busy = false }
  }
  execute.active = active
  execute.strategy = strategy
  execute.memory = memory
  execute.views = () => (records || []).map(record => record.view)
  execute.ruleList = id => {
    if (id === 'auto') {
      const lines = routing({node:{key:'auto'}},'rule',false).rules
      return {lines, indexes:lines.map((_,index)=>index),
        policies:lines.map(rule=>rule.split(',').filter(p=>p!=='no-resolve').at(-1))}
    }
    const record = records?.find(r => r.view.id === id)
    if (!record) return { error:'该订阅已不存在。' }
    const rules = record.rules || []
    const saved = record.ruleList
    return {
      lines: saved?.lines ?? rules,
      indexes: saved?.indexes ?? rules.map((_,index) => index),
      policies: rules.map(rule => rule.split(',').filter(part => part !== 'no-resolve').at(-1)),
      legacy: !saved
    }
  }
  execute.busy = () => busy
  execute.pool = (region = [],excluded = []) => aggregate(execute.views(),region,Date.now(),excluded).map(n => execute.lookup(n.key)).filter(Boolean)
  // This method is never registered as a renderer IPC action.
  execute.lookup = key => {
    if (key === 'auto') {
      const settings = strategy()
      const views = execute.views().filter(v=>!settings.excludedSubscriptions.includes(v.id))
      const members = execute.pool(settings.region,settings.excludedSubscriptions)
      const expiresAt = views.reduce((next,v) => {
        const expiry = v.usage?.expiresAt
        return expiry && expiry > Date.now() ? Math.min(next,expiry) : next
      }, Infinity)
      return {node:{key,name:'自动选择',protocol:'URL-Test'},source:settings.excludedSubscriptions.length?'所选订阅':'全部可用订阅',subscriptionId:'auto',
        members, expiresAt, strategy:settings, rules:[]}
    }
    if (typeof key !== 'string' || !/^[a-f0-9-]{36}-\d{1,5}$/.test(key)) return null
    const record = records?.find(r => r.view.revision === key.slice(0, 36))
    const index = Number(key.slice(37))
    const config = record?.privateNodes?.[index]
    const node = record?.view.nodes[index]
    if (!config || node?.key !== key) return null
    return { config, node, rules:record.rules, source: record.view.name, subscriptionId: record.view.id, eligible:usable(record.view) }
  }
  return execute
}

module.exports = { createSubscriptions, download, subscriptionURL, SubscriptionError }
