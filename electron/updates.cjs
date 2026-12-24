const hour = 3600000

// Runs in Electron while the renderer is hidden. Only opt-in, due subscriptions
// are touched. A failed download keeps the previous encrypted record intact.
function subscriptionUpdates(store, notify, now = Date.now) {
  const retries = new Map()
  let stopped = false, running = false, timer
  async function tick() {
    if (running || stopped || store.busy()) return
    running = true
    try {
      for (const view of store.views()) {
        if (stopped || store.busy()) break
        const latest = store.views().find(s => s.id === view.id)
        if (!latest || latest.type === 'local') continue
        const minutes = latest.intervalMinutes ?? (latest.hours || 0) * 60
        if (!minutes || now() < latest.updatedAt + minutes * 60000 ||
            now() < (retries.get(view.id) || 0)) continue
        notify({id: view.id, updating: true})
        const result = await store('refresh', view.id)
        if (result.error) retries.set(view.id, now() + hour / 4)
        else retries.delete(view.id)
        if (!stopped) await notify({id: view.id, item: result.item, error: result.error})
      }
    } finally { running = false }
  }
  return {
    tick,
    start() {
      if (timer || stopped) return
      timer = setInterval(tick, 60000)
      timer.unref()
      tick()
    },
    reset(id) { retries.delete(id) },
    stop() { stopped = true; clearInterval(timer) }
  }
}
module.exports = { subscriptionUpdates }
