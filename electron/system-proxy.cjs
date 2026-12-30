const { spawn } = require('node:child_process')
const { existsSync } = require('node:fs')
const path = require('node:path')
const { createInterface } = require('node:readline')

function windowsProxy(directory, shell) {
  const backup = path.join(directory, 'system-proxy.dpapi')
  const helper = path.join(__dirname, '../windows/system-proxy.ps1')
  let lease
  function run(mode, args = []) {
    return spawn(shell, ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
      helper, '-Mode', mode, '-Backup', backup, ...args],
    { windowsHide: true, stdio:['pipe','pipe','ignore'] })
  }
  return {
    get enabled() { return !!lease?.ready },
    get pending() { return !lease && existsSync(backup) },
    async enable(core, lost) {
      if (lease || existsSync(backup)) throw Error('Busy')
      const child = run('Start', ['-Port', String(core.port), '-CoreId', String(core.pid)])
      const token = lease = { child }
      child.stdin.on('error', () => {})
      child.on('error', () => {})
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { child.stdin.end(); reject(Error('Timeout')) }, 20000)
        const lines = createInterface({ input: child.stdout })
        lines.on('line', line => {
          if (line !== 'READY' || child.stdin.writableEnded) return
          clearTimeout(timer)
          token.ready = true
          resolve()
        })
        token.done = new Promise(finish => child.once('close', code => {
          clearTimeout(timer)
          lease = null
          if (!token.ready) {
            reject(Error('Could not enable'))
            if (existsSync(backup)) lost(code)
          }
          else if (!token.stopping) lost(code)
          finish(code)
        }))
      })
    },
    async disable() {
      if (!lease) return
      const token = lease
      token.stopping = true
      // Wake the helper's one-byte read even if an inherited handle delays EOF.
      if (!token.child.stdin.writableEnded) token.child.stdin.end('1')
      const code = await token.done
      if (code !== 0 && code !== 3) throw Error('Could not restore')
      return code
    },
    async recover({automatic=false} = {}) {
      if (!this.pending) return
      const child = run('Restore', automatic ? ['-Automatic'] : [])
      child.stdin.end()
      const code = await new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('close', resolve)
      })
      if (code !== 0 && code !== 3) throw Error('Recovery failed')
      return code
    }
  }
}
module.exports = { windowsProxy }
