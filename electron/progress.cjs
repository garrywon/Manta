const net = require('node:net')
const { randomUUID } = require('node:crypto')
const { createInterface } = require('node:readline')

const stages = new Set(['checking', 'route-add', 'route-remove', 'address', 'dns',
  'verifying', 'confirming', 'restoring', 'checking-restore'])

// A one-way, per-operation pipe. The helper never accepts commands from the UI.
async function openProgress(notify) {
  const name = 'Manta-' + randomUUID()
  let client
  const server = net.createServer(socket => {
    client = socket
    socket.on('error', () => socket.destroy())
    const lines = createInterface({ input: socket })
    lines.on('error', () => lines.close())
    lines.on('line', line => {
      if (stages.has(line)) notify(line)
    })
  })
  server.maxConnections = 1
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen('\\\\.\\pipe\\' + name, resolve)
  })
  return {
    name,
    close() {
      client?.destroy()
      server.close()
    }
  }
}
module.exports = { openProgress }
