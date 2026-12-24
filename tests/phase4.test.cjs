const { test } = require('node:test')
const assert = require('node:assert/strict')
const { importRules, routing, targets } = require('../electron/routing.cjs')
const { createVpn } = require('../electron/vpn.cjs')
const { parseSubscription } = require('../electron/subscription-parser.cjs')

test('rules stay private and outbound routing uses only generated destinations', () => {
  const rules = []
  const view = parseSubscription([
    'proxies: [{name: One, type: http, server: 127.0.0.1, port: 8888}]',
    'rules:', '  - DOMAIN-SUFFIX,private.test,DIRECT', '  - RULE-SET,remote,Proxy',
    '  - DOMAIN,ads.example,REJECT', '  - IP-CIDR,10.0.0.0/8,策略组,no-resolve',
    '  - MATCH,Other', '  - DOMAIN,late.test,DIRECT'
  ].join('\n'),{},[],rules)
  assert.doesNotMatch(JSON.stringify(view),/private.test|REJECT|GLOBAL/)
  assert.deepEqual(rules,['DOMAIN-SUFFIX,private.test,DIRECT','DOMAIN,ads.example,REJECT',
    'IP-CIDR,10.0.0.0/8,GLOBAL,no-resolve','MATCH,GLOBAL'])
  assert.deepEqual(importRules(['SCRIPT,foo,Proxy','IP-CIDR,0.0.0.0/98,DIRECT','DOMAIN,evil,Proxy,x']),[])
  const plan = routing({node:{key:'first'},rules},'rule',false)
  assert.deepEqual(plan.rules.slice(-4),rules)
  assert.deepEqual(plan['proxy-groups'][0].proxies,['first'])
  assert.deepEqual(importRules(['GEOIP,CN,DIRECT,no-resolve','GEOSITE,cn,DIRECT','GEOSITE,unknown,Proxy']),
    ['GEOIP,CN,DIRECT,no-resolve','GEOSITE,cn,DIRECT'])
  assert.equal(plan.tun.enable,false)
  assert.equal(plan.dns.enable,false)
  assert.throws(()=>routing(null,'invalid',false))
})

// All calls, including TUN and the Windows proxy, go to in-memory substitutes.
function setup({deny=false, fail=false, activeSubscription}={}) {
  const calls = []
  const proxy = {enabled:false, pending:false,
    async enable(){ this.enabled = true }, async disable(){ this.enabled = false }}
  const vpn = createVpn({
    lookup:key=>({node:{key},subscriptionId:key,rules:['MATCH,GLOBAL']}), notify:()=>{}, proxy, activeSubscription,
    launch:async (_directory,_probe,_crash,port,elevated) => {
      calls.push(['launch',port,!!elevated])
      if (deny && elevated) throw Object.assign(Error(),{code:'ELEVATION_CANCELLED'})
      return {
      alive:true, port:1234, pid:-1,
      async connections(){return {}},
      async stop(){calls.push(elevated ? 'stop elevated' : 'stop')}, async check(){},
      async select(entry,mode,tun=false){
        calls.push([entry?.node.key,mode,tun])
        if (fail && tun) throw Error()
      },
      async delays(entries,fn,signal,url,unified){calls.push([url,unified])}
      }
    }
  })
  return {calls,vpn}
}

test('TUN requires a guarded launch and is mutually exclusive with system proxy',async () => {
  const {calls,vpn} = setup()
  assert.ok((await vpn.command('tun',true)).error)
  await vpn.command('select','A')
  assert.equal(vpn.state().tun,false)
  await vpn.command('start')
  await vpn.command('enable')
  assert.ok((await vpn.command('tun',true)).error)
  await vpn.command('disable')
  assert.equal((await vpn.command('tun',true)).state.tun,true)
  assert.ok((await vpn.command('enable')).error)
  await vpn.command('mode','rule')
  await vpn.command('select','B')
  assert.deepEqual(calls.at(-1),['B','rule',true])
  await vpn.shutdown()
  assert.deepEqual(calls.slice(-2),[['B','rule',false],'stop elevated'])
  assert.equal(calls.filter(c=>c[0]==='launch' && c[2]).length,1)
  assert.equal(vpn.state().tun,false)
})

test('TUN guard denial and listener failure do not report enabled',async () => {
  for (const flag of ['deny','fail']) {
    const {vpn,calls} = setup({[flag]:true})
    await vpn.command('select','A')
    await vpn.command('start')
    const result = await vpn.command('tun',true)
    assert.ok(result.error)
    assert.equal(result.state.tun,false)
    assert.equal(result.state.current.key,'A')
    assert.equal(result.state.system,false)
    assert.equal(result.state.running,true)
    assert.deepEqual(calls.at(-2),['launch',1234,false])
    assert.ok(calls.some(c=>c[0]==='launch' && c[2]))
    if (flag==='fail') assert.ok(calls.includes('stop elevated'))
    if (flag==='deny') assert.match(result.error,/已取消管理员授权/)
    await vpn.shutdown()
  }
})

test('direct without a subscription, explicit TUN off and allowlisted latency options', async () => {
  const {calls,vpn} = setup()
  await vpn.command('mode','direct')
  assert.equal(vpn.state().running,false)
  await vpn.command('start')
  assert.equal((await vpn.command('tun',true)).state.tun,true)
  assert.ok((await vpn.command('mode','rule')).error)
  assert.equal((await vpn.command('tun',false)).state.tun,false)
  await vpn.command('delay',{keys:['A'], target:'https', unified:false})
  assert.ok(calls.some(c=>c[0]===targets.https && c[1]===false))
  assert.ok((await vpn.command('delay',{keys:['A'],target:'file:///unknown'})).error)
  await vpn.shutdown()
})
test('cancelling UAC from idle leaves the selected node with no active listener',async () => {
  const {vpn,calls} = setup({deny:true})
  await vpn.command('select','A')
  const result = await vpn.command('tun',true)
  assert.match(result.error,/取消管理员授权/)
  assert.equal(result.state.running,false)
  assert.equal(result.state.current.key,'A')
  assert.deepEqual(calls,[['launch',0,true]])
  await vpn.shutdown()
})

test('subscription changes scope node selection and clear stale nodes without rerouting',async () => {
  let current = 'A'
  const {vpn,calls} = setup({activeSubscription:()=>current})
  await vpn.command('select','A')
  current = 'B'
  vpn.syncSubscription()
  assert.equal(vpn.state().current,undefined)
  assert.ok((await vpn.command('select','A')).error)
  assert.ok((await vpn.command('delay',['A'])).error)
  await vpn.command('select','B')
  await vpn.command('start')
  const length = calls.length
  current = 'A'
  vpn.syncSubscription()
  assert.equal(calls.length,length)
  assert.equal(vpn.state().current.key,'B')
  await vpn.command('stop')
  assert.equal(vpn.state().current,undefined)
  await vpn.shutdown()
})
