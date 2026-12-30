const {test} = require('node:test')
const assert = require('node:assert/strict')
const {defaults,aggregate,validStrategy,toleranceOptions} = require('../electron/strategy.mjs')
const {createSubscriptions} = require('../electron/subscriptions.cjs')
const {createVpn} = require('../electron/vpn.cjs')
const {routing} = require('../electron/routing.cjs')

test('strategy checks the full pool across pages without selecting or starting a listener', async()=>{
  const pool = Array.from({length:131},(_,i)=>({node:{key:'node'+i}}))
  const results = {}, batches = []
  const vpn = createVpn({proxy:{},pool:()=>pool,notify:data=>Object.assign(results,data.samples),
    launch:async (_,probe)=>{
      assert.ok(probe)
      return {alive:true,async stop(){},async delays(entries,progress){
        batches.push(entries.length)
        for(const {node} of entries) progress(node.key,node.key==='node1'?null:31)
      }}
    }})
  const result = await vpn.command('delay',{scope:'strategy',target:'http'})
  assert.equal(result.error,undefined)
  assert.equal(result.state.running,false)
  assert.equal(result.state.current,undefined)
  assert.deepEqual(batches,[60,60,11])
  assert.equal(Object.keys(results).length,131)
  assert.equal(results.node1,null)
  assert.equal(results.node130,31)
})

test('mock TUN checks only the loaded group with no new listener or config reload',async t=>{
  const group = {node:{key:'auto'},subscriptionId:'auto',strategy:defaults,members:[{node:{key:'jp'}}]}
  const events = [], launches = [], selections = []
  const vpn = createVpn({proxy:{enabled:false,async disable(){}},notify:e=>events.push(e),
    lookup:()=>group,activeSubscription:()=>'auto',
    launch:async (_,probe)=>{
      launches.push(probe)
      return {alive:true,port:1234,async select(entry){selections.push(entry.node.key)},async check(){},
        async stop(){},async connections(){return {}},
        async testLoaded(entries,progress){for(const {node} of entries) progress(node.key,42)}}
    }})
  t.after(()=>vpn.shutdown())
  vpn.syncSubscription()
  assert.equal((await vpn.command('tun',true)).state.tun,true)
  const request = {scope:'strategy',target:'http'}
  assert.equal((await vpn.command('delay',request)).error,undefined)
  assert.deepEqual(events.find(e=>e.samples).samples,{jp:42})
  assert.match((await vpn.command('delay',{...request,target:'https'})).error,/TUN/)
  assert.deepEqual(launches,[false])
  assert.deepEqual(selections,['auto'])
})

test('TUN page and individual measurements follow the new subscription without changing the live group',async t=>{
  const entry = key=>({node:{key},eligible:true,subscriptionId:key[0]})
  const entries = [entry('a1'),entry('b1'),entry('b2')]
  const group = {node:{key:'auto'},subscriptionId:'auto',strategy:defaults,members:entries.slice(0,1)}
  let active = 'auto'
  const calls = [], samples = []
  const vpn = createVpn({proxy:{async disable(){}},notify:data=>{if (data.key) samples.push(data.key)},
    lookup:key=>key==='auto'?group:entries.find(e=>e.node.key===key),activeSubscription:()=>active,
    testPool:()=>entries,launch:async (_,probe)=>{
      assert.equal(probe,false)
      return {alive:true,async check(){},async stop(){},async connections(){return {}},
        async select(route,mode,tun,tests){if (tun) calls.push([route.node.key,tests.length])},
        async testLoaded(members,progress){for (const {node} of members) progress(node.key,42)}}
    }})
  t.after(()=>vpn.shutdown())
  vpn.syncSubscription()
  assert.equal((await vpn.command('tun',true)).state.tun,true)
  active = 'b'
  vpn.syncSubscription()
  assert.equal((await vpn.command('delay',{keys:['b1','b2'],target:'http'})).error,undefined)
  assert.equal((await vpn.command('delay',['b2'])).error,undefined)
  assert.ok((await vpn.command('delay',['a1'])).error)
  assert.deepEqual(samples,['b1','b2','b2'])
  assert.deepEqual(calls,[['auto',3]])
  assert.equal(vpn.state().current.key,'auto')
})

