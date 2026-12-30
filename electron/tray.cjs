const { tr } = require('./language.cjs')
const { validate } = require('./config.mjs')
const { nodeLabel } = require('../src/regions.mjs')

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
      const detail = !target ? tr('待补全') : target.ipMode === 'auto' ? 'DHCP' : target.ip
      const title = name.includes(detail) ? name : name + ' · ' + detail
      items.push({
        label: label(title), type: 'checkbox', checked: !!item.active,
        enabled: !!target && !group.dirty && !adapter.blocked && item.enabled === true && !item.active,
        click: () => select({ id: adapter.id, name, target })
      })
    }
    if (!items.length) continue
    if (rows.length) rows.push({ type: 'separator' })
    const note = group.dirty ? tr('有未提交的编辑') : tr('IPv4 与 DNS')
    rows.push({ label: label(adapter.name) + ' · ' + note, enabled: false }, ...items)
  }
  if (!rows.length) rows.push({ label: state.readFailed ? tr('无法读取网卡') : tr('暂无已保存的快捷配置'), enabled: false })
  rows.push({ type: 'separator' }, { label: tr('刷新网卡'), click: () => select(null) })
  return rows
}

function canStartProxy(state, views) {
  if (state.mode === 'direct') return true
  if (state.current) return state.candidateCount !== 0
  return !state.testing?.length && views.some(view => view.nodes.some(node => node.key))
}

function vpnMenu(state, views, run, automatic = false) {
  const sources = []
  for (const view of views) {
    const nodes = view.nodes.filter(node => node.key)
    if (!nodes.length) continue
    const entries = nodes.map(node => ({
      label: label(nodeLabel(node.name)), type: 'checkbox', checked: state.current?.key === node.key,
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
  const menu = sources.length === 1 ? sources[0].submenu : sources.length ? sources : [{ label:tr('暂无可用节点'), enabled:false }]
  if (automatic) menu.unshift({ label:tr('自动选择'),type:'checkbox',checked:state.current?.key === 'auto',
    enabled:state.current?.key !== 'auto', click:()=>run('select','auto') },{type:'separator'})
  return [
    { label: tr('系统代理'), type:'checkbox', checked:!!state.system,
      enabled: !state.action && !state.tun && (state.system || (canStartProxy(state, views) && !state.pending)),
      click: () => run(state.system ? 'disable' : 'enable') },
    { label: state.current ? tr('切换节点 · ') + label(nodeLabel(state.autoNode?.name || (state.current.key==='auto' ? tr('自动选择') : state.current.name))) : tr('切换节点'),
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
  const canStart = canStartProxy(state,nodeViews)
  const local = state.running && !state.tun && !state.system
  const plans = views.length ? [{id:'auto',name:tr('自动选择')},...views].map(view=>({
    label:label(view.name), type:'checkbox', checked:view.id===activeId,
    enabled:idle && (view.id!==activeId || (view.id==='auto' && state.current?.key!=='auto')),
    click:()=>activate(view.id)
  })) : []
  return [
    page(tr('仪表板'),'dashboard'), separator(),
    ...Object.entries({rule:tr('规则模式'),global:tr('全局模式'),direct:tr('直连模式')}).map(([mode,title])=>({
      label:title, type:'checkbox', checked:state.mode===mode,
      enabled:!state.action, click:()=>run('mode',mode)
    })),
    separator(),
    {label:tr('订阅'),submenu:[...plans,...(plans.length ? [separator()] : []),page(tr('管理订阅'),'subscriptions')]},
    nodes, separator(),
    system,
    {label:tr('TUN 模式'),type:'checkbox',checked:state.tun,
      enabled:!state.action && (state.tun || (idle && canStart && !state.system && !state.pending)),
      click:()=>run('tun',!state.tun)},
    separator(),
    {label:tr('重启内核'),enabled:idle && state.running && !state.pending,click:()=>run('restart')},
    {label:tr('轻量模式'),type:'checkbox',checked:lightweight,click:toggleLight},
    {label:tr('复制环境变量'),enabled:state.running && !!state.port && !state.action,click:copyEnv},
    {label:tr('网卡快捷配置'),submenu:shortcuts},
    {label:tr('打开目录'),submenu:folders},
    {label:tr('更多'),submenu:[
      {label:tr('仅本机代理'),type:'checkbox',checked:local,enabled:!state.action && (local || (!state.running && canStart && !state.pending)),
        click:()=>run(local?'stop':'start')},
      separator(),page(tr('代理设置'),'settings'),page(tr('界面设置'),'appearance'),page(tr('规则列表'),'rules'),
      page(tr('流量连接'),'traffic'),page(tr('网络适配器'),'network')
    ]},
    separator(), {label:tr('退出 Manta'),accelerator:'Ctrl+Q',click:quit}
  ]
}

module.exports = { profileMenu, vpnMenu, trayMenu }
