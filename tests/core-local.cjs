const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { launchCore } = require('../electron/mihomo.cjs')
const { createVpn } = require('../electron/vpn.cjs')

async function main() {
  fs.mkdirSync('test-results', {recursive:true})
  const home = fs.mkdtempSync(path.resolve('test-results/core-'))
  const servers = []
  let probes = 0
  let failing = ''
  const host = '127.0.0.1'
  let core, probe
  try {
    const entries = []
    for (const name of ['first','second']) {
      const server = http.createServer((req,res) => {
        if (name === failing || failing === 'all') return req.socket.destroy()
        if (req.method === 'HEAD') res.writeHead(204)
        res.end(name)
      })
      server.on('connect', (req, socket) => {
        if (name === failing || failing === 'all') return socket.destroy()
        // Terminate the CONNECT tunnel here without opening another socket.
        socket.on('error', () => {})
        socket.write('HTTP/1.1 200 Connection established\r\n\r\n')
        socket.on('data', data => {
          if (data.toString().startsWith('HEAD')) {
            probes++
            socket.setTimeout(4000, () => socket.destroy())
            socket.write('HTTP/1.1 204 No Content\r\nConnection: keep-alive\r\n\r\n')
            return
          }
          if (data.toString().startsWith('GET /hold')) {
            socket.setTimeout(6000, () => socket.destroy())
            socket.write('HTTP/1.1 200 OK\r\nContent-Length: 50000\r\n\r\n' + 'a'.repeat(8192))
            return
          }
          const body = data.toString().startsWith('HEAD') ? '' : name
          socket.end('HTTP/1.1 ' + (body ? '200 OK' : '204 No Content') +
            '\r\nConnection: close\r\nContent-Length: ' + body.length + '\r\n\r\n' + body)
        })
      })
      servers.push(server)
      server.listen(0, host)
      await once(server, 'listening')
      entries.push({ node: { key:name }, config: { type:'http', server:host, port:server.address().port } })
    }
    // The mock HTTP proxies answer directly and never forward any traffic.
    const url = 'http://127.0.0.1:1/generate_204'
    // Only loopback listeners and a simulated proxy holder. Never touch WinINet.
    const mock = { enabled:false, pending:false,
      async enable(){ this.enabled = true }, async disable(){ this.enabled = false } }
    const makeVpn = () => createVpn({directory:home,proxy:mock,notify:()=>{},lookup:()=>entries[0]})
    const setup = makeVpn()
    await setup.command('mode','direct')
    await setup.initializePort()
    const first = setup.state().preferredPort
    assert.ok(first > 0 && first <= 65535)
    assert.equal(setup.state().running, false)
    assert.equal(makeVpn().state().preferredPort,first)
    const occupied = http.createServer().listen(first,host)
    await once(occupied,'listening')
    try {
      assert.match((await setup.command('start')).error,/已占用/)
      assert.equal(setup.state().preferredPort, first)
      assert.equal(setup.state().running, false)
    } finally { await new Promise(resolve=>occupied.close(resolve)) }
    assert.equal((await setup.command('start')).state.port,first)
    await setup.command('stop')
    for (const port of [-1,1.2,65536,'1234',null]) assert.ok((await setup.command('port',port)).error)
    const candidate = http.createServer().listen(0,host)
    await once(candidate,'listening')
    const requested = candidate.address().port
    assert.match((await setup.command('port',requested)).error,/已占用/)
    await new Promise(resolve=>candidate.close(resolve))
    assert.equal((await setup.command('port',requested)).state.preferredPort,requested)
    await setup.shutdown()
    const vpn = makeVpn()
    try {
      assert.equal(vpn.state().preferredPort,requested)
      await vpn.command('select','first')
      const enabled = await vpn.command('enable')
      assert.equal(enabled.error,undefined)
      assert.equal(enabled.state.port,requested)
      assert.equal(enabled.state.system,true)
      const restarted = await vpn.command('restart')
      assert.equal(restarted.error,undefined)
      assert.equal(restarted.state.system,true)
      assert.equal(restarted.state.port,requested)
      assert.equal(restarted.state.current.key,enabled.state.current.key)
      assert.equal((await vpn.command('port',0)).state.port,requested)
      assert.equal(vpn.state().preferredPort,0)
      assert.equal((await vpn.command('disable')).state.port,0)
      const auto = makeVpn()
      await auto.initializePort()
      assert.equal(auto.state().preferredPort,0)
    } finally { await vpn.shutdown() }
    console.log('Fixed port conflict, persistence, actual listener and automatic allocation OK')
    core = await launchCore(home)
    const request = () => new Promise((resolve,reject) => {
      http.get({host, port:core.port, path:url, agent:false, headers:{Host:'127.0.0.1:1'},
        signal: AbortSignal.timeout(4000)}, res => {
        let body = ''
        res.on('data', data => { body += data })
        res.on('end', () => resolve(body || 'status ' + res.statusCode))
      }).on('error',reject)
    })
    for (const entry of entries) {
      await core.select(entry)
      await core.check(entry)
      assert.equal(await request(), entry.node.key)
    }
    console.log('Loopback proxy switched A -> B')
    // The destination server answers "first", whereas the selected proxy answers "second".
    const directURL = 'http://127.0.0.1:' + servers[0].address().port + '/local'
    const fetchLocal = target => new Promise((resolve,reject)=>{
      http.get({host,port:core.port,path:target,headers:{Host:new URL(target).host},agent:false,
        signal:AbortSignal.timeout(3000)},res=>{
        let value = ''
        res.on('data',part=>{value+=part})
        res.on('end',()=>resolve(value))
      }).on('error',reject)
    })
    assert.equal(await fetchLocal(directURL),'second')
    await core.select(entries[1],'rule')
    assert.equal(await fetchLocal(directURL),'first')
    await core.select(null,'direct')
    assert.equal(await fetchLocal(directURL),'first')
    await core.select(entries[1],'global')
    assert.equal(await fetchLocal(directURL),'second')
    console.log('Global, LAN rule, direct, global verified over loopback')
    for (const all of [false, true]) {
      const held = http.get({host, port:core.port, path:'http://127.0.0.1:1/hold', agent:false,
        headers:{ Host:'127.0.0.1:1' }, signal:AbortSignal.timeout(5500)})
      const [res] = await once(held,'response')
      res.on('error', () => {})
      res.resume()
      await new Promise(resolve => setTimeout(resolve,1200))
      const traffic = await core.connections()
      assert.ok(traffic.uploadTotal > 0 && traffic.downloadTotal > 0)
      if (all) assert.ok(traffic.memory > 0)
      const row = traffic.connections.find(c=>c.metadata.destinationPort == 1 && c.download > 0)
      assert.ok(row)
      const closed = new Promise(resolve => res.once('close',resolve))
      await core.disconnect(all ? 'all' : row.id)
      await closed
      assert.ok(!(await core.connections()).connections?.some(c=>c.id===row.id))
    }
    console.log('Loopback traffic, single and all disconnect OK')
    await assert.rejects(core.select({ node:{key:'invalid'}, config:{ type:'invalid' } }))
    assert.equal(await request(), 'second')
    probe = await launchCore(home, true)
    assert.equal(probe.port, 0)
    const results = {}
    await probe.delays(entries, (key,delay) => { results[key] = delay }, new AbortController().signal, url)
    assert.ok(Number.isFinite(results.first) && Number.isFinite(results.second), JSON.stringify(results))
    assert.equal(probes,4)
    await probe.delays(entries, ()=>{}, new AbortController().signal, url, false)
    assert.equal(probes,6)
    console.log('Two unified requests vs one initial request per node verified')
    assert.equal(await request(), 'second')
    console.log('Isolated loopback latency and failed switch rollback OK', results)
    // Never use an external health endpoint in this fixture.
    require('../electron/routing.cjs').targets.fixture = url
    const strategy = {node:{key:'auto'}, subscriptionId:'auto', members:entries,
      strategy:{interval:180,currentInterval:5,tolerance:500,target:'fixture'}}
    failing = 'first'
    await core.select(strategy)
    await core.check(strategy)
    async function expectChoice(name) {
      let current
      for (let i=0; i<45; i++) {
        await new Promise(resolve=>setTimeout(resolve,250))
        current = await core.automaticChoice()
        if (current?.key === name && current.alive && current.checkedAt) {
          assert.equal(await request(), name)
          return
        }
      }
      assert.fail('Automatic selection expected ' + name + ', got ' + JSON.stringify(current))
    }
    await expectChoice('second')
    const history = await core.automaticDelays()
    assert.equal(history.first,null)
    assert.ok(history.second > 0)
    const detected = {}
    await core.testLoaded(entries,(key,ms)=>detected[key]=ms,new AbortController().signal,url)
    assert.equal(detected.first,null)
    assert.ok(detected.second > 0)
    failing = 'second'
    const signal = new AbortController().signal
    await core.testLoaded([entries[1]],(key,ms)=>detected[key]=ms,signal,url)
    assert.equal(detected.second,null)
    await core.refreshAutomatic(signal)
    await expectChoice('first')
    console.log('Failed active node replaced without waiting for the 180s group interval')
    await core.select(strategy,'direct')
    await core.check(strategy)
    await core.select(strategy,'rule')
    await core.check(strategy)
    await core.select({...strategy, members:[]})
    const invalid = {node:{key:'invalid'},config:{type:'invalid'}}
    await core.select(entries[0],'global',false,[invalid,...entries])
    const extra = {}
    await core.testLoaded([entries[1]],(key,ms)=>extra[key]=ms,signal,url)
    assert.equal(extra.second,null)
    failing = ''
    await core.testLoaded([entries[1]],(key,ms)=>extra[key]=ms,signal,url)
    assert.ok(extra.second > 0)
    assert.equal(await request(),'first')
    console.log('Extra test nodes can be measured without changing the routed node')

    // Use the application scheduler and actual controller together. No TUN,
    // system proxy or non-loopback HTTP endpoint is involved.
    failing = 'first'
    const auto = createVpn({proxy:mock, notify(){}, lookup:()=>strategy, activeSubscription:()=>'auto',
      launch:async()=>core})
    try {
      auto.syncSubscription()
      assert.equal((await auto.command('start')).error,undefined)
      async function waitForMember(key) {
        for (let i=0; i<48; i++) {
          const member = auto.state().autoNode
          if (member?.key===key && member.alive && member.checkedAt) {
            assert.equal(await request(),key)
            return
          }
          await new Promise(resolve=>setTimeout(resolve,250))
        }
        assert.fail('Timed out waiting for '+key+': '+JSON.stringify(auto.state().autoNode))
      }
      await waitForMember('second')
      failing = 'second'
      await waitForMember('first')
      console.log('Automatic 5s current-node probe, early group scan and routed failover OK')
      failing = 'all'
      for (let i=0; i<48 && auto.state().autoNode?.alive; i++) {
        await new Promise(resolve=>setTimeout(resolve,250))
      }
      assert.equal(auto.state().autoNode?.alive,false)
      failing = 'first'
      await waitForMember('second')
      console.log('Group recovers from a full outage without manual intervention')
    } finally { await auto.shutdown() }
  } finally {
    await probe?.stop()
    await core?.stop()
    for (const s of servers) { s.close(); s.closeAllConnections() }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
