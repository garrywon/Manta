const { validate } = require('./config.mjs')

// Native menus interpret ampersands as keyboard mnemonics.
const label = text => text.replace(/[\u0000-\u001f]/g, ' ').replaceAll('&', '&&')

function profileMenu(state, adapters, select) {
  const rows = []
  if (state.status) return [{ label: state.status, enabled: false }]
  for (const group of state.groups) {
    const adapter = adapters.find(a => a.id === group?.id)
    if (!adapter || !Array.isArray(group.items)) continue
    const items = []
    for (const item of group.items) {
      if (typeof item?.name !== 'string') continue
      const { name, target } = item
      if (target && Object.keys(validate(target)).length) continue
      const detail = !target ? '待补全' : target.ipMode === 'auto' ? 'DHCP' : target.ip
      const title = name.includes(detail) ? name : name + ' · ' + detail
      items.push({
        label: label(title), type: 'checkbox', checked: !!item.active,
        enabled: !!target && !group.dirty && !adapter.blocked && item.enabled === true && !item.active,
        click: () => select({ id: adapter.id, name, target })
      })
    }
    if (!items.length) continue
    if (rows.length) rows.push({ type: 'separator' })
    const note = group.dirty ? '有未提交的编辑' : 'IPv4 与 DNS'
    rows.push({ label: label(adapter.name) + ' · ' + note, enabled: false }, ...items)
  }
  if (!rows.length) rows.push({ label: state.readFailed ? '无法读取网卡' : '暂无已保存的快捷配置', enabled: false })
  rows.push({ type: 'separator' }, { label: '刷新网卡', click: () => select(null) })
  return rows
}

function vpnMenu(state, views, run, automatic = false) {
  const sources = []
  for (const view of views) {
    const nodes = view.nodes.filter(node => node.key)
    if (!nodes.length) continue
    const entries = nodes.map(node => ({
      label: label(node.name), type: 'checkbox', checked: state.current?.key === node.key,
      enabled: !state.action && state.current?.key !== node.key,
      click: () => run('select', node.key)
    }))
    // Bound native menu height while keeping every subscription accessible.
    const pages = []
    for (let i = 0; i < entries.length; i += 24) {
      pages.push({ label: (i + 1) + ' – ' + Math.min(i + 24, entries.length), submenu: entries.slice(i, i + 24) })
    }
    sources.push({ label: label(view.name), submenu: pages.length === 1 ? entries : pages })
  }
  const menu = sources.length === 1 ? sources[0].submenu : sources.length ? sources : [{ label:'暂无可用节点', enabled:false }]
  if (automatic) menu.unshift({ label:'自动选择',type:'checkbox',checked:state.current?.key === 'auto',
    enabled:state.current?.key !== 'auto', click:()=>run('select','auto') },{type:'separator'})
  return [
    { label: '系统代理', type:'checkbox', checked:!!state.system,
      enabled: !state.action && !state.tun && (state.system || (((!!state.current && state.candidateCount !== 0) || state.mode === 'direct') && !state.pending)),
      click: () => run(state.system ? 'disable' : 'enable') },
    { label: state.current ? '切换节点 · ' + label(state.autoNode?.name || state.current.name) : '切换节点',
      enabled: sources.length > 0 && !state.action,
      submenu: menu }
  ]
}

function trayMenu({state, views, activeId, nodeViews, shortcuts, run, activate, openPage,
  lightweight, toggleLight, copyEnv, folders, quit}) {
  const separator = () => ({type:'separator'})
  const page = (label,key) => ({label,click:()=>openPage(key)})
  const idle = !state.action && !state.testing?.length
  const [system,nodes] = vpnMenu(state,nodeViews,run,activeId==='auto')
  const canStart = state.mode==='direct' || (!!state.current && state.candidateCount!==0)
  const local = state.running && !state.tun && !state.system
  const plans = views.length ? [{id:'auto',name:'自动选择'},...views].map(view=>({
    label:label(view.name), type:'checkbox', checked:view.id===activeId,
    enabled:idle && (view.id!==activeId || (view.id==='auto' && state.current?.key!=='auto')),
    click:()=>activate(view.id)
  })) : []
  return [
    page('仪表板','dashboard'), separator(),
    ...Object.entries({rule:'规则模式',global:'全局模式',direct:'直连模式'}).map(([mode,title])=>({
      label:title, type:'checkbox', checked:state.mode===mode,
      enabled:!state.action, click:()=>run('mode',mode)
    })),
    separator(),
    {label:'订阅',submenu:[...plans,...(plans.length ? [separator()] : []),page('管理订阅','subscriptions')]},
    nodes, separator(),
    system,
    {label:'TUN 模式',type:'checkbox',checked:state.tun,
      enabled:!state.action && (state.tun || (idle && canStart && !state.system && !state.pending)),
      click:()=>run('tun',!state.tun)},
    separator(),
    {label:'重启内核',enabled:idle && state.running && !state.pending,click:()=>run('restart')},
    {label:'轻量模式',type:'checkbox',checked:lightweight,click:toggleLight},
    {label:'复制环境变量',enabled:state.running && !!state.port && !state.action,click:copyEnv},
    {label:'网卡快捷配置',submenu:shortcuts},
    {label:'打开目录',submenu:folders},
    {label:'更多',submenu:[
      {label:'仅本机代理',type:'checkbox',checked:local,enabled:!state.action && (local || (!state.running && canStart && !state.pending)),
        click:()=>run(local?'stop':'start')},
      separator(),page('代理设置','settings'),page('界面设置','appearance'),page('规则列表','rules'),
      page('流量连接','traffic'),page('网络适配器','network')
    ]},
    separator(), {label:'退出 Manta',accelerator:'Ctrl+Q',click:quit}
  ]
}

module.exports = { profileMenu, vpnMenu, trayMenu }
