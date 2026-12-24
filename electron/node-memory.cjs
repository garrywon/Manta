const fs = require('node:fs')
const path = require('node:path')

function matchNode(node, nodes) {
  const candidates = nodes.filter(n => n.key && n.protocol === node.protocol)
  const named = candidates.filter(n => n.name === node.name)
  const endpoints = (named.length ? named : candidates).filter(n => n.server === node.server && n.port === node.port)
  if (endpoints.length === 1) return endpoints[0]
  if (named.length === 1) return named[0]
}

// Keep just opaque subscription IDs and revision keys, never endpoint data or credentials.
function nodeMemory(directory) {
  const file = path.join(directory, 'last-nodes.json')
  let keys = new Map()
  try { keys = new Map(JSON.parse(fs.readFileSync(file, 'utf8'))) }
  catch { /* New profile or unreadable preferences. */ }
  function save() {
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify([...keys]))
      fs.renameSync(file + '.tmp', file)
      return true
    } catch { return false }
  }
  return {
    get: id => keys.get(id),
    remember({subscriptionId, node}) {
      keys.set(subscriptionId, node.key)
      return save()
    },
    // A subscription can also be refreshed while a different one is active.
    reconcile(previous, next) {
      let changed = false
      for (const [id, key] of keys) {
        const view = next.find(r => r.view.id === id)?.view
        if (view?.nodes.some(n => n.key && n.key === key)) continue
        const old = previous.find(r => r.view.id === id)?.view.nodes.find(n => n.key && n.key === key)
        const match = old && view && matchNode(old, view.nodes)
        if (match) keys.set(id, match.key)
        else keys.delete(id)
        changed = true
      }
      if (changed) save()
    }
  }
}

module.exports = { nodeMemory, matchNode }
