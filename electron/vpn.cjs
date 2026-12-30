const { launchCore, checkPort } = require('./mihomo.cjs')
const fs = require('node:fs')
const path = require('node:path')
const { monitor } = require('./traffic.cjs')
const { modes, targets } = require('./routing.cjs')
const { defaults, validExclusions } = require('./strategy.mjs')

const changed = '系统代理已被其他程序更改，已保留外部设置。'
const recovery = '未能确认原系统代理已恢复，请尝试恢复备份或检查 Windows 代理设置。'
const errors = {
  port: '无法保存端口设置，请检查数据目录权限。',
  reconcile: '新参数载入失败，已保留原节点配置。',
  mode: '模式切换失败，请检查当前节点及内核状态。',
  tun: 'TUN 配置未生效，请检查虚拟网卡和其他 VPN 是否冲突。',
  start: '无法启动本机代理，请检查代理文件及端口。',
  restart: '内核重启失败，请检查内核文件、端口和代理状态。',
  select: '节点参数不受支持或配置无效，请更新订阅或选择其他节点。',
  enable: '无法开启系统代理，请检查内核状态和 Windows 代理权限。',
  disable: recovery, recover: recovery, stop: recovery,
  delay: '无法完成延迟测试，请检查内核文件或更新订阅。'
}

const { matchNode } = require('./node-memory.cjs')

