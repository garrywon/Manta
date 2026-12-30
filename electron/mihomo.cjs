const { spawn } = require('node:child_process')
const { createServer, createConnection } = require('node:net')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomBytes } = require('node:crypto')
const { setTimeout: sleep } = require('node:timers/promises')

const binary = path.resolve(__dirname, '../core/mihomo.exe')
const expected = '91252a65f22b21fe9185872f38b58e793c994bd2a3749df2327612c827eef292'
const host = '127.0.0.1'
const { routing, targets } = require('./routing.cjs')

let verifiedStamp = ''
async function verifyCore() {
  const info = await fs.promises.stat(binary)
  const stamp = info.size + ':' + info.mtimeMs
  if (verifiedStamp === stamp) return
  const hash = createHash('sha256')
  for await (const part of fs.createReadStream(binary)) hash.update(part)
  if (hash.digest('hex') !== expected) throw Error('Invalid core')
  verifiedStamp = stamp
}

async function ports(count, preferred = 0) {
  const sockets = []
  try {
    for (let i = 0; i < count; i++) {
      const socket = createServer()
      await new Promise((resolve, reject) => socket.once('error', reject).listen(i === 0 ? preferred : 0, host, resolve))
      sockets.push(socket)
    }
    return sockets.map(s => s.address().port)
  } finally { sockets.forEach(s => s.close()) }
}

function controller(port, secret) {
  return (route, body, timeout = 4000, method = body ? 'PUT' : 'GET', signal) => new Promise((resolve, reject) => {
    const req = http.request({
      host, port, path: route, method, agent: false,
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout)
    }, response => {
      let value = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { value += chunk })
      response.on('error', reject)
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const error = Error('Core rejected operation')
          // Only retain the index. Configuration error messages may contain credentials.
          if (route.startsWith('/configs?')) {
            const match = value.match(/"message"\s*:\s*"proxy (\d+):/)
            if (match) error.proxyIndex = Number(match[1])
          }
          return reject(error)
        }
        try { resolve(value ? JSON.parse(value) : {}) } catch { reject(Error('Invalid core response')) }
      })
    })
    req.on('error', reject)
    req.end(body ? JSON.stringify(body) : undefined)
  })
}

function checkListener(port) {
  return new Promise((resolve, reject) => {
    const s = createConnection({ host, port, timeout: 1200 })
    s.once('connect', () => { s.destroy(); resolve() })
    s.once('timeout', () => s.destroy(Error('Listener timeout')))
    s.once('error', reject)
  })
}

// Bootstrap an empty listener. Node credentials only travel over the authenticated
// loopback API, never through process arguments, files or environment variables.
async function launchCore(directory, probe = false, onCrash = () => {}, preferred = 0, elevated = false, tunHelper = null) {
  await verifyCore()
  const home = path.join(directory, probe ? 'delay-core' : 'proxy-core')
  await fs.promises.mkdir(home, { recursive: true })
  if (!probe) {
    for (const name of ['geoip.dat','geosite.dat']) {
      await fs.promises.copyFile(path.join(path.dirname(binary), name), path.join(home, name))
    }
  }
  if (elevated && !probe) return startListener(home, false, onCrash, preferred, true, tunHelper)
  try {
    return await startListener(home, probe, onCrash, preferred)
  } catch (error) {
    if (preferred && ['EADDRINUSE','EACCES'].includes(error.code)) throw error
    // Windows can reuse a reserved port in the interval before the child binds it.
    // The first child has already been stopped. Retry once on fresh ports.
    return startListener(home, probe, onCrash, preferred)
  }
}

