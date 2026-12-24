const { test } = require('node:test')
const assert = require('node:assert/strict')
const { profileMenu, trayMenu } = require('../electron/tray.cjs')
const { setLanguage } = require('../electron/language.cjs')

test('tray switches languages without translating subscription or node names', t=>{
  t.after(()=>setLanguage('zh-CN'))
  const views = [{id:'a',name:'规则',nodes:[{name:'直连',key:'x'}]}]
  const menu = () => trayMenu({state:{mode:'direct'}, views, nodeViews:views, shortcuts:[], folders:[]})
  setLanguage('en')
  const entries = menu()
  assert.equal(entries[0].label,'Dashboard')
  assert.equal(entries.find(item=>item.label==='Subscriptions').submenu[1].label,'规则')
  assert.equal(entries.find(item=>item.label==='Switch node').submenu[0].label,'直连')
  setLanguage('zh-CN')
  assert.equal(menu()[0].label,'仪表板')
})

test('native tray routes mode, TUN, subscription and restart actions and locks incompatible changes',()=>{
  const calls = []
  const views = [{name:'A&B',id:'a',nodes:[{name:'Tokyo',key:'j'}]}]
  const build = extra => trayMenu({
    state:{mode:'rule',running:true,current:{key:'j',name:'Tokyo'},...extra},
    activeId:'a',views,nodeViews:views,shortcuts:[],folders:[],
    activate:id=>calls.push(['activate',id]),run:(...args)=>calls.push(args)
  })
  const item = (title,options) => build(options).find(row=>row.label===title)
  assert.equal(item('规则模式').checked,true)
  item('全局模式').click()
  item('直连模式').click()
  item('TUN 模式').click()
  item('重启内核').click()
  const plans = item('订阅').submenu
  assert.equal(plans[1].label,'A&&B')
  assert.equal(plans[1].checked,true)
  plans[0].click()
  assert.deepEqual(calls,[['mode','global'],['mode','direct'],['tun',true],['restart'],['activate','auto']])
  assert.equal(item('TUN 模式',{system:true}).enabled,false)
  assert.equal(item('系统代理',{tun:true}).enabled,false)
  const noChoice = {running:false,current:undefined}
  assert.equal(item('系统代理',noChoice).enabled,true)
  assert.equal(item('TUN 模式',noChoice).enabled,true)
  assert.equal(item('更多',noChoice).submenu[0].enabled,true)
  for (const state of [{running:false},{testing:['j']},{action:'restart'},{pending:true}]) {
    assert.equal(item('重启内核',state).enabled,false)
  }
})
const { profileShortcuts } = require('../src/profiles.mjs')

const adapter = {
  id: 'a', name: '办公 & 家庭', type: 'ethernet',
  config: { ipMode: 'manual', ip: '192.168.0.40', mask: '255.255.255.0', gateway: '192.168.0.4',
    dnsMode: 'auto', primary: '', secondary: '' }
}
const items = profileShortcuts({ getItem: () => JSON.stringify([
  { name:'工作', kind:'full', config:{...adapter.config,ip:'192.168.0.11',gateway:'192.168.0.3'} },
  { name:'网关 192.168.0.4',kind:'full',config:adapter.config },
  { name: '其他网段', kind: 'gateway', gateway: '10.10.1.1' },
  { name: '自动获取', kind: 'full', config: { ...adapter.config, ipMode: 'auto' } }
]) }, adapter)

test('tray groups bind identical shortcuts to the right adapter and mark full matches', () => {
  let clicked
  const groups = [{ id: 'a', items }, { id: 'b', items }]
  const menu = profileMenu({ groups }, [adapter, { ...adapter, id: 'b', name: 'WLAN' }], item => { clicked = item })
  assert.equal(menu[0].label, '办公 && 家庭 · IPv4 与 DNS')
  const choices = menu.filter(item => item.type === 'checkbox')
  assert.equal(choices.length, 8)
  assert.equal(choices[1].checked, true)
  assert.equal(choices[1].enabled, false)
  assert.equal(choices[2].enabled, false)
  assert.equal(choices[3].enabled, true)
  choices[3].click()
  assert.equal(clicked.target.ipMode,'auto')
  assert.equal(clicked.target.gateway,'')
  choices[4].click()
  assert.deepEqual(clicked, { id:'b',name:'工作',target:{...adapter.config,ip:'192.168.0.11',gateway:'192.168.0.3'} })
})

test('tray disables dirty or blocked cards and removes commands while busy', () => {
  const groups = [{ id: 'a', items, dirty: true }, { id: 'b', items }]
  const adapters = [adapter, { ...adapter, id: 'b', blocked: '只读' }]
  const choices = profileMenu({ groups }, adapters).filter(item => item.type === 'checkbox')
  assert.equal(choices.length, 8)
  assert.ok(choices.every(item => !item.enabled))
  assert.deepEqual(profileMenu({ groups, status: '正在应用配置…' }, adapters),
    [{ label: '正在应用配置…', enabled: false }])
})
