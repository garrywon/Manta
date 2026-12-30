const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createVpn } = require('../electron/vpn.cjs')
const { parseSubscription } = require('../electron/subscription-parser.cjs')

function fixture(options = {}) {
  const events = []
  const callbacks = {}
  const proxy = {
    enabled:false, pending:false,
    async enable(instance, lost) { this.enabled = true; callbacks.lost = lost; events.push('enable') },
    async disable() { if (this.enabled) events.push('restore'); this.enabled = false }
  }
  const vpn = createVpn({
    lookup: key => key === 'missing' ? null : { node:{key,name:'test'}, config:{password:'private'} },
    notify: data => events.push(data),
    proxy,
    launch: async (home, probe, crash) => {
      if (!probe) callbacks.crash = crash
      return {
        port: probe ? 0 : 10001, alive:true,
        async connections() { return {connections:[]} },
        async stop() { events.push(probe ? 'probe-end' : 'stop') },
        async check() { events.push('check') },
        async select(entry) { if (entry.node.key === 'invalid') throw Error('private') },
        async delays(entries, progress, signal) {
          if (callbacks.probe) return callbacks.probe(entries, progress, signal)
          for (const entry of entries) progress(entry.node.key, 45)
        }
      }
    },
    ...options
  })
  return { vpn, events, callbacks, proxy }
}

function noSelection() {
  const entries = ['other','expired','timeout','ok','later'].map(key => ({
    node:{key,name:key}, subscriptionId:key==='other'?'B':'A', eligible:key!=='expired'
  }))
  const remembered = []
  const instance = fixture({
    activeSubscription: () => 'A',
    pool: () => entries,
    lookup: key => entries.find(entry => entry.node.key===key),
    memory: { get: () => undefined, remember: entry => remembered.push(entry.node.key) }
  })
  return { ...instance, remembered, entries }
}

test('startup selects and remembers the first responsive node in the active subscription', async () => {
  for (const kind of ['enable','tun','start']) {
    const {vpn,events,callbacks,remembered} = noSelection()
    callbacks.probe = (candidates, report, signal) => {
      assert.equal(vpn.state().picking,true)
      assert.equal(vpn.state().running,false)
      assert.deepEqual(candidates.map(e=>e.node.key),['timeout','ok','later'])
      report('timeout',null)
      report('ok',42)
      assert.equal(signal.aborted,true)
      report('later',10)
    }
    const {state,error} = await vpn.command(kind,true)
    assert.equal(error,undefined)
    assert.equal(state.current.key,'ok')
    assert.equal(state.system,kind==='enable')
    assert.equal(state.tun,kind==='tun')
    assert.ok(state.running && !state.picking)
    assert.equal(events.find(e=>typeof e==='string'),'probe-end')
    await vpn.command('stop')
    assert.equal((await vpn.command(kind,true)).error,undefined)
    assert.equal(events.filter(e=>e==='probe-end').length,1)
    assert.deepEqual(remembered,['ok'])
    await vpn.shutdown()
  }
})

test('failed checks or a removed winner leave the proxy and selection untouched', async () => {
  for (const removed of [false,true]) {
    const {vpn,events,callbacks,remembered,entries} = noSelection()
    callbacks.probe = (candidates, report) => {
      for (const entry of candidates) report(entry.node.key,removed ? 50 : null)
      if (removed) entries.length=0
    }
    const {state,error} = await vpn.command('enable')
    assert.match(error,removed ? /订阅已变更/ : /未检测到可连接/)
    assert.ok(!state.current && !state.picking && !state.running && !state.system)
    assert.deepEqual(remembered,[])
    assert.deepEqual(events.filter(e=>typeof e==='string'),['probe-end'])
    await vpn.shutdown()
  }
})

test('restart releases the previous PID, keeps the selected node and mode, and never starts an idle core',async()=>{
  const {vpn,events,proxy} = fixture()
  assert.ok((await vpn.command('restart')).error)
  assert.equal(vpn.state().running,false)
  await vpn.command('select','A')
  await vpn.command('mode','rule')
  await vpn.command('enable')
  const {state,error} = await vpn.command('restart')
  assert.equal(error,undefined)
  assert.ok(state.running && state.system)
  assert.equal(state.mode,'rule')
  assert.equal(state.current.key,'A')
  assert.deepEqual(events.filter(e=>typeof e==='string'),['check','enable','restore','stop','check','enable'])
  proxy.disable = async()=>{ proxy.enabled=false; return 3 }
  assert.match((await vpn.command('restart')).error,/已取消重启/)
  assert.equal(vpn.state().system,false)
  assert.equal(events.filter(e=>e==='enable').length,2)
  await vpn.shutdown()
})

