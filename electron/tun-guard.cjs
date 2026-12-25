const { execFile } = require('node:child_process')
const { createHash } = require('node:crypto')
const { connect } = require('node:net')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')

const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const sc = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'sc.exe')
const serviceExe = path.join(__dirname, 'native', 'manta-tun-service.exe')
const setupScript = path.join(__dirname, '..', 'windows', 'tun-setup.ps1')
const legacyRequestFile = 'tun-request.json'

function samePath(left, right) {
  return typeof left === 'string' && typeof right === 'string' &&
    path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase()
}

function run(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, encoding: 'utf8', ...options }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
      } else resolve({ stdout, stderr })
    })
  })
}

function openPipe(pipeName, timeout = 400) {
  const target = '\\\\.\\pipe\\' + pipeName
  const deadline = Date.now() + timeout
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = connect(target)
      const onError = error => {
        socket.removeAllListeners()
        socket.destroy()
        if (Date.now() >= deadline) reject(error)
        else setTimeout(attempt, 25)
      }
      socket.once('error', onError)
      socket.once('connect', () => {
        socket.removeListener('error', onError)
        resolve(socket)
      })
    }
    attempt()
  })
}

function pingService(pipeName, timeout = 300) {
  return new Promise(resolve => {
    let settled = false, timer
    const socket = connect('\\\\.\\pipe\\' + pipeName)
    const done = ok => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(ok)
    }
    timer = setTimeout(() => done(false), timeout)
    let line = ''
    socket.setEncoding('ascii')
    socket.once('connect', () => socket.write('PING\n'))
    socket.on('data', chunk => {
      line += chunk
      if (line.includes('\n')) done(line.trim() === 'PONG')
    })
    socket.once('error', () => done(false))
    socket.once('close', () => done(false))
  })
}

function stopService(pipeName, timeout = 1000) {
  return new Promise(resolve => {
    let settled = false, timer
    const socket = connect('\\\\.\\pipe\\' + pipeName)
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve()
    }
    timer = setTimeout(done, timeout)
    socket.once('connect', () => {
      socket.write('SHUTDOWN\n')
      socket.once('data', done)
      socket.once('close', done)
    })
    socket.once('error', done)
  })
}

function startSession(socket, home, control, port, timeout = 15000) {
  return new Promise((resolve, reject) => {
    let settled = false, line = '', timer
    const child = new EventEmitter()
    child.kill = () => {
      if (!socket.destroyed && !socket.writableEnded) socket.write('STOP\n')
      socket.setTimeout(6000, () => socket.destroy())
    }
    const fail = (code = 'ELEVATION_FAILED') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      reject(Object.assign(Error('TUN helper unavailable'), { code }))
    }
    timer = setTimeout(() => fail('TUN_HELPER_TIMEOUT'), timeout)
    socket.setEncoding('ascii')
    socket.on('error', () => fail())
    socket.once('close', () => {
      if (!settled) fail()
      else child.emit('close')
    })
    socket.on('data', chunk => {
      if (settled) return
      line += chunk
      if (line.length > 96) return fail()
      if (!line.includes('\n')) return
      const ready = /^(\d+) ([a-f0-9]{64})$/.exec(line.trim())
      if (!ready) return fail()
      settled = true
      clearTimeout(timer)
      child.pid = Number(ready[1])
      resolve({ child, secret: ready[2] })
    })
    socket.write('START ' + Buffer.from(home, 'utf8').toString('base64') +
      ' ' + control + ' ' + port + '\n')
  })
}

