const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readProfiles, writeProfiles, makeProfile, resolveProfile } = require('../src/profiles.mjs')
const { differences } = require('../electron/config.mjs')

const adapter = {
  type: 'ethernet', id: 'card-one',
  config: { ipMode: 'manual', ip: '192.168.0.40', mask: '255.255.255.0', gateway: '192.168.0.4',
    dnsMode: 'manual', primary: '202.96.128.166', secondary: '202.96.134.133' }
}
const memory = () => {
  const data = new Map()
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}

test('offer both gateways only on matching static Ethernet and remember removals', () => {
  const store = memory()
  const presets = readProfiles(store, adapter)
  assert.deepEqual(presets.map(p => p.config.gateway), ['192.168.0.3','192.168.0.4'])
  assert.equal(resolveProfile(adapter, presets[1]).active, true)
  assert.deepEqual(readProfiles(store, { ...adapter, id:'wifi', type:'wifi' }), [])
  assert.deepEqual(readProfiles(store, { ...adapter, id:'other', config:{ ...adapter.config, gateway:'192.168.0.1' } }), [])
  writeProfiles(store, adapter.id, [])
  assert.deepEqual(readProfiles(store, adapter), [])
})

test('Manta reads old presets until the first edit, including an intentional empty list', () => {
  const store = memory()
  const legacy = [makeProfile('完整配置', adapter.config)]
  const key = 'net-switch.profiles.v1.' + adapter.id
  store.setItem(key, JSON.stringify(legacy))
  assert.deepEqual(readProfiles(store, adapter), legacy)
  writeProfiles(store, adapter.id, [])
  assert.deepEqual(readProfiles(store, adapter), [])
  assert.equal(store.getItem(key), JSON.stringify(legacy))
})

test('migrate old gateways once and keep all fields fixed across IP and DNS changes', () => {
  const store = memory()
  const key = 'manta.profiles.v1.' + adapter.id
  const raw = JSON.stringify([{kind:'gateway',name:'办公',gateway:'192.168.0.3'}])
  store.setItem(key,raw)
  const [item] = readProfiles(store,adapter)
  assert.deepEqual(item.config,{...adapter.config,gateway:'192.168.0.3'})
  const current = { ...adapter, config:{...adapter.config,ipMode:'auto',ip:'10.1.1.2',dnsMode:'auto'} }
  const [saved] = readProfiles(store,current)
  const { target, active, reason } = resolveProfile(current,saved)
  assert.equal(active,false)
  assert.equal(reason,'')
  assert.deepEqual(target,item.config)
  assert.equal(store.getItem(key),raw)
  assert.ok(resolveProfile({ ...adapter, blocked:'只读' },saved).reason)
})

test('do not silently pin a DHCP lease or discard a legacy gateway outside the subnet',()=>{
  const store = memory()
  store.setItem('net-switch.profiles.v1.'+adapter.id, JSON.stringify([
    {kind:'gateway',name:'办公',gateway:'192.168.0.3'},
    {kind:'gateway',name:'家庭',gateway:'10.1.1.1'}
  ]))
  const dhcp = {...adapter,config:{...adapter.config,ipMode:'auto'}}
  assert.ok(readProfiles(store,dhcp).every(p=>!resolveProfile(dhcp,p).target))
  const [work,home] = readProfiles(store,adapter)
  assert.equal(work.config.ip,adapter.config.ip)
  assert.equal(home.gateway,'10.1.1.1')
  assert.ok(resolveProfile(adapter,home).reason)
})

test('automatic IP and DNS are saved as modes, independent of lease values',()=>{
  const config = {...adapter.config,ipMode:'auto',dnsMode:'auto'}
  const dhcp = makeProfile('自动',config)
  assert.deepEqual(dhcp.config,{ipMode:'auto',ip:'',gateway:'',mask:'',dnsMode:'auto',primary:'',secondary:''})
  assert.equal(resolveProfile(adapter,dhcp).reason,'')
  assert.equal(resolveProfile({...adapter,config},dhcp).active,true)
  const manualDns = makeProfile('只指定 DNS',{...config,dnsMode:'manual'})
  assert.deepEqual(differences(dhcp.config,manualDns.config),['dnsMode','primary','secondary'])
})

test('full profile survives restart and follows adapter id, not the display name', () => {
  const store = memory()
  const profile = makeProfile('  办公  ', { ...adapter.config, dnsMode:'auto' })
  writeProfiles(store, adapter.id, [profile])
  const [item] = readProfiles(store, { ...adapter, name:'新名称' })
  assert.equal(item.name,'办公')
  assert.deepEqual(resolveProfile(adapter, item).target, { ...adapter.config, dnsMode:'auto', primary:'', secondary:'' })
  assert.ok(!readProfiles(store, { ...adapter, id:'replacement' }).some(p => p.name === '办公'))
})

test('reject invalid profiles, duplicate names and damaged data', () => {
  const store = memory()
  const item = makeProfile('家', adapter.config)
  assert.throws(() => makeProfile(' ', adapter.config))
  assert.throws(() => makeProfile('坏网关',{ ...adapter.config, gateway:'0.0.0.0' }))
  assert.throws(() => writeProfiles(store, adapter.id, [item,item]))
  assert.throws(() => readProfiles({getItem: () => '[{"kind":"bogus"}]'}, adapter))
})