function createVpn({ directory, lookup, pool, testPool = pool, getStrategy = ()=>defaults, proxy, notify, activeSubscription, memory, lightweight, tunHelper, launch = launchCore }) {
  const portFile = directory && path.join(directory, 'mixed-port.json')
  const validPort = value => Number.isInteger(value) && value >= 0 && value <= 65535
  let preferredPort = 0
  let hasPortSetting = false
  let portWarning = ''
  if (portFile && fs.existsSync(portFile)) {
    try {
      const value = JSON.parse(fs.readFileSync(portFile,'utf8'))
      if (validPort(value)) {
        preferredPort = value
        hasPortSetting = true // An explicitly saved zero means automatic on every launch.
      }
    } catch { /* Re-create an unreadable preference on startup. */ }
  }
  async function savePort(value) {
    await fs.promises.writeFile(portFile + '.tmp', JSON.stringify(value))
    await fs.promises.rename(portFile + '.tmp', portFile)
    preferredPort = value
    hasPortSetting = true
    portWarning = ''
  }
  async function initializePort() {
    if (!portFile || hasPortSetting) return
    try {
      // Ask the OS for an unused loopback port. Only Mihomo listens after activation.
      const [free] = await checkPort(0)
      await savePort(free)
    } catch {
      portWarning = '无法分配或保存默认端口，请在代理设置中手动设置。'
    }
  }
  let core, selected, operation, testing, picking, closing = false
  let startedAt, selectionWarning = ''
  let mode = 'global', tunActive = false
  let traffic
  let autoNode, inspecting = false
  let historyTime = 0
  const emptyPool = '指定范围内暂无可用节点，请更新订阅或调整自动选择地区。'
  let action = ''
  function state() {
    return {
      running: !!core?.alive, port: core?.port || 0, preferredPort, portWarning, action, picking:!!picking,
      startedAt, version:core?.version, selectionWarning, autoNode:selected?.members && core?.alive && mode !== 'direct' ? autoNode : undefined,
      candidateCount:selected?.members?.length,
      system: proxy.enabled, pending: proxy.pending,
      mode, tun: tunActive, tunReady: tunHelper ? !!tunHelper.ready : true, ruleCount: selected?.rules?.length || 0,
      current: selected && { key: selected.node.key, name: selected.node.name, protocol:selected.node.protocol, port:selected.node.port,
        source: selected.source, subscriptionId: selected.subscriptionId },
      testing: testing?.keys || [], strategyTest:testing?.target
    }
  }
  const send = error => { if (!closing) notify({ state: state(), error }) }
  // Restore only an idle selection. Never start a listener or reroute a live connection.
  function syncSubscription() {
    if (core?.alive || !activeSubscription) return
    const id = activeSubscription()
    if (selected && selected.subscriptionId === id) return
    const key = id === 'auto' ? 'auto' : id && memory?.get(id)
    const restored = key && activeEntry(key)
    if (!selected && !restored) return
    selected = restored || undefined
    selectionWarning = selected?.members?.length === 0 ? emptyPool : ''
    send()
  }
  function activeEntry(key) {
    const entry = lookup(key)
    if (activeSubscription?.() === 'auto') {
      if (key === 'auto') return entry
      return entry?.eligible && !getStrategy().excludedSubscriptions.includes(entry.subscriptionId) ? entry : null
    }
    return activeSubscription && entry?.subscriptionId !== activeSubscription() ? null : entry
  }
  let loadedTests = new Set()
  async function applyRoute(entry, nextMode = mode, tun = tunActive) {
    const tests = tun && testPool ? testPool() : []
    await core.select(entry,nextMode,tun,tests)
    loadedTests = new Set(tests.map(e=>e.node.key))
  }
  async function selectEntry(entry) {
    if (!entry) return '节点已更新或缺少连接参数，请刷新订阅后重新选择。'
    if (entry.members?.length === 0) return emptyPool
    if (core?.alive) await applyRoute(entry)
    selected = entry
    autoNode = undefined
    selectionWarning = !entry.members && memory && !memory.remember(entry) ? '节点已选中，但无法保存到本机。' : ''
  }
  async function selectForStartup() {
    if (selected || mode === 'direct') return
    const id = activeSubscription?.()
    if (!id) return '请先导入订阅，或切换至直连模式。'
    if (id === 'auto') return selectEntry(activeEntry('auto'))
    if (testing) return '请等待当前测速结束后再开启代理。'
    const entries = pool().filter(entry => entry.subscriptionId === id && entry.eligible !== false)
    if (!entries.length) return '当前订阅暂无可用节点，请更新或切换订阅。'

    // Probe through the isolated delay core before taking over Windows proxy settings or TUN.
    const controller = picking = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12000)
    let probe, winner
    send()
    try {
      probe = await launch(directory, true)
      for (let i = 0; i < entries.length && !controller.signal.aborted; i += 60) {
        await probe.delays(entries.slice(i, i + 60), (key, ms) => {
          if (controller.signal.aborted || !Number.isFinite(ms) || ms < 0) return
          winner = key
          controller.abort()
        }, controller.signal, targets.http, true)
      }
    } finally {
      clearTimeout(timer)
      try { await probe?.stop() }
      finally { picking = undefined }
    }
    if (closing) return '已取消代理启动。'
    if (!winner) return '未检测到可连接的节点，请手动选择节点或更换订阅。'
    const entry = activeEntry(winner)
    if (activeSubscription() !== id || !entry || entry.eligible === false) return '订阅已变更，请重新开启代理。'
    const error = await selectEntry(entry)
    send()
    return error
  }
  // The url-test group owns the full periodic scan and selection. Probe just
  // its current member between scans, including while the window is hidden.
  let health, nextCheck = 0, retryAfter = 0, checkedKey
  function stopHealth() {
    health?.abort()
    health = checkedKey = undefined
    nextCheck = retryAfter = 0
  }
  async function checkCurrent(failed = false) {
    if (health || action || closing || mode === 'direct' || !core?.alive || !selected?.members?.length) return
    const owner = core, group = selected
    const member = group.members.find(e => e.node.key === autoNode?.key)
    if (!member) return
    const now = Date.now()
    const interval = (group.strategy.currentInterval ?? defaults.currentInterval) * 1000
    // A failed group scan also updates the reported member. That observation
    // belongs to the same outage and must not start another scan immediately.
    if (!autoNode.alive && now < retryAfter) return
    if (autoNode.alive && !failed) retryAfter = 0
    if (checkedKey !== member.node.key) {
      checkedKey = member.node.key
      nextCheck = (autoNode.checkedAt || now) + interval
      if (!autoNode.alive) nextCheck = 0
    }
    if (!failed && now < nextCheck) return
    const task = health = new AbortController()
    const valid = () => !task.signal.aborted && core === owner && selected === group && !closing
    nextCheck = now + interval
    try {
      if (!failed && autoNode.alive) {
        await owner.testLoaded([member], (key,ms) => {
          if (!valid()) return
          failed = ms == null
          notify({samples:{[key]:ms},target:group.strategy.target})
        },task.signal,targets[group.strategy.target])
      } else failed = true
      if (!valid()) return
      if (failed) {
        // Ask the group to re-evaluate now. Never pin a candidate or change the region filter.
        await owner.refreshAutomatic(task.signal)
        historyTime = 0
      }
    } catch { /* A fully unavailable group is retried at the current-node interval. */ }
    finally {
      if (health === task) {
        health = undefined
        if (valid()) {
          if (failed) nextCheck = retryAfter = Date.now() + interval
          void inspectChoice()
        }
      }
    }
  }
  async function inspectChoice() {
    if (inspecting || closing || action || !core?.alive || !selected?.members) return
    if (Date.now() >= selected.expiresAt) {
      await command('reconcile', {id:'auto'})
      return
    }
    if (mode === 'direct' || !selected.members.length) return
    const owner = core, group = selected
    inspecting = true
    try {
      const next = await owner.automaticChoice()
      if (core !== owner || selected !== group || action || closing) return
      const failed = next?.alive === false && autoNode?.alive !== false
      if (next?.key !== autoNode?.key || next?.checkedAt !== autoNode?.checkedAt || next?.alive !== autoNode?.alive) {
        autoNode = next
        historyTime = 0
        send()
      }
      if (next) void checkCurrent(failed)
      // Read existing samples, including those of candidates that were not selected.
      if (!testing && Date.now() - historyTime >= 5000) {
        const samples = await owner.automaticDelays()
        if (core !== owner || selected !== group || action || closing || testing || mode === 'direct') return
        historyTime = Date.now()
        notify({samples,target:group.strategy.target})
      }
    } catch { /* The next local traffic tick retries the controller read. */ }
    finally { inspecting = false }
  }
  async function start(elevated = false, port) {
    if (core?.alive) return
    if (selected?.members) {
      selected = lookup('auto')
      autoNode = undefined
      if (!selected.members.length && mode !== 'direct') throw Error(emptyPool)
    }
    await initializePort()
    if (portWarning) throw Error(portWarning)
    core = await launch(directory, false, async () => {
      stopHealth()
      tunActive = false
      traffic?.stop()
      traffic = undefined
      core = startedAt = undefined
      syncSubscription()
      try { await proxy.disable() } catch { /* The recovery file is checked below. */ }
      send(proxy.pending ? recovery : '代理意外停止，请检查系统代理后重新连接。')
    }, port ?? preferredPort, elevated, tunHelper)
    try {
      if (closing) throw Error('Stopped')
      if (selected || mode === 'direct') await applyRoute(selected || null, mode, elevated)
      if (elevated) await core.check(selected)
      if (closing || !core?.alive) throw Error('Stopped')
      tunActive = elevated
    } catch (error) {
      await core?.stop()
      core = undefined
      throw error
    }
    startedAt = Date.now()
    // A hidden window samples traffic every five seconds. Keep shorter node checks on schedule.
    traffic = monitor(core, data => {
      notify({ traffic: data })
      if (selected?.members) void inspectChoice()
    }, lightweight, checkCurrent)
  }
  async function stopCore(restarting) {
    traffic?.stop()
    traffic = undefined
    if (core) {
      if (tunActive && core.alive) await core.select(selected, mode, false).catch(() => {})
      await core?.stop()
    }
    tunActive = false
    core = startedAt = undefined
    if (!restarting) syncSubscription()
  }
  async function stop(restarting = false) {
    stopHealth()
    const code = await proxy.disable()
    if (restarting && code === 3) return code
    await stopCore(restarting)
    return code
  }
  async function restart() {
    if (!core?.alive) return '内核未运行，请先开启代理。'
    if (testing) return '请等待测速结束后再重启内核。'
    if (proxy.pending) return recovery
    const system = proxy.enabled, tun = tunActive
    if (preferredPort && preferredPort !== core.port) await checkPort(preferredPort)
    if (closing || !core?.alive || system !== proxy.enabled) return '代理状态已更改，已取消重启。'
    // Release the old PID's Windows proxy lease before stopping the listener.
    // Keep the live selection even if the user is browsing another subscription.
    if (await stop(true) === 3) return changed + ' 已取消重启。'
    if (closing) return '已取消重启。'
    try {
      await start(tun)
      if (system) {
        const error = await perform('enable')
        if (error) {
          await stop(true)
          return error
        }
      }
    } catch (error) {
      if (core && !proxy.enabled) await stop(true)
      if (error.code === 'ELEVATION_CANCELLED') return '已取消管理员授权，TUN 已停止。'
      if (error.code === 'TUN_NOT_INITIALIZED') return 'TUN 授权未初始化或已失效，TUN 已停止。'
      if (error.code === 'ELEVATION_TIMEOUT' || error.code === 'TUN_HELPER_TIMEOUT') return '等待 TUN 助手启动超时，TUN 已停止。'
      throw error
    }
  }
  async function perform(kind, key) {
    switch (kind) {
      case 'port': {
        if (!validPort(key)) return '端口必须为 1 至 65535 的整数，或选择自动分配。'
        if (key && core?.port !== key) await checkPort(key)
        await savePort(key)
        break
      }
      case 'start': {
        const error = await selectForStartup()
        if (error) return error
        await start()
        break
      }
      case 'restart': return restart()
      case 'mode':
        if (!modes.includes(key)) return '无效的代理模式。'
        if (key !== 'direct' && selected?.members?.length === 0) return emptyPool
        if (key !== 'direct' && !selected && (proxy.enabled || tunActive)) return '请先选择代理节点。'
        if (core?.alive) await applyRoute(selected, key)
        mode = key
        break
      case 'tun': {
        if (typeof key !== 'boolean' || key === tunActive) break
        if (key && (proxy.enabled || proxy.pending)) return '请先关闭 Manta 系统代理或处理代理备份。'
        if (key && testing) return '请等待延迟测试结束。'
        if (key && tunHelper && !tunHelper.ready) return 'TUN 授权未初始化，请先完成初始化。'
        if (!key) { await stop(); break }
        const error = await selectForStartup()
        if (error) return error
        const previousPort = core?.port
        if (core) await stop()
        try {
          await start(true)
        } catch (error) {
          if (previousPort && !closing) {
            try { await start(false, previousPort) }
            catch { return 'TUN 未开启，原本机代理端口恢复失败，请检查端口占用。' }
          }
          if (error.code === 'ELEVATION_CANCELLED') return '已取消管理员授权，TUN 未开启。'
          if (error.code === 'TUN_NOT_INITIALIZED') return 'TUN 授权未初始化或已失效，请重新初始化。'
          if (error.code === 'ELEVATION_TIMEOUT' || error.code === 'TUN_HELPER_TIMEOUT') return '等待 TUN 助手启动超时，TUN 未开启。'
          if (error.code === 'ELEVATION_FAILED') return '无法启动 TUN 助手，请检查 TUN 授权、Windows 服务和内核文件。'
          throw error
        }
        break
      }
      case 'tun-init': {
        if (tunHelper?.ready) break
        if (!tunHelper) return '当前环境不支持初始化 TUN 授权。'
        try { await tunHelper.install() }
        catch (error) {
          if (error.code === 'ELEVATION_CANCELLED') return '已取消管理员授权，TUN 未初始化。'
          if (error.code === 'ELEVATION_TIMEOUT' || error.code === 'TUN_SETUP_TIMEOUT') return '初始化 TUN 授权超时，请重试。'
          return '无法初始化 TUN 授权，请检查 Windows 服务权限和内核文件。'
        }
        break
      }
      case 'tun-clear': {
        if (!tunHelper) return '当前环境不支持清除 TUN 授权。'
        if (tunActive) { const code = await stop(); if (code === 3) return changed }
        try { await tunHelper.remove() }
        catch (error) {
          if (error.code === 'ELEVATION_CANCELLED') return '已取消管理员授权，TUN 授权未清除。'
          if (error.code === 'ELEVATION_TIMEOUT' || error.code === 'TUN_SETUP_TIMEOUT') return '清除 TUN 授权超时，请重试。'
          return '无法清除 TUN 授权，请检查 Windows 服务。'
        }
        break
      }
      case 'reconcile': {
        const tests = tunActive && testPool ? testPool() : null
        const refreshTests = tests && (tests.length !== loadedTests.size || tests.some(e=>!loadedTests.has(e.node.key)))
        if (selected?.members) {
          const next = lookup('auto')
          const changed = next.members.length !== selected.members.length ||
            next.members.some((entry,i) => entry.node.key !== selected.members[i].node.key)
          if (core?.alive && (changed || refreshTests)) {
            try { await applyRoute(next) }
            catch { selectionWarning = errors.reconcile; break }
          }
          if (changed) autoNode = undefined
          selected = next
          selectionWarning = next.members.length ? '' : emptyPool
          break
        }
        if (!selected || selected.subscriptionId !== key.id) {
          if (refreshTests) await applyRoute(selected)
          break
        }
        if (!key.nodes) {
          if (!core?.alive) { selected = undefined; selectionWarning = '' }
          break
        }
        const matched = key.nodes.find(n => n.key === selected.node.key) || matchNode(selected.node, key.nodes)
        const entry = matched && lookup(matched.key)
        if (!entry) {
          selectionWarning = '订阅中无法唯一匹配原节点，已保留原配置。'
          break
        }
        if (core?.alive && entry.node.key !== selected.node.key) {
          try { await applyRoute(entry) }
          catch { selectionWarning = errors.reconcile; break }
        }
        selected = entry
        selectionWarning = ''
        break
      }
      case 'select': return selectEntry(activeEntry(key))
      case 'enable': {
        if (tunActive) return '请先关闭 TUN 模式。'
        if (proxy.enabled) break
        if (proxy.pending) return recovery
        const error = await selectForStartup()
        if (error) return error
        await start()
        await core.check(selected)
        if (closing || !core?.alive) return '已取消系统代理启动。'
        await proxy.enable(core, code => send(code === 3 ? changed : proxy.pending ? recovery : '系统代理已关闭。'))
        break
      }
      case 'disable': if (proxy.enabled && await stop() === 3) return changed; break
      case 'recover': if (await proxy.recover() === 3) return changed; break
      case 'stop': if (await stop() === 3) return changed; break
      default: return '未知操作。'
    }
  }

  async function measure(job, entries) {
    try {
      const signal = job.cancel.signal
      const progress = (key,ms) => {
        if (signal.aborted) return
        notify(job.target ? {samples:{[key]:ms},target:job.target} : {key,ms})
        if (ms == null && job.group === selected && key === autoNode?.key) void checkCurrent(true)
      }
      if (job.live) {
        await job.live.testLoaded(job.members, progress, signal, job.url)
        if (job.live !== core || job.group !== selected || (job.target && mode === 'direct')) return errors.delay
      }
      if (!entries.length || signal.aborted) return
      job.probe = await launch(directory, true)
      for (let i=0; i<entries.length && !signal.aborted; i+=60) {
        await job.probe.delays(entries.slice(i,i+60), progress, signal, job.url, job.unified)
        if (!job.probe.alive && !signal.aborted) return errors.delay
      }
    } catch { if (!job.cancel.signal.aborted) return errors.delay }
    finally {
      await job.probe?.stop()
      testing = undefined
      send()
    }
  }
  function cancel() {
    testing?.cancel.abort()
    return testing?.probe?.stop()
  }
  async function command(kind, value) {
    if (kind === 'status') return { state: state(), traffic: traffic?.value }
    if (closing) return { error: '正在退出 Manta。' }
    if (kind === 'disconnect') {
      if (!traffic || !core?.alive) return { error: 'Mihomo 未运行。' }
      try { await traffic.close(value); return {} }
      catch { return { error: '连接已结束或无法断开，请检查连接列表。' } }
    }
    if (kind === 'cancel') { await cancel(); return { state: state() } }
    if (kind === 'delay') {
      if (picking) return {error:'正在选择可用节点，请稍候。'}
      if (action === 'restart') return {error:'请等待内核重启完成。'}
      if (testing) return { error: '正在测试延迟。' }
      const strategy = value?.scope === 'strategy'
      const target = Array.isArray(value) ? 'http' : value?.target
      if (typeof target !== 'string' || !Object.hasOwn(targets, target)) return { error: '请选择有效的测速地址。' }
      const useGroup = strategy && mode !== 'direct' && selected?.members?.length && target === selected.strategy.target
      const live = core?.alive && (useGroup || (!strategy && tunActive)) ? core : null
      if ((tunActive && !live) || action === 'tun') return { error: '请先关闭 TUN，避免测试请求被本机隧道再次转发。' }
      const unified = value?.unified !== false
      let entries, members = []
      if (strategy) {
        const ids = value.excludedSubscriptions ?? getStrategy().excludedSubscriptions
        if (!validExclusions(ids)) return {error:'自动选择参数无效。'}
        const excluded = new Set(ids)
        if (live) members = selected.members.filter(e=>!excluded.has(e.subscriptionId))
        const loaded = new Set(members.map(e=>e.node.key))
        entries = tunActive ? [] : pool().filter(e=>!excluded.has(e.subscriptionId) && !loaded.has(e.node.key))
        if (!entries.length && !members.length) return {error:emptyPool}
      } else {
        const keys = Array.isArray(value) ? value : value?.keys
        if (!Array.isArray(keys) || !keys.length || keys.length > 60) return { error: '请先选择测试节点。' }
        entries = keys.map(activeEntry)
        if (entries.some(entry => !entry || entry.members)) return { error: '节点信息已变更，请刷新订阅。' }
        if (live) {
          members = entries
          entries = []
        }
      }
      const keys = [...members,...entries].map(e=>e.node.key)
      const job = testing = {keys, cancel:new AbortController(), url:targets[target], unified,
        target:strategy ? target : undefined, live, members, group:selected}
      send()
      job.done = measure(job, entries)
      const error = await job.done
      return { state: state(), error }
    }
    if (action) return { error: '请等待当前内核操作完成。' }
    if (['select','mode','reconcile','restart','stop','tun','tun-clear'].includes(kind)) stopHealth()
    action = kind
    send()
    let error
    const autoStart = !core?.alive && (kind === 'enable' || (kind === 'tun' && value === true))
    try {
      operation = perform(kind, value)
      error = await operation
    }
    catch (cause) {
      const port = kind === 'port' ? value : preferredPort
      error = proxy.pending ? recovery : cause.message === emptyPool ? emptyPool : port && ['EADDRINUSE','EACCES'].includes(cause.code)
        ? '端口 ' + port + ' 已占用或不可用，请在代理设置中更换端口。' : errors[kind] || '操作失败。'
    }
    finally {
      if (autoStart && error && core && !proxy.enabled && !tunActive) {
        try { operation = stop(); await operation } catch { error = recovery }
      }
      operation = null; action = ''; send()
      if (selected?.members && !closing && kind !== 'reconcile') void inspectChoice()
    }
    return { state: state(), error }
  }
  return {
    command, state, syncSubscription, initializePort,
    async reconcile(item) {
      while (operation && !closing) await Promise.allSettled([operation])
      if (!closing && (tunActive || selected?.members || item?.id === selected?.subscriptionId)) await command('reconcile', item)
    },
    async shutdown() {
      closing = true
      stopHealth()
      picking?.abort()
      const hadBackup = proxy.pending
      // Restore Windows immediately, even if a latency probe is still stopping.
      // An in-flight enable must settle before releasing its lease.
      const release = async () => {
        if (operation) await operation.catch(()=>{})
        await proxy.disable()
      }
      const [released] = await Promise.allSettled([release(),cancel(),testing?.done])
      await stopCore(false)
      if (!hadBackup && proxy.pending) {
        try { await proxy.recover({automatic:true}) }
        catch { throw Error(recovery) }
      } else if (released.status==='rejected') throw Error(recovery)
    }
  }
}
module.exports = { createVpn }
