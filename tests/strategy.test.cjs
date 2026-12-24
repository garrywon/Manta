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

test('strategy thresholds retain previous values and pass high presets through to Mihomo',()=>{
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