async function startListener(home, probe, onCrash, preferred, elevated = false, tunHelper = null) {
  const [control, port = 0] = probe ? await ports(1) : (await ports(2, preferred)).reverse()
  if (elevated && !tunHelper) throw Object.assign(Error('TUN helper unavailable'), { code: 'TUN_NOT_INITIALIZED' })
  const guarded = elevated ? await tunHelper.launch(home, control, port) : null
  const secret = guarded?.secret || randomBytes(32).toString('hex')
  const api = controller(control, secret)
  const config = (nodes, mode = 'global', tun = false, unified = true, extras = []) => JSON.stringify({
    'mixed-port': port, 'bind-address': host, 'allow-lan': false,
    'external-controller': host + ':' + control, secret, 'log-level': 'silent',
    'geo-auto-update': false, 'find-process-mode': probe ? 'off' : 'always',
    profile: {'store-selected':false}, 'unified-delay': unified,
    proxies: (nodes[0]?.members && mode === 'direct' ? [] : nodes[0]?.members ?? nodes).concat(extras)
      .map(({ config, node }) => ({ ...config, name: node.key })),
    ...routing(probe ? null : nodes[0], probe ? 'rule' : mode, !probe && tun)
  })
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(CLASH_|MIHOMO_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|GODEBUG$)/i.test(key)))
  // Avoid relying on EOF from a Windows parent process's inherited stdin handles.
  env.CLASH_CONFIG_STRING = Buffer.from(config([])).toString('base64')
  const child = guarded?.child || spawn(binary, ['-d', home], {
    cwd: home, windowsHide: true, stdio: ['ignore','pipe','pipe'], env
  })
  child.stdout?.resume()
  child.stderr?.resume()
  let intentional = false, closed = false, ready = false
  let versionName
  let memoryStream
  const done = new Promise(resolve => child.once('close', () => {
    closed = true
    memoryStream?.destroy()
    resolve()
    if (ready && !intentional) onCrash()
  }))
  child.on('error', () => { closed = true })
  async function stop() {
    intentional = true
    memoryStream?.destroy()
    if (!closed) child.kill()
    await done
  }
  try {
    let lastFailure
    const deadline = Date.now() + 10000
    while (!closed && Date.now() < deadline) {
      try {
        const version = await api('/version', null, 400)
        if (version.version && !closed) {
          versionName = version.version
          if (port) await checkListener(port)
          ready = true
          break
        }
      } catch (error) { lastFailure = error.code || error.name }
      if (!closed) await sleep(25)
    }
    if (!ready) throw Error('Core startup failed: ' + (child.exitCode ?? lastFailure ?? 'timeout'))
  } catch (error) { await stop(); throw error }

  // Reading the memory stream refreshes the RSS field returned by /connections.
  if (!probe) {
    memoryStream = http.get({ host, port:control, path:'/memory', agent:false,
      headers:{ Authorization:'Bearer ' + secret }
    }, res => { res.on('error', () => {}); res.resume() })
    memoryStream.on('error', () => {})
  }

  async function load(nodes, mode, tun, unified, extras) {
    if (closed || intentional) throw Error('Closed')
    await api('/configs?force=false', { payload: config(nodes, mode, tun, unified, extras) }, tun ? 15000 : 6000)
  }
  let active
  async function verifySelection(entry, mode) {
    const expected = entry.members && (!entry.members.length || mode === 'direct') ? 'REJECT' : entry.node.key
    if ((await api('/proxies/GLOBAL')).now !== expected) throw Error('Unexpected proxy')
  }
  return {
    port, pid: child.pid, stop, version:versionName,
    get alive() { return !closed && !intentional },
    connections() { return api('/connections', null, 2500) },
    disconnect(id) {
      if (probe || closed || intentional || typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw Error('Invalid connection')
      return api(id === 'all' ? '/connections' : '/connections/' + id, null, 4000, 'DELETE')
    },
    async select(entry, mode = 'global', tun = false, tests = []) {
      if (probe) throw Error('Probe only')
      // Additional outbounds can be measured by name without entering GLOBAL,
      // the automatic group or the rule list. Never nest a probe inside TUN.
      const nodes = entry ? [entry] : []
      const routed = entry?.members && mode === 'direct' ? [] : entry?.members ?? nodes
      const keys = new Set(routed.map(e=>e.node.key))
      const extras = tests.filter(e=>!keys.has(e.node.key))
      const next = {nodes, mode, tun, extras}
      async function apply(settings) {
        await load(settings.nodes, settings.mode, settings.tun, true, settings.extras)
        const actual = await api('/configs')
        if (actual.mode?.toLowerCase() !== settings.mode || !!actual.tun?.enable !== settings.tun) throw Error('Mode rejected')
        if (settings.nodes.length) await verifySelection(settings.nodes[0],settings.mode)
      }
      try {
        for (let retries=0; ; retries++) {
          try { await apply(next); break }
          catch (error) {
            // A malformed test-only outbound must not prevent the selected route from starting.
            if (!next.extras.length) throw error
            const index = error.proxyIndex - routed.length
            if (index >= 0 && index < next.extras.length && retries < 8) next.extras.splice(index,1)
            else next.extras = []
          }
        }
        active = next
      } catch (error) {
        // A failed stop must never re-enable the virtual adapter.
        if (active?.tun && !tun) { await stop(); throw error }
        try { await apply(active || {nodes:[],mode:'global',tun:false}) }
        catch { child.kill() }
        throw error
      }
    },
    async check(entry) {
      if (!port || closed || !active || (!entry && active.mode !== 'direct')) throw Error('Not ready')
      if (entry) await verifySelection(entry,active.mode)
      await checkListener(port)
    },
    async automaticChoice() {
      const group = await api('/proxies/auto', null, 2000)
      const entry = active?.nodes[0]?.members?.find(e => e.node.key === group.now)
      if (!entry) return null
      const info = await api('/proxies/' + entry.node.key, null, 2000)
      const last = info.history?.at(-1)
      return { key:entry.node.key, name:entry.node.name, source:entry.source, subscriptionId:entry.subscriptionId,
        protocol:entry.node.protocol, port:entry.node.port, delay:last?.delay || null,
        checkedAt:Date.parse(last?.time) || null, alive:info.alive !== false }
    },
    async refreshAutomatic(signal) {
      const group = active?.nodes[0]
      if (!group?.members?.length || active.mode === 'direct' || signal.aborted) return
      const url = targets[group.strategy.target]
      await api('/group/auto/delay?timeout=5000&expected=204&url=' + encodeURIComponent(url), null, 12000, 'GET', signal)
    },
    async automaticDelays() {
      const members = active?.nodes[0]?.members
      if (!members?.length || active.mode === 'direct') return {}
      const {proxies} = await api('/proxies')
      const results = {}
      for (const {node} of members) {
        const last = proxies[node.key]?.history?.at(-1)
        if (last) results[node.key] = last.delay || null
      }
      return results
    },
    async delays(entries, progress, signal, url = targets.http, unified = true) {
      if (!probe || signal.aborted || closed) return
      try { await load(entries, 'rule', false, unified) }
      catch {
        // One malformed node must not prevent testing the remainder of a page.
        if (signal.aborted || closed) return
        if (entries.length === 1) return progress(entries[0].node.key, null)
        const split = Math.floor(entries.length / 2)
        await this.delays(entries.slice(0, split), progress, signal, url, unified)
        return this.delays(entries.slice(split), progress, signal, url, unified)
      }
      await this.testLoaded(entries, progress, signal, url)
    },
    async testLoaded(entries, progress, signal, url) {
      // Never reload the live listener for a measurement.
      const owner = active
      const queue = entries.slice()
      const worker = async () => {
        while (queue.length && !signal.aborted && !closed && owner === active) {
          const { node } = queue.shift()
          let delay = null
          try {
            const data = await api('/proxies/' + node.key + '/delay?timeout=5000&expected=204&url=' + encodeURIComponent(url), null, 6500, 'GET', signal)
            if (Number.isFinite(data.delay)) delay = data.delay
          } catch { /* Timeout or unreachable. */ }
          if (!signal.aborted) progress(node.key, delay)
        }
      }
      await Promise.all(Array.from({length: Math.min(4, entries.length)}, worker))
    }
  }
}

module.exports = { launchCore, verifyCore, checkPort: port => ports(1, port) }