function createTunHelper({
  directory, executable = process.execPath, platform = process.platform,
  exec = run, setupTimeout = 180000, launchTimeout = 15000, serviceStartTimeout = 4000
} = {}) {
  if (!directory) throw Error('Data directory is required')
  const markerFile = path.join(directory, 'tun-helper.json')
  const requestFile = path.join(directory, legacyRequestFile)
  const hash = createHash('sha256').update(path.resolve(directory).toLowerCase()).digest('hex')
  const serviceName = 'MantaTun-' + hash.slice(0, 8)
  const pipeName = 'MantaTunCtl-' + hash.slice(0, 16)
  let ready = false

  async function fileStamp() {
    try {
      const info = await fs.promises.stat(serviceExe)
      return info.size + ':' + info.mtimeMs
    } catch { return '' }
  }

  async function markerMatches(info) {
    if (!info || info.service !== serviceName || info.pipe !== pipeName ||
        !samePath(info.helper, serviceExe) || !samePath(info.executable, executable)) return false
    const stamp = await fileStamp()
    return !!stamp && info.stamp === stamp
  }

  async function serviceExists() {
    if (platform !== 'win32') return false
    try {
      await exec(sc, ['query', serviceName], { timeout: 8000 })
      return true
    } catch { return false }
  }

  async function refresh() {
    if (platform !== 'win32') return ready = false
    let info
    try { info = JSON.parse(await fs.promises.readFile(markerFile, 'utf8')) }
    catch { return ready = false }
    if (!await markerMatches(info)) return ready = false
    return ready = await serviceExists()
  }

  async function setup(action) {
    if (platform !== 'win32') {
      throw Object.assign(Error('TUN setup unavailable'), { code: 'TUN_SETUP_FAILED' })
    }
    const args = action === 'Install'
      ? ['install', '--service-name', serviceName, '--expected-exe', executable,
          '--pipe-name', pipeName, '--core-source', path.join(__dirname, '..', 'core', 'mihomo.exe')]
      : ['uninstall', '--service-name', serviceName]
    try {
      await exec(serviceExe, args, { timeout: setupTimeout })
    } catch (error) {
      if (error.killed || error.code === 'ETIMEDOUT') {
        throw Object.assign(Error('TUN setup timed out'), { code: 'TUN_SETUP_TIMEOUT' })
      }
      if (error.code === 1223) {
        throw Object.assign(Error('TUN setup cancelled'), { code: 'ELEVATION_CANCELLED' })
      }
      throw Object.assign(Error('TUN setup failed'), { code: 'TUN_SETUP_FAILED' })
    }
  }

  async function ensureService() {
    if (!ready) {
      throw Object.assign(Error('TUN helper not initialized'), { code: 'TUN_NOT_INITIALIZED' })
    }
    if (await pingService(pipeName, 300)) return true
    try {
      await exec(sc, ['start', serviceName], { timeout: 8000 })
    } catch (error) {
      if (error.code === 1060) {
        ready = false
        throw Object.assign(Error('TUN service unavailable'), { code: 'TUN_NOT_INITIALIZED' })
      }
    }
    const deadline = Date.now() + serviceStartTimeout
    while (Date.now() < deadline) {
      await sleep(50)
      if (await pingService(pipeName, 300)) return true
    }
    return false
  }

  async function install() {
    await setup('Install')
    await fs.promises.mkdir(directory, { recursive: true })
    const info = JSON.stringify({
      service: serviceName, pipe: pipeName, helper: serviceExe,
      executable, stamp: await fileStamp()
    })
    await fs.promises.writeFile(markerFile + '.tmp', info, 'utf8')
    await fs.promises.rename(markerFile + '.tmp', markerFile)
    if (!await refresh()) {
      await fs.promises.rm(markerFile, { force: true }).catch(() => {})
      throw Object.assign(Error('TUN service unavailable'), { code: 'TUN_SETUP_FAILED' })
    }
    await fs.promises.rm(requestFile, { force: true }).catch(() => {})
    await ensureService().catch(() => false)
  }

  async function remove() {
    await stopService(pipeName).catch(() => {})
    await setup('Remove')
    await fs.promises.rm(markerFile, { force: true })
    await fs.promises.rm(requestFile, { force: true })
    ready = false
  }

  async function launch(home, control, port) {
    if (!ready) {
      throw Object.assign(Error('TUN helper not initialized'), { code: 'TUN_NOT_INITIALIZED' })
    }
    let socket
    try {
      socket = await openPipe(pipeName, 500)
    } catch {
      if (!await ensureService()) {
        throw Object.assign(Error('TUN helper unavailable'), { code: 'TUN_HELPER_TIMEOUT' })
      }
      try { socket = await openPipe(pipeName, 1500) }
      catch { throw Object.assign(Error('TUN helper unavailable'), { code: 'ELEVATION_FAILED' }) }
    }
    return startSession(socket, home, control, port, launchTimeout)
  }

  return {
    get ready() { return ready },
    get serviceName() { return serviceName },
    get pipeName() { return pipeName },
    get files() { return { markerFile, requestFile } },
    refresh, install, remove, launch,
    warm: ensureService,
    stopService: () => stopService(pipeName)
  }
}

module.exports = { createTunHelper }
