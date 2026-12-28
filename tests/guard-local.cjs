// Exercise the native service worker, pipe auth, job cleanup and loopback bootstrap
// without registering a Windows service or loading any routes.
const assert = require('node:assert/strict')
const { spawn, execFileSync } = require('node:child_process')
const { once } = require('node:events')
const { createServer, connect } = require('node:net')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')

function connectPipe(name, timeout = 6000) {
  const target = String.fromCharCode(92, 92, 46, 92) + 'pipe' + String.fromCharCode(92) + name
  const deadline = Date.now() + timeout
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = connect(target)
      socket.once('error', error => {
        socket.destroy()
        if (Date.now() >= deadline) reject(error)
        else setTimeout(attempt, 50)
      })
      socket.once('connect', () => resolve(socket))
    }
    attempt()
  })
}

function readLine(socket, timeout = 5000) {
  return new Promise((resolve, reject) => {
    let line = ''
    const timer = setTimeout(() => { socket.destroy(); reject(Error('pipe response timeout')) }, timeout)
    socket.setEncoding('ascii')
    socket.on('data', chunk => {
      line += chunk
      if (!line.includes('\n')) return
      clearTimeout(timer)
      socket.removeAllListeners('data')
      resolve(line.trim())
    })
    socket.once('error', error => { clearTimeout(timer); reject(error) })
  })
}

async function run() {
  const root = fs.mkdtempSync(path.resolve('test-results/guard-'))
  const home = path.join(root, 'proxy-core')
  fs.mkdirSync(home)
  const serviceExe = path.resolve('electron/native/manta-tun-service.exe')
  if (!fs.existsSync(serviceExe)) {
    execFileSync(process.execPath, [path.resolve('scripts/build-service.cjs')], { stdio: 'inherit' })
  }
  const sockets = [createServer(), createServer()]
  let child
  try {
    for (const server of sockets) {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
    }
    const [control, port] = sockets.map(s => s.address().port)
    for (const server of sockets) server.close()
    const pipeName = 'MantaTunCtl-' + 'a'.repeat(16)
    child = spawn(serviceExe, [
      'run-standalone',
      '--pipe-name', pipeName,
      '--expected-exe', process.execPath,
      '--core-path', path.resolve('core/mihomo.exe')
    ], { windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] })

    const ping = await connectPipe(pipeName)
    ping.write('PING\n')
    assert.equal(await readLine(ping), 'PONG')
    ping.destroy()
    await sleep(60)

    const socket = await connectPipe(pipeName)
    socket.write('START ' + Buffer.from(home, 'utf8').toString('base64') + ' ' + control + ' ' + port + '\n')
    const ready = /^(\d+) ([a-f0-9]{64})$/.exec(await readLine(socket))
    assert.ok(ready, 'service did not report the core process')
    const corePid = Number(ready[1])
    const secret = ready[2]
    let data
    for (let i = 0; i < 60; i++) {
      await sleep(120)
      try {
        const response = await fetch('http://127.0.0.1:' + control + '/configs', {
          headers: { Authorization: 'Bearer ' + secret }, redirect: 'error', signal: AbortSignal.timeout(700)
        })
        if (response.ok) { data = await response.json(); break }
      } catch {}
    }
    assert.ok(data, 'Controller unavailable')
    assert.equal(data['mixed-port'], port)
    assert.equal(!!data.tun?.enable, false)
    assert.equal(data['allow-lan'], false)

    socket.write('STOP\n')
    for (let i = 0; i < 30; i++) {
      await sleep(100)
      try { process.kill(corePid, 0) } catch { break }
    }
    assert.throws(() => process.kill(corePid, 0), { code: 'ESRCH' })

    const shut = await connectPipe(pipeName)
    shut.write('SHUTDOWN\n')
    assert.equal(await readLine(shut), 'OK')
    shut.destroy()
    await once(child, 'exit', { signal: AbortSignal.timeout(5000) })
    assert.equal(child.exitCode, 0)
  } finally {
    for (const server of sockets) if (server.listening) server.close()
    if (child && child.exitCode === null) child.kill()
    fs.rmSync(root, { force: true, recursive: true })
  }
  console.log('Native service worker, loopback-only bootstrap and shutdown OK (no elevation, TUN off)')
}
run().catch(error => { console.error(error); process.exitCode = 1 })