test('TUN authorization initializes once and clearing stops TUN and requires setup again', async () => {
  let ready = false, installed = 0, removed = 0
  const events = []
  const tunHelper = {
    get ready() { return ready },
    async install() { installed++; ready = true },
    async remove() { removed++; ready = false }
  }
  const vpn = createVpn({
    proxy: { enabled:false, pending:false, async disable() {} },
    lookup: key => ({ node:{ key }, subscriptionId:key }),
    notify: () => {}, tunHelper,
    launch: async (_, probe, crash, port, elevated) => {
      events.push(elevated ? 'launch elevated' : 'launch')
      return { alive:true, port:12345, async check() {}, async select() {},
        async connections() { return {} }, async stop() { events.push('stop') } }
    }
  })
  await vpn.command('select', 'A')
  assert.equal(vpn.state().tunReady, false)
  assert.match((await vpn.command('tun', true)).error, /未初始化/)
  assert.equal(installed, 0)
  const init = await vpn.command('tun-init')
  assert.equal(init.error, undefined)
  assert.equal(init.state.tunReady, true)
  assert.equal(installed, 1)
  await vpn.command('tun-init')
  assert.equal(installed, 1)
  const on = await vpn.command('tun', true)
  assert.equal(on.error, undefined)
  assert.equal(on.state.tun, true)
  const cleared = await vpn.command('tun-clear')
  assert.equal(cleared.error, undefined)
  assert.equal(cleared.state.tun, false)
  assert.equal(cleared.state.tunReady, false)
  assert.equal(cleared.state.running, false)
  assert.equal(removed, 1)
  assert.deepEqual(events, ['launch elevated', 'stop'])
  await vpn.command('tun-init')
  assert.equal(installed, 2)
  await vpn.shutdown()
})

test('TUN authorization failure and cancellation keep TUN uninitialized', async () => {
  for (const code of ['ELEVATION_CANCELLED', 'TUN_SETUP_FAILED']) {
    let ready = false
    const tunHelper = {
      get ready() { return ready },
      async install() { throw Object.assign(Error('setup'), { code }) },
      async remove() {}
    }
    const vpn = createVpn({ proxy:{ enabled:false, async disable() {} }, lookup:key => ({ node:{ key } }),
      notify:() => {}, tunHelper, launch: async () => { throw Error('must not launch') } })
    const result = await vpn.command('tun-init')
    assert.equal(result.state.tunReady, false)
    assert.match(result.error, code === 'ELEVATION_CANCELLED' ? /已取消管理员授权/ : /无法初始化/)
    await vpn.shutdown()
  }
})

test('TUN restart uses an elevated mock and cancels cleanly if authorization is denied',async()=>{
  const flags = []
  const vpn = createVpn({proxy:{async disable(){}},lookup:key=>({node:{key}}),notify:()=>{},
    launch:async (_,probe,crash,port,elevated)=>{
      flags.push(elevated)
      if(flags.length===3) throw Object.assign(Error(),{code:'ELEVATION_CANCELLED'})
      return {alive:true,port:12345,async check(){},async select(){},async connections(){return {}},async stop(){}}
    }})
  await vpn.command('select','B')
  assert.equal((await vpn.command('tun',true)).state.tun,true)
  assert.equal((await vpn.command('restart')).state.tun,true)
  const result = await vpn.command('restart')
  assert.match(result.error,/已取消/)
  assert.ok(!result.state.tun && !result.state.running)
  assert.deepEqual(flags,[true,true,true])
  await vpn.shutdown()
})

test('one switch prepares the selected node first and restores before stopping', async () => {
  const {vpn,events} = fixture()
  await vpn.command('select','A')
  assert.equal(vpn.state().running,false)
  assert.equal((await vpn.command('enable')).state.system,true)
  assert.equal((await vpn.command('disable')).state.running,false)
  assert.equal(vpn.state().current.key,'A')
  assert.deepEqual(events.filter(e=>typeof e==='string'),['check','enable','restore','stop'])
  await vpn.shutdown()
})

test('quit releases Windows before waiting for a slow probe, then stops the listener',async()=>{
  const {vpn,proxy,callbacks,events} = fixture()
  await vpn.command('select','A')
  await vpn.command('enable')
  let finish, started
  const running = new Promise(resolve=>{ started=resolve })
  callbacks.probe = ()=>new Promise(resolve=>{ finish=resolve; started() })
  const probe = vpn.command('delay',['B'])
  await running
  const quit = vpn.shutdown()
  assert.equal(proxy.enabled,false)
  assert.ok(!events.includes('stop'))
  finish()
  await Promise.all([probe,quit])
  assert.equal(vpn.state().running,false)
  assert.ok(events.indexOf('restore')<events.indexOf('stop'))
})

