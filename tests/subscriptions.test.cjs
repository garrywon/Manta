const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { parseSubscription, usage } = require('../electron/subscription-parser.cjs')
const { subscriptionURL, download } = require('../electron/subscriptions.cjs')
const encode = value => Buffer.from(value).toString('base64')

test('Clash nodes include inline providers but never credentials, rules or external sources', () => {
  const result = parseSubscription([
    'proxies:',
    '  - { name: 香港, server: hk.example, port: 443, type: trojan, password: hidden }',
    '  - { name: invalid, server: test, port: 0, type: trojan }',
    'proxy-providers:',
    '  others: { type: http, url: https://other.example/hidden }',
    '  inline:',
    '    type: inline',
    '    payload: [{ name: 日本, server: jp.example, port: 8080, type: ss, password: hidden }]',
    'rules: [MATCH]'
  ].join('\n'), { title: 'base64:' + encode('测试订阅') })
  assert.equal(result.title, '测试订阅')
  assert.deepEqual(result.nodes.map(n => n.protocol), ['TROJAN', 'SS'])
  assert.equal(result.external, 1)
  assert.equal(result.skipped, 1)
  assert.doesNotMatch(JSON.stringify(result), /hidden|password|MATCH/)
  assert.throws(() => parseSubscription('proxy-providers: { remote: { type: http } }'), /external/)
})

test('rule display retains source order and original groups separately from executable policies', () => {
  const rules = []
  const list = { indexes:[] }
  const result = parseSubscription([
    'proxies: [{ name: Loop, type: http, server: 127.0.0.1, port: 8080, password: hidden }]',
    'rules:', '  - DOMAIN-SUFFIX,example.com,工作组', '  - RULE-SET,media,媒体',
    '  - GEOIP,CN,DIRECT,no-resolve', '  - MATCH,默认', '  - DOMAIN,late.example,REJECT',
    '  - RULE-SET,https://example.com/path?token=hidden,Proxy'
  ].join('\n'), {}, [], rules, list)
  assert.equal(list.lines.length,6)
  assert.equal(list.lines[0],'DOMAIN-SUFFIX,example.com,工作组')
  assert.equal(list.lines[4],'DOMAIN,late.example,REJECT')
  assert.deepEqual(list.indexes,[0,2,3])
  assert.deepEqual(rules,['DOMAIN-SUFFIX,example.com,GLOBAL','GEOIP,CN,DIRECT,no-resolve','MATCH,GLOBAL'])
  assert.doesNotMatch(JSON.stringify(result),/工作组|hidden|MATCH/)
  assert.doesNotMatch(JSON.stringify(list),/hidden|token/)
})

test('plain and Base64 lists decode names, VMess and Shadowsocks links', () => {
  const lines = [
    'vless://hidden@example.org:443?encryption=none#%E9%A6%99%E6%B8%AF',
    'vmess://' + encode(JSON.stringify({ ps:'Tokyo', add:'jp.example', port:'1234', id:'hidden' })),
    'ss://' + encode('aes-256-gcm:hidden@ss.example:8080') + '#SS',
    'trojan://hidden@hk.example:443#HK',
    'hy2://hidden@us.example:8443#US',
    'vmess://broken'
  ].join('\r\n')
  for (const input of [lines, encode(lines)]) {
    const result = parseSubscription(input)
    assert.deepEqual(result.nodes.map(n => n.name), ['香港','Tokyo','SS','HK','US'])
    assert.equal(result.skipped, 1)
    assert.doesNotMatch(JSON.stringify(result), /hidden/)
  }
})

test('usage distinguishes zero, missing information and malformed dates', () => {
  assert.deepEqual(usage('UPLOAD=0; download=0; total=1024; expire=1893456000'), {
    upload: 0, download: 0, total: 1024, used: 0, expiresAt: 1893456000000
  })
  assert.equal(usage('').used, null)
  assert.equal(usage('download=5;upload=-1;total=100').used, null)
  assert.equal(usage('total=0').total, null)
  assert.equal(usage('expire=0').expiresAt, null)
  assert.equal(usage('expire=9999999999999999999').expiresAt, null)
  assert.throws(() => parseSubscription('<html>Login</html>'), /empty/)
})

test('subscription links reject local files, credentials and HTTPS downgrades', () => {
  const url = subscriptionURL('https://example.org/subscribe?token=test#fragment')
  assert.equal(url.href, 'https://example.org/subscribe?token=test')
  assert.equal(subscriptionURL('/a', url).href, 'https://example.org/a')
  for (const link of ['file:///secret', 'ftp://test', 'https://user:password@test', '', null]) {
    assert.throws(() => subscriptionURL(link))
  }
  assert.throws(() => subscriptionURL('http://example.org/', url))
})

