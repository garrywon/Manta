const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createVpn} = require('../electron/vpn.cjs')
const {siteHost,location,diagnose} = require('../electron/diagnostics.cjs')

function fixture() {
  const calls = []
  const nodes = new Map()
  function add(key, name='A', port=80) {
    const node = {key, name, server:'127.0.0.1',port,protocol:'HTTP'}
    nodes.set(key,{node,subscriptionId:'plan',source:'demo',config:{password:'hidden'}})
    return node
  }
  add('old')
  const vpn = createVpn({
    lookup:key=>nodes.get(key),notify:()=>{},
    proxy:{enabled:false,pending:false,async disable(){}},
    launch:async()=>{
      calls.push('launch')
      return { alive:true, port:9876, async connections(){return {}},
        async select(entry) {
          if (entry.node.key==='broken') throw Error('invalid')
          calls.push(entry.node.key)
        }, async stop(){calls.push('stop')} }
    }
  })
  return {calls,add,vpn}
}

test('refresh while stopped and while running, no start on selection or refresh',async()=>{
  const {calls,add,vpn} = fixture()
  await vpn.command('select','old')
  await vpn.reconcile({id:'plan',nodes:[add('updated','A',81)]})
  assert.deepEqual(calls,[])
  await vpn.command('start')
  assert.deepEqual(calls,['launch','updated'])
  await vpn.reconcile({id:'plan',nodes:[add('another','B',99),add('latest','A',83)]})
  assert.equal(vpn.state().current.key,'latest')
  assert.deepEqual(calls,['launch','updated','latest'])
  await vpn.reconcile({id:'plan',nodes:[add('broken','A',84)]})
  assert.equal(vpn.state().current.key,'latest')
  assert.ok(vpn.state().selectionWarning)
  await vpn.reconcile({id:'plan',nodes:[add('other','B',90)]})
  assert.equal(vpn.state().current.key,'latest')
  await vpn.reconcile({id:'plan',nodes:[add('ambiguous','A',88),add('two','A',95)]})
  assert.equal(vpn.state().current.key,'latest')
  assert.doesNotMatch(JSON.stringify(vpn.state()),/hidden/)
  await vpn.command('stop')
  assert.equal(vpn.state().current.key,'latest')
  await vpn.reconcile({id:'plan'})
  assert.equal(vpn.state().current,undefined)
})

test('dashboard diagnostics require an active listener and accept only host names',async()=>{
  assert.equal(siteHost('GitHub.com'),'github.com')
  for (const host of ['https://a.com/','localhost','127.0.0.1','foo.test:99','file:///secret','intranet.local','a.com@b.com']) assert.equal(siteHost(host),undefined)
  assert.ok((await diagnose({running:false},'ip')).error)
  assert.deepEqual(location({ip:'192.0.2.22',success:true,city:'Demo',credentials:'secret'}).city,'Demo')
  assert.throws(()=>location({ip:'bad',success:true}))
})