test('quit waits for a pending enable and retries a failed release after stopping the listener',async()=>{
  const {vpn,proxy,events} = fixture()
  let finish, started
  const enabling = new Promise(resolve=>{ started=resolve })
  proxy.enable = async()=>{
    await new Promise(resolve=>{ finish=resolve; started() })
    proxy.enabled=true
  }
  proxy.disable = async()=>{
    assert.equal(proxy.enabled,true)
    proxy.enabled=false
    proxy.pending=true
    throw Error('interrupted')
  }
  proxy.recover = async options=>{
    assert.deepEqual(options,{automatic:true})
    assert.ok(events.includes('stop'))
    proxy.pending=false
  }
  await vpn.command('select','A')
  const enable = vpn.command('enable')
  await enabling
  const quit = vpn.shutdown()
  finish()
  await Promise.all([enable,quit])
  assert.equal(vpn.state().pending,false)
  assert.equal(vpn.state().system,false)
  assert.equal(vpn.state().running,false)
})

test('quit turns off an active TUN session',async()=>{
  const {vpn,events} = fixture()
  await vpn.command('select','A')
  assert.equal((await vpn.command('tun',true)).state.tun,true)
  await vpn.shutdown()
  assert.equal(vpn.state().tun,false)
  assert.equal(vpn.state().running,false)
  assert.ok(events.includes('stop'))
})

test('one-click activation cleans up on a failed proxy takeover',async()=>{
  const {vpn,proxy,events} = fixture()
  proxy.enable = async () => { throw Error('denied') }
  await vpn.command('select','A')
  const result = await vpn.command('enable')
  assert.ok(result.error)
  assert.equal(result.state.running,false)
  assert.equal(result.state.system,false)
  assert.ok(events.includes('stop'))
  await vpn.shutdown()
})

test('system settings are untouched until enable, and restored before the listener stops', async () => {
  const { vpn, events } = fixture()
  assert.ok((await vpn.command('enable')).error)
  assert.ok((await vpn.command('select', 'missing')).error)
  await vpn.command('select', 'A')
  assert.equal(vpn.state().running,false)
  await vpn.command('start')
  await vpn.command('delay', ['B'])
  assert.equal(vpn.state().current.key, 'A')
  assert.equal(vpn.state().system, false)
  assert.ok(events.some(data => data.key === 'B' && data.ms === 45))
  assert.ok(!events.includes('enable'))
  await vpn.command('enable')
  assert.equal(vpn.state().system, true)
  assert.ok((await vpn.command('select','invalid')).error)
  assert.equal(vpn.state().current.key, 'A')
  await vpn.command('select', 'B')
  await vpn.shutdown()
  assert.deepEqual(events.filter(x => typeof x === 'string'), ['probe-end','check','enable','restore','stop'])
  assert.doesNotMatch(JSON.stringify(events), /private/)
})

test('core crash releases proxy and external settings are left alone', async () => {
  const { vpn, callbacks, events, proxy } = fixture()
  await vpn.command('select', 'A')
  await vpn.command('start')
  await vpn.command('enable')
  await callbacks.crash()
  assert.equal(vpn.state().system, false)
  assert.equal(vpn.state().running, false)
  assert.ok(events.includes('restore'))
  await vpn.command('select', 'B')
  await vpn.command('start')
  await vpn.command('enable')
  proxy.enabled = false
  callbacks.lost(3)
  assert.match(events.at(-1).error, /保留外部设置/)
  await vpn.shutdown()
  assert.equal(events.filter(s => s === 'restore').length, 1)
})

test('renderer only gets node summaries, core only gets allowlisted transport options', () => {
  const privateNodes = []
  const data = parseSubscription([
    'tun: {enable: true}', 'mixed-port: 1122', 'post-up: unsafe',
    'proxies:', '  - {name: demo, type: trojan, port: 443, server: example.org, password: private, dialer-proxy: unsafe, interface-name: unsafe, certificate: unsafe, skip-cert-verify: false}',
    '  - {name: fake, type: direct, port: 22, server: example.org}'
  ].join('\n'), {}, privateNodes)
  assert.doesNotMatch(JSON.stringify(data), /private|unsafe/)
  assert.equal(privateNodes[0].password, 'private')
  assert.equal(privateNodes[0]['skip-cert-verify'], false)
  assert.doesNotMatch(JSON.stringify(privateNodes), /unsafe|mixed-port|tun/)
  assert.equal(privateNodes[1], null)
  const links = []
  parseSubscription(Buffer.from('vless://private@example.org:443?security=tls&type=ws&path=%2Fchat&sni=demo.example#test').toString('base64'), {}, links)
  assert.equal(links[0].uuid,'private')
  assert.equal(links[0].tls,true)
  assert.equal(links[0]['ws-opts'].path,'/chat')
})
