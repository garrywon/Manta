const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createServer } = require('node:net')
const { once } = require('node:events')
const { execFileSync } = require('node:child_process')
const { createTunHelper } = require('../electron/tun-guard.cjs')

if (!fs.existsSync(path.resolve('electron/native/manta-tun-service.exe'))) {
  execFileSync(process.execPath, [path.resolve('scripts/build-service.cjs')], { stdio: 'inherit' })
}

const pipePath = name => '\\\\.\\pipe\\' + name

function fakeService(pipeName, { startResponse = '4321 ' + '0'.repeat(64) + '\n', onStart } = {}) {
  const sockets = []
  const server = createServer(socket => {
    sockets.push(socket)
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('data', chunk => {
      if (chunk.includes('STOP')) { socket.end(); return }
      buffer += chunk
      while (buffer.includes('\n')) {
        const index = buffer.indexOf('\n')
        const raw = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        if (raw === 'PING') socket.write('PONG\n')
        else if (raw === 'SHUTDOWN') { socket.write('OK\n'); socket.end() }
        else if (raw.startsWith('START ')) {
          onStart?.(raw.slice(6).split(' '))
          if (startResponse) socket.write(startResponse)
        }
      }
    })
  })
  return new Promise(resolve => server.listen(pipePath(pipeName), () => resolve({
    close: () => new Promise(done => {
      for (const socket of sockets) socket.destroy()
      server.close(() => done())
    })
  })))
}

function fakeEnv() {
  const state = { exists: true, cancel: false, starts: 0, onStart: null }
  const calls = []
  const exec = async (file, args) => {
    calls.push([file, args])
    const lower = file.toLowerCase()
    if (lower.endsWith('sc.exe')) {
      if (args[0] === 'query') {
        if (!state.exists) throw Object.assign(Error('service missing'), { code: 1060 })
        return {}
      }
      if (args[0] === 'start') {
        if (!state.exists) throw Object.assign(Error('service missing'), { code: 1060 })
        state.starts++
        await state.onStart?.()
        return {}
      }
    }
    if (lower.endsWith('manta-tun-service.exe')) {
      if (args[0] === 'install') {
        if (state.cancel) throw Object.assign(Error('uac cancelled'), { code: 1223 })
      } else if (args[0] === 'uninstall') {
        state.exists = false
      }
      return {}
    }
    return {}
  }
  return { state, calls, exec }
}

