// Exercise the pipe, job and loopback bootstrap without requesting UAC or loading any routes.
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const { createServer } = require('node:net')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { launchGuarded } = require('../electron/tun-guard.cjs')

async function run() {
  const root = fs.mkdtempSync(path.resolve('test-results/guard-'))
  const home = path.join(root,'proxy-core')
  fs.mkdirSync(home)
  const sockets = [createServer(),createServer()]
  let handle
  try {
    for (const server of sockets) {
      server.listen(0,'127.0.0.1')
      await once(server,'listening')
    }
    const [control,port] = sockets.map(s=>s.address().port)
    for (const server of sockets) server.close()
    handle = await launchGuarded(home,control,port,(shell,args,options)=>{
      const file = args.indexOf('-File')+1
      assert.equal(path.basename(args[file]),'tun-guard.ps1')
      args[file] = path.resolve('windows/tun-core.ps1')
      return spawn(shell,args,{...options,stdio:['ignore','ignore','inherit']})
    })
    let data
    for (let i=0;i<60;i++) {
      await sleep(120)
      try {
        const response = await fetch('http://127.0.0.1:'+control+'/configs',{
          headers:{Authorization:'Bearer '+handle.secret}, redirect:'error',signal:AbortSignal.timeout(700)
        })
        if (response.ok) { data = await response.json(); break }
      } catch {}
    }
    assert.ok(data,'Controller unavailable')
    assert.equal(data['mixed-port'],port)
    assert.equal(!!data.tun?.enable,false)
    assert.equal(data['allow-lan'],false)
  } finally {
    for (const server of sockets) if (server.listening) server.close()
    if (handle) {
      const done = once(handle.child,'close',{signal:AbortSignal.timeout(7500)})
      handle.child.kill()
      await done
      assert.throws(()=>process.kill(handle.child.pid,0),{code:'ESRCH'})
    }
    fs.rmSync(root,{force:true,recursive:true})
  }
  console.log('Guard pipe, loopback-only bootstrap and shutdown OK (no elevation, TUN off)')
}
run().catch(error=>{ console.error(error); process.exitCode=1 })