test('streamed downloads stop at the size limit without including the URL in the error', async () => {
  const request = new EventEmitter()
  let aborted = false
  request.abort = () => { aborted = true }
  request.end = () => {
    const response = Object.assign(new EventEmitter(), { statusCode: 200, headers: {} })
    request.emit('response', response)
    response.emit('data', Buffer.alloc(4 * 1024 * 1024))
    response.emit('data', Buffer.from('x'))
  }
  await assert.rejects(download(new URL('https://example.org/secret'), () => request), error =>
    /4 MB/.test(error.message) && !error.message.includes('secret'))
  assert.ok(aborted)
})

test('subscription edits retain keys, keep secrets private and commit a new source only after parsing', async t => {
  const { createSubscriptions } = require('../electron/subscriptions.cjs')
  const fs = require('node:fs/promises')
  const path = require('node:path')
  const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'manta-edit-'))
  t.after(() => fs.rm(dir, {recursive:true,force:true}))
  const storage = {
    encryptStringAsync: async value => Buffer.from(value),
    decryptStringAsync: async bytes => ({result:bytes.toString()})
  }
  const calls = []
  const fetch = async (url, options) => {
    calls.push(options)
    return {body:url.pathname === '/bad' ? 'invalid' : 'proxies: [{name: Test, type: http, server: example.org, port: 8080}]'}
  }
  const store = createSubscriptions(dir,storage,fetch)
  const {item} = await store('import',{url:'https://example.org/secret'})
  const {id,revision} = item
  const settings = { ...(await store('details',id)).details, name:'新名称', intervalMinutes:17,
    description:'示例', route:'core', userAgent:'private-agent', insecure:true }
  const edited = await store('edit',settings)
  assert.equal(edited.item.revision,revision)
  assert.equal(edited.item.updatedAt,item.updatedAt)
  assert.equal(edited.item.intervalMinutes,17)
  assert.equal(store.lookup(item.nodes[0].key).source,'新名称')
  assert.doesNotMatch(JSON.stringify(await store('list')),/secret|private-agent|insecure/)
  for (const invalid of [{name:' '},{userAgent:'a\r\nb'},{route:'test'},{intervalMinutes:-1},{intervalMinutes:1.5}]) {
    assert.ok((await store('edit',{...settings,...invalid})).error)
  }
  assert.equal(calls.length,1)
  assert.ok((await store('edit',{...settings,url:'https://example.org/bad'})).error)
  assert.deepEqual((await store('details',id)).details,settings)
  const remote = await store('edit',{...settings,url:'https://example.org/second',insecure:false})
  assert.equal(remote.item.id,id)
  assert.equal(remote.item.revision,revision)
  const reopened = createSubscriptions(dir,storage,fetch)
  assert.equal((await reopened('refresh',id)).item.name,'新名称')
  assert.deepEqual(calls.at(-1),{url:'https://example.org/second',route:'core',userAgent:'private-agent',insecure:false})
  const local = await reopened('edit',{...settings,type:'local'})
  assert.equal(local.item.intervalMinutes,0)
  assert.equal(local.item.nodes[0].key,item.nodes[0].key)
  assert.equal((await reopened('details',id)).details.url,'')
  assert.ok((await reopened('refresh',id)).error)
  assert.equal((await reopened('edit',settings)).item.id,id)
})

test('node preferences follow a unique node across revisions and never guess or cross subscriptions', async t => {
  const { nodeMemory } = require('../electron/node-memory.cjs')
  const fs = require('node:fs/promises')
  const path = require('node:path')
  const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'manta-node-'))
  t.after(() => fs.rm(dir, {recursive:true,force:true}))
  const node = key => ({ key, name:'A', protocol:'SS', server:'host.example', port:1000 })
  const plan = (id,...keys) => ({view:{id,nodes:keys.map(node)}})
  const memory = nodeMemory(dir)
  for (const id of ['first','second']) assert.ok(memory.remember({subscriptionId:id,node:node(id+'1')}))
  const old = [plan('first','first1'),plan('second','second1')]
  const fresh = [plan('second','second1'),plan('first','first2')]
  memory.reconcile(old, fresh)
  const restored = nodeMemory(dir)
  assert.equal(restored.get('first'),'first2')
  assert.equal(restored.get('second'),'second1')
  restored.reconcile(fresh, [plan('first','ambiguous1','ambiguous2')])
  assert.equal(nodeMemory(dir).get('first'),undefined)
  assert.equal(nodeMemory(dir).get('second'),undefined)
})