test('TUN helper installs the Windows service and clears it', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'manta-tun-'))
  const env = fakeEnv()
  let service
  const helper = createTunHelper({ directory, executable: process.execPath, platform: 'win32', exec: env.exec })
  env.state.onStart = async () => { service ??= await fakeService(helper.pipeName) }
  try {
    assert.equal(await helper.refresh(), false)
    assert.equal(helper.ready, false)
    assert.match(helper.serviceName, /^MantaTun-[a-f0-9]{8}$/)
    assert.match(helper.pipeName, /^MantaTunCtl-[a-f0-9]{16}$/)
    await helper.install()
    assert.equal(helper.ready, true)
    assert.equal(await helper.refresh(), true)
    assert.equal(env.state.starts, 1)
    assert.equal(await helper.warm(), true)
    const install = env.calls.find(([, args]) => args[0] === 'install')
    assert.ok(install[0].endsWith(path.join('electron', 'native', 'manta-tun-service.exe')))
    assert.equal(install[1][install[1].indexOf('--service-name') + 1], helper.serviceName)
    assert.equal(install[1][install[1].indexOf('--expected-exe') + 1], process.execPath)
    assert.equal(install[1][install[1].indexOf('--pipe-name') + 1], helper.pipeName)
    assert.equal(install[1][install[1].indexOf('--core-source') + 1].endsWith(path.join('core', 'mihomo.exe')), true)
    const marker = JSON.parse(fs.readFileSync(helper.files.markerFile, 'utf8'))
    assert.equal(marker.service, helper.serviceName)
    assert.equal(marker.pipe, helper.pipeName)
    assert.ok(marker.stamp)
    assert.ok(env.calls.some(([file, args]) => file.toLowerCase().endsWith('sc.exe') && args[0] === 'query'))
    const stopped = helper.stopService()
    assert.ok(stopped instanceof Promise)
    await stopped
    await helper.remove()
    assert.equal(helper.ready, false)
    assert.equal(await helper.refresh(), false)
    assert.equal(fs.existsSync(helper.files.markerFile), false)
    assert.equal(fs.existsSync(helper.files.requestFile), false)
    assert.ok(env.calls.some(([, args]) => args[0] === 'uninstall'))
  } finally {
    await service?.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('TUN helper treats a missing Windows service as uninitialized', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'manta-tun-'))
  const env = fakeEnv()
  env.state.exists = false
  const helper = createTunHelper({ directory, executable: process.execPath, platform: 'win32', exec: env.exec })
  try {
    await assert.rejects(helper.install(), error => error.code === 'TUN_SETUP_FAILED')
    assert.equal(helper.ready, false)
    assert.equal(await helper.refresh(), false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('cancelling the one-time authorization leaves TUN uninitialized', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'manta-tun-'))
  const env = fakeEnv()
  env.state.cancel = true
  const helper = createTunHelper({ directory, executable: process.execPath, platform: 'win32', exec: env.exec })
  try {
    await assert.rejects(helper.install(), error => error.code === 'ELEVATION_CANCELLED')
    assert.equal(helper.ready, false)
    assert.equal(fs.existsSync(helper.files.markerFile), false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('TUN launch reuses the running service session and stops through the pipe', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'manta-tun-'))
  const env = fakeEnv()
  let service, started
  const helper = createTunHelper({ directory, executable: process.execPath, platform: 'win32', exec: env.exec })
  env.state.onStart = async () => {
    service ??= await fakeService(helper.pipeName, { onStart: parts => { started = parts } })
  }
  try {
    await helper.install()
    const handle = await helper.launch(path.join(directory, 'proxy-core'), 1000, 2000)
    assert.equal(handle.child.pid, 4321)
    assert.equal(handle.secret, '0'.repeat(64))
    assert.equal(Buffer.from(started[0], 'base64').toString('utf8'), path.join(directory, 'proxy-core'))
    assert.equal(started[1], '1000')
    assert.equal(started[2], '2000')
    assert.equal(env.state.starts, 1)
    const closed = once(handle.child, 'close')
    handle.child.kill()
    await closed
    assert.equal(env.state.starts, 1)
  } finally {
    await service?.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('TUN launch reports a timeout when the service does not answer', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'manta-tun-'))
  const env = fakeEnv()
  let service
  const helper = createTunHelper({
    directory, executable: process.execPath, platform: 'win32', exec: env.exec, launchTimeout: 120
  })
  env.state.onStart = async () => { service ??= await fakeService(helper.pipeName, { startResponse: '' }) }
  try {
    await helper.install()
    await assert.rejects(helper.launch(path.join(directory, 'proxy-core'), 1000, 2000),
      error => error.code === 'TUN_HELPER_TIMEOUT')
  } finally {
    await service?.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('TUN launch asks for re-initialization when the service was removed externally', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'manta-tun-'))
  const env = fakeEnv()
  let service
  const helper = createTunHelper({ directory, executable: process.execPath, platform: 'win32', exec: env.exec })
  env.state.onStart = async () => { service ??= await fakeService(helper.pipeName) }
  try {
    await helper.install()
    await service.close()
    service = null
    env.state.exists = false
    await assert.rejects(helper.launch(path.join(directory, 'proxy-core'), 1000, 2000),
      error => error.code === 'TUN_NOT_INITIALIZED')
    assert.equal(helper.ready, false)
  } finally {
    await service?.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