test('active node failure triggers an immediate group scan, retries an outage and stops on manual selection',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:100000})
  const members = ['a','b'].map(key=>({node:{key},eligible:true}))
  const group = {node:{key:'auto'},subscriptionId:'auto',members,strategy:{...defaults,currentInterval:10}}
  let current = {key:'a',alive:true,checkedAt:Date.now()}
  const scans = [], checks = []
  const vpn = createVpn({proxy:{async disable(){}},notify(){},activeSubscription:()=>'auto',
    lookup:key=>key==='auto'?group:members[1],launch:async()=>({
      alive:true, async select(){},async stop(){},async connections(){return {}},
      async automaticChoice(){return current},async automaticDelays(){return {}},
      async testLoaded(entries,progress){
        checks.push(entries.map(e=>e.node.key))
        progress('a',null)
      },
      async refreshAutomatic(){
        scans.push(Date.now())
        current = {key:scans.length===1?'a':'b',alive:scans.length>1,checkedAt:Date.now()}
      }
    })})
  t.after(()=>vpn.shutdown())
  const tick = async ms=>{t.mock.timers.tick(ms); await new Promise(setImmediate)}
  vpn.syncSubscription()
  await vpn.command('start')
  await tick(9000)
  assert.equal(checks.length,0)
  await tick(1000)
  assert.deepEqual(checks,[['a']])
  assert.deepEqual(scans,[110000])
  await tick(1000)
  assert.deepEqual(scans,[110000])
  await tick(9000)
  await tick(1000)
  assert.deepEqual(scans,[110000,120000])
  assert.equal(vpn.state().autoNode.key,'b')
  await vpn.command('select','b')
  await tick(30000)
  assert.equal(checks.length,1)
  assert.equal(scans.length,2)
})

test('short current-node intervals continue between lightweight traffic polls',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:100000})
  const member = {node:{key:'a'},eligible:true}
  const group = {node:{key:'auto'},subscriptionId:'auto',members:[member],strategy:{...defaults,currentInterval:2}}
  const current = {key:'a',alive:true,checkedAt:Date.now()}
  let polls = 0, checks = 0
  const vpn = createVpn({proxy:{async disable(){}},notify(){},activeSubscription:()=>'auto',
    lightweight:()=>true,lookup:()=>group,launch:async()=>({
      alive:true, async select(){}, async stop(){}, async connections(){polls++;return {}},
      async automaticChoice(){return current},async automaticDelays(){return {}},
      async testLoaded(entries,progress){checks++;progress('a',12)}
    })})
  t.after(()=>vpn.shutdown())
  vpn.syncSubscription()
  await vpn.command('start')
  await new Promise(setImmediate)
  for (let i=1;i<=4;i++) {
    t.mock.timers.tick(1000)
    await new Promise(setImmediate)
    assert.equal(checks,Math.floor(i/2))
  }
  assert.equal(polls,1)
})

test('strategy thresholds retain previous values and pass high presets through to Mihomo',()=>{
  for (const currentInterval of [1,2,3]) assert.ok(validStrategy({...defaults,currentInterval}))
  for (const currentInterval of [0,-1,4,5.5,999999,'10']) assert.ok(!validStrategy({...defaults,currentInterval}))
  for (const tolerance of [0,10,30,50,100,200,500,1000,1500,3000,5000]) {
    const strategy = {...defaults,tolerance}
    assert.ok(toleranceOptions.includes(tolerance) && validStrategy(strategy))
    const group = {node:{key:'auto'},members:[{node:{key:'a'}}],strategy}
    assert.equal(routing(group,'global',false)['proxy-groups'][1].tolerance,tolerance)
  }
  assert.ok(!validStrategy({...defaults,tolerance:5001}))
})

test('fixed region applies across feeds and excludes unusable, expired and depleted nodes',()=>{
  const plan = (id, usage={})=>({id, name:id, usage, nodes:[
    {name:'日本 01', key:id+'1'}, {name:'新加坡',key:id+'2'}, {name:'日本',key:null}
  ]})
  const feeds = [plan('a'),plan('b'),plan('gone',{expiresAt:10}),plan('empty',{used:5,total:5})]
  assert.deepEqual(aggregate(feeds,'jp',100).map(n=>n.key),['a1','b1'])
  assert.deepEqual(aggregate(feeds,'jp',100,['a']).map(n=>n.key),['b1'])
  for (const excludedSubscriptions of [['a','a'], [''], [null], 'a', null]) {
    assert.ok(!validStrategy({...defaults,excludedSubscriptions}))
  }
  assert.equal(aggregate(feeds,'',100).length,4)
  assert.equal(aggregate(feeds,'us',100).length,0)
  assert.deepEqual(aggregate(feeds,['jp','sg'],100).map(n=>n.key),['a1','a2','b1','b2'])
  assert.deepEqual(aggregate(feeds,['us','sg'],100).map(n=>n.key),['a2','b2'])
  for (const region of [['jp','jp'],['jp',null],[''],[1],{},null]) {
    assert.ok(!validStrategy({...defaults,region}))
  }
  for (const invalid of [{interval:1},{region:'*'},{target:'http://example.org'},{tolerance:-1}]) {
    assert.ok(!validStrategy({...defaults,...invalid}))
  }
})

