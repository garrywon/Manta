const { test } = require('node:test')
const assert = require('node:assert/strict')
const { validate, validIPv4, differences, prepare } = require('../electron/config.mjs')

const config = { ipMode: 'manual', ip: '192.168.1.42', mask: '255.255.255.0', gateway: '192.168.1.1',
  dnsMode: 'manual', primary: '223.5.5.5', secondary: '119.29.29.29' }
const adapter = { config, id: 'example', index: 9, metric: 10 }
const check = patch => validate({ ...config, ...patch })

test('strict decimal syntax', () => {
  for (const ip of ['1.2.3','1.2.03.4','-1.2.3.4','1.1.1.256','1.2.3.4;','a','',undefined]) assert.ok(!validIPv4(ip))
  assert.deepEqual(check({}), {})
  assert.deepEqual(check({ gateway: '', secondary: '' }), {})
})
test('validate address range and subnet', () => {
  for (const mask of ['255.0.255.0','0.0.0.0','255.255.255.5','']) assert.ok(check({ mask }).mask)
  for (const ip of ['192.168.1.0','192.168.1.255','127.0.0.1','224.1.1.1']) assert.ok(check({ ip }).ip)
  for (const gateway of ['192.168.2.1', config.ip, '192.168.1.255']) assert.ok(check({ gateway }).gateway)
  assert.deepEqual(check({ mask: '255.255.255.254', gateway: '192.168.1.43' }), {})
})
test('DNS and IP modes are independent', () => {
  assert.ok(check({ secondary: config.primary }).secondary)
  assert.ok(check({ primary: '' }).primary)
  assert.deepEqual(check({ primary: '127.0.0.1' }), {})
  assert.deepEqual(check({ ipMode: 'auto', ip: 'x', gateway: 'x', mask: 'x' }), {})
  assert.deepEqual(check({ dnsMode: 'auto', primary: 'x', secondary: 'x' }), {})
  assert.deepEqual(differences(config, { ...config, secondary: '' }), ['secondary'])
  const automatic = { ...config, ipMode: 'auto', dnsMode: 'auto' }
  assert.deepEqual(differences(automatic, { ...automatic, primary: '', ip: '' }), [])
})
test('ignore untrusted metadata, reject unsafe or empty submissions', () => {
  assert.throws(() => prepare(adapter, config))
  assert.throws(() => prepare({ ...adapter, blocked: 'locked' }, { ...config, secondary: '' }))
  assert.throws(() => prepare(adapter, { ...config, ip: '1.1.1.1 & x' }))
  assert.throws(() => prepare(adapter, { ...config, dnsMode: 'unknown' }))
  const payload = prepare(adapter, { ...config, id: 'other', index: 7, dnsMode: 'auto' })
  assert.equal(payload.id, adapter.id)
  assert.equal(payload.index, 9)
  assert.equal(payload.target.secondary, '')
  assert.equal(payload.target.index, undefined)
})
