const bytes = x => Number.isFinite(x) && x >= 0 ? x : 0
const text = x => typeof x === 'string' ? x.slice(0, 255) : ''

// Never send the full metadata (process paths, user names, etc.) to the renderer.
function connection(row) {
  const m = row.metadata || {}
  return {
    id: row.id, host: text(m.host) || text(m.destinationIP) || '未知地址',
    port: String(m.destinationPort || '').slice(0, 5),
    network: text(m.network).toUpperCase(), type: text(m.type), rule: text(row.rule),
    process: text(m.process).split(/[\\/]/).pop(),
    upload: bytes(row.upload), download: bytes(row.download), start: Date.parse(row.start) || 0
  }
}

function snapshot(raw, previous, time = Date.now()) {
  const upload = bytes(raw.uploadTotal), download = bytes(raw.downloadTotal)
  const elapsed = previous ? (time - previous.time) / 1000 : 0
  const rate = (value, old) => elapsed > 0 ? Math.round(Math.max(0, value - old) / elapsed) : 0
  const up = rate(upload, previous?.upload), down = rate(download, previous?.download)
  const history = (previous?.history || []).filter(p => time - p.time < 600000)
  history.push({ time, up, down })
  // The controller can return a different order each second. Keep rows stable while clicking.
  const connections = (raw.connections || []).map(connection)
    .sort((a,b) => a.start - b.start || a.id.localeCompare(b.id))
  return { upload, download, up, down, time, history, connections, memory:bytes(raw.memory) }
}

function monitor(core, emit, lightweight = () => false, onSkippedPoll) {
  let current, stopped = false, pending, last = 0
  async function poll() {
    if (pending || stopped) return
    last = Date.now()
    try {
      pending = core.connections()
      const raw = await pending
      if (stopped) return
      current = snapshot(raw, current)
      emit(current)
    } catch {
      if (!stopped) emit({ ...current, unavailable: true })
    } finally { pending = null }
  }
  const timer = setInterval(() => {
    if (!lightweight() || Date.now() - last >= 4900) void poll()
    else onSkippedPoll?.()
  }, 1000)
  timer.unref()
  poll()
  return {
    get value() { return current },
    async close(id) {
      if (stopped || (id !== 'all' && !current?.connections.some(c => c.id === id))) throw Error('Stale connection')
      await core.disconnect(id)
      await poll()
    },
    stop() { stopped = true; clearInterval(timer) }
  }
}
module.exports = { monitor, snapshot }
