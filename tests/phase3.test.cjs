const { test } = require('node:test')
const assert = require('node:assert/strict')
const { monitor, snapshot } = require('../electron/traffic.cjs')
const { vpnMenu } = require('../electron/tray.cjs')
const { subscriptionUpdates } = require('../electron/updates.cjs')

test('rates use actual elapsed time, expire samples and exclude private connection metadata', () => {
  const initial = snapshot({uploadTotal:80}, null, 500)
  const stats = snapshot({uploadTotal:120, downloadTotal:1200, connections:[
    {id:'a',metadata:{destinationIP:'127.0.0.1', process:'C:\\private\\app.exe',processPath:'private',network:'tcp'}}
  ]}, initial, 2500)
  assert.equal(stats.up,20)
  assert.equal(stats.down,600)
  assert.equal(stats.connections[0].host,'127.0.0.1')
  assert.equal(stats.connections[0].process,'app.exe')
  assert.doesNotMatch(JSON.stringify(stats), /private/)
  const reset = snapshot({}, stats, 600500)
  assert.equal(reset.up,0)
  assert.equal(reset.history.length,2)
})

test('controller targets only known live connections and stops polling on shutdown', async () => {
  const calls = []
  let ids = ['a','b']
  const live = monitor({
    async connections(){ return { connections:ids.map(id=>({id})) } },
    async disconnect(id){ calls.push(id); ids=ids.filter(x=>id!=='all' && x!==id) }
  }, () => {})
  await Promise.resolve()
  await assert.rejects(live.close('unknown'))
  await live.close('b')
  assert.equal(live.value.connections.length,1)
  await live.close('all')
  assert.equal(live.value.connections.length,0)
  live.stop()
  await assert.rejects(live.close('all'))
  assert.deepEqual(calls,['b','all'])
})

test('tray reflects the actual node and system state, proxy commands go to a fake handler', () => {
  const actions = []
  const views = [{name:'A',nodes:Array.from({length:25},(_,i)=>({name:'Node&'+i,key:'k'+i}))}]
  const menu = state => vpnMenu(state,views,(kind,key)=>actions.push([kind,key]))
  assert.equal(menu({})[0].enabled,true)
  assert.equal(vpnMenu({},[],()=>{})[0].enabled,false)
  assert.equal(menu({testing:['k0']})[0].enabled,false)
  assert.equal(menu({mode:'direct',running:true})[0].enabled,true)
  assert.equal(menu({mode:'direct',running:true,tun:true})[0].enabled,false)
  const current = {key:'k0',name:'Node&0'}
  assert.equal(menu({current})[0].enabled,true)
  const [toggle,group] = menu({current,running:true})
  assert.equal(group.submenu[0].submenu[0].checked,true)
  assert.equal(group.submenu[0].submenu[0].label,'Node&&0')
  group.submenu[1].submenu[0].click()
  toggle.click()
  menu({current,system:true})[0].click()
  assert.deepEqual(actions,[['select','k24'],['enable',undefined],['disable',undefined]])
  assert.equal(menu({current,pending:true})[0].enabled,false)
})

test('subscription updates are opt-in, respect due times and retry failures after 15 minutes', async () => {
  let now = 3600000
  const views = [{id:'off',hours:0,updatedAt:0},{id:'due',hours:1,updatedAt:0},{id:'later',hours:6,updatedAt:0}]
  const events = []
  let attempts = 0
  const store = async (kind,id) => {
    assert.equal(kind,'refresh')
    assert.equal(id,'due')
    if (++attempts === 1) return {error:'failed'}
    views[1].updatedAt = now
    return {item:views[1]}
  }
  store.busy = () => false
  store.views = () => views
  const updates = subscriptionUpdates(store, e=>events.push(e), ()=>now)
  await Promise.all([updates.tick(),updates.tick()])
  assert.equal(events[0].updating,true)
  assert.equal(events[1].error,'failed')
  now += 899999
  await updates.tick()
  assert.equal(attempts,1)
  now++
  await updates.tick()
  await updates.tick()
  assert.equal(attempts,2)
  assert.equal(events.at(-1).item.id,'due')
  updates.stop()
  now += 3600000
  await updates.tick()
  assert.equal(attempts,2)
})

test('region icons work with adjacent route codes, emojis, aliases and unknown names', async () => {
  const {identify} = await import('../src/regions.mjs')
  const regions = ['香港 01','HK-2','🇯🇵 高速','东京','United States','美国S01 | IEPL | x1.5','台湾S01','自建1']
    .map(name=>identify(name)?.code)
  assert.deepEqual(regions,['hk','hk','jp','jp','us','us','tw',undefined])
})

test('中国台湾 uses a consistent display label without merging region filters', async () => {
  const {identify,displayNodeName,nodeLabel} = await import('../src/regions.mjs')
  for (const alias of ['台湾','台灣','臺灣','中国台湾','中國臺灣','🇹🇼 台湾']) {
    assert.deepEqual(identify(alias+'S01'),{code:'tw',label:'中国台湾'})
    assert.equal(displayNodeName(alias+'S01'),'中国台湾S01')
  }
  assert.equal(nodeLabel('🇹🇼 台湾 01'),'🇨🇳 中国台湾 01')
  assert.equal(identify('中国大陆 01').code,'cn')
  assert.equal(nodeLabel('🇭🇰 香港 01'),'🇭🇰 香港 01')
})
