const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { createServer } = require('node:net')
const { EventEmitter } = require('node:events')
const path = require('node:path')

// Only the dedicated TUN helper requests elevation. The pipe carries its random
// controller token and lifetime signal, never an executable, command or node data.
function launchGuarded(home, control, port, run = spawn) {
  return new Promise((resolve, reject) => {
    const pipe = 'manta-tun-' + randomBytes(24).toString('hex')
    const shell = path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    const script = path.join(__dirname,'../windows/tun-guard.ps1')
    let channel, finished = false
    const server = createServer(socket => {
      if (channel || finished) return socket.destroy()
      channel = socket
      server.close()
      let line = ''
      socket.setEncoding('ascii')
      socket.on('error', () => socket.destroy())
      socket.once('close', () => {
        if (!finished) fail()
        else child.emit('close')
      })
      const child = new EventEmitter()
      child.kill = () => {
        if (!socket.destroyed && !socket.writableEnded) socket.write('STOP\n')
        socket.setTimeout(6000, () => socket.destroy())
      }
      socket.on('data', chunk => {
        if (finished) return
        line += chunk
        if (line.length > 96) return fail()
        if (!line.includes('\n')) return
        const ready = /^(\d+) ([a-f0-9]{64})$/.exec(line.trim())
        if (!ready) return fail()
        finished = true
        clearTimeout(timer)
        child.pid = Number(ready[1])
        resolve({ child, secret:ready[2] })
      })
    })
    function fail(code = 'ELEVATION_FAILED') {
      if (finished) return
      finished = true
      clearTimeout(timer)
      if (server.listening) server.close()
      channel?.destroy()
      reject(Object.assign(Error('TUN helper unavailable'),{code}))
    }
    const timer = setTimeout(()=>fail('ELEVATION_TIMEOUT'),90000)
    server.once('error',()=>fail())
    server.listen('\\\\.\\pipe\\' + pipe, () => {
      const launcher = run(shell, ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
        '-File',script,'-ParentId',String(process.pid),'-PipeName',pipe,'-Control',String(control),'-Port',String(port),
        '-Home64',Buffer.from(home,'utf8').toString('base64')],
        {windowsHide:true,stdio:'ignore'})
      launcher.once('error',()=>fail())
      launcher.once('exit',code=>{
        if (code !== 0) fail(code === 1223 ? 'ELEVATION_CANCELLED' : 'ELEVATION_FAILED')
      })
    })
  })
}
module.exports = { launchGuarded }