test('automatic opt-outs survive refresh and restart, apply to probes, and allow new subscriptions',async t=>{
  const fs = require('node:fs/promises')
  const dir = await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(),'manta-opt-out-'))
  t.after(()=>fs.rm(dir,{force:true,recursive:true}))
  const storage = {encryptStringAsync:async s=>Buffer.from(s), decryptStringAsync:async b=>({result:b.toString()})}
  let revision = 0
  const fetch = async ()=>({body:'proxies: [{name: 东京'+(++revision)+', type: http, server: 127.0.0.1, port: 1234}]'})
  const open = ()=>createSubscriptions(dir,storage,fetch)
  const store = open()
  const add = async path=>(await store('import',{url:'https://test.example/'+path})).item.id
  const a = await add('a'), b = await add('b')
  assert.equal(store.lookup('auto').members.length,2)
  assert.ok((await store('strategy',{...defaults,excludedSubscriptions:[a,b]})).error)
  assert.equal((await store('strategy',{...defaults,excludedSubscriptions:[a]})).activeId,'auto')
  await store('refresh',a)
  const c = await add('c')
  const reopened = open()
  assert.deepEqual((await reopened('list')).strategy.excludedSubscriptions,[a])
  assert.deepEqual(reopened.lookup('auto').members.map(e=>e.subscriptionId),[c,b])
  assert.equal(reopened.pool().length,3)
  const tested = []
  const vpn = createVpn({proxy:{},notify:()=>{},pool:reopened.pool,getStrategy:reopened.strategy,
    launch:async()=>({alive:true,async stop(){},async delays(entries){tested.push(entries.map(e=>e.subscriptionId))}})})
  for (const options of [{},{excludedSubscriptions:[b]}]) {
    assert.equal((await vpn.command('delay',{scope:'strategy',target:'http',...options})).error,undefined)
  }
  assert.deepEqual(tested,[[c,b],[c,a]])
  await reopened('remove',a)
  assert.deepEqual(reopened.strategy().excludedSubscriptions,[])
})

test('automatic subscription survives restart, updates the pool, and never selects another region on removal',async t=>{
  const fs = require('node:fs/promises')
  const dir = await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(),'manta-strategy-'))
  t.after(()=>fs.rm(dir,{force:true,recursive:true}))
  const storage = {encryptStringAsync:async s=>Buffer.from(s), decryptStringAsync:async b=>({result:b.toString()})}
  const fetch = async url=>({body:'proxies: [{name: '+(url.pathname==='/jp'?'东京':'美国')+', type: http, server: 127.0.0.1, port: 1234}]'})
  const store = createSubscriptions(dir,storage,fetch)
  const {item} = await store('import',{url:'https://test.example/jp'})
  assert.ok((await store('strategy',{...defaults,region:'sg'})).error)
  await store('strategy',{...defaults,region:'jp'})
  await store('import',{url:'https://test.example/us'})
  const reopened = createSubscriptions(dir,storage,fetch)
  const list = await reopened('list')
  assert.equal(list.activeId,'auto')
  assert.deepEqual(list.strategy.region,['jp'])
  assert.equal(reopened.lookup('auto').members.length,1)
  const calls = []
  const vpn = createVpn({lookup:reopened.lookup,activeSubscription:()=>reopened.active()?.id,notify:()=>{},
    proxy:{enabled:false,async disable(){}},launch:async()=>({
      alive:true, port:1234, async connections(){return {}}, async stop(){},
      async select(entry){calls.push(entry.members.map(m=>m.node.name))}
    })})
  vpn.syncSubscription()
  assert.equal(vpn.state().current.key,'auto')
  assert.equal(vpn.state().running,false)
  assert.equal((await vpn.command('start')).error,undefined)
  assert.deepEqual(calls,[['东京']])
  await reopened('remove',item.id)
  await vpn.reconcile({id:item.id})
  assert.deepEqual(calls,[['东京'],[]])
  assert.equal(vpn.state().candidateCount,0)
  assert.equal(routing(reopened.lookup('auto'),'global',false)['proxy-groups'][0].proxies[0],'REJECT')
  assert.ok(vpn.state().selectionWarning)
  await vpn.shutdown()
})
