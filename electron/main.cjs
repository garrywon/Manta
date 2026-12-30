const { tr, setLanguage } = require('./language.cjs')
const { app, shell: desktopShell, BrowserWindow, screen, ipcMain, session, dialog, nativeTheme, clipboard, Menu, Tray, safeStorage, net } = require('electron')
const { createSubscriptions, download, SubscriptionError } = require('./subscriptions.cjs')
const { includedPlans } = require('./strategy.mjs')
const { nodeLabel } = require('../src/regions.mjs')
const { createVpn } = require('./vpn.cjs')
const { createTunHelper } = require('./tun-guard.cjs')
const { diagnose } = require('./diagnostics.cjs')
const os = require('node:os')
const { windowsProxy } = require('./system-proxy.cjs')
const { existsSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { execFile } = require('node:child_process')
const { openProgress } = require('./progress.cjs')
const { profileMenu, trayMenu } = require('./tray.cjs')
const { subscriptionUpdates } = require('./updates.cjs')
const { createTrafficWindow } = require('./traffic-window.cjs')
const { productName, author, homepage } = require('../package.json')

app.setName(productName)
app.setAppUserModelId('Manta.Desktop')
// Reuse the old Chromium profile on upgrades, without moving it or overriding test profiles.
const previousProfile = path.join(app.getPath('appData'), 'net-switch')
if (!app.commandLine.hasSwitch('user-data-dir') &&
    !existsSync(path.join(app.getPath('userData'), 'Local Storage')) &&
    existsSync(path.join(previousProfile, 'Local Storage'))) {
  app.setPath('userData', previousProfile)
  app.setPath('sessionData', previousProfile)
}

const root = path.join(__dirname, '..')
const page = path.join(root, 'dist', 'index.html')
const development = !app.isPackaged && process.argv.includes('--dev')
let pageURL = pathToFileURL(page).href
let devServer

async function startDevServer() {
  const { createServer } = await import('vite')
  // Vite can exit the process itself on terminal EOF or SIGTERM. Its close
  // hook must wait for the same cleanup as the tray's Quit command.
  process.stdin.once('end',()=>app.quit())
  devServer = await createServer({
    root,
    plugins:[{name:'manta-shutdown', closeBundle:()=>shutdownTask}],
    server: {
      host: '127.0.0.1', port: 5173, strictPort: true, open: false,
      watch: { ignored: ['**/release/**', '**/test-results/**', '**/dist/**'] }
    }
  })
  await devServer.listen()
  pageURL = 'http://127.0.0.1:5173/'
  console.log('Vue hot reload ready:', pageURL)
}
const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
let window
let tray
let quitting = false
let lightweight = false
let trayState = { status: '正在读取网卡…', groups: [] }
let adapters = []
let busy = false

function run(script, args = [], timeout = 0) {
  return new Promise((resolve, reject) => {
    execFile(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(root, 'windows', script), ...args],
    { windowsHide: true, encoding: 'utf8', timeout }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout)
    })
  })
}

const outcomes = {
  10: '管理员授权已取消或无法启动，配置未更改。',
  11: '网卡或配置已变化，本次未应用。请重新核对。',
  12: '已恢复原配置。',
  14: '未能确认恢复成功。请按 Win + R，输入 ncpa.cpl，检查网卡的 IPv4 属性。',
  15: '无法完成操作，请检查网卡状态和当前配置。',
  16: '已有配置操作进行中，请稍后重试。',
  17: '当前默认路由与系统保存的路由不一致。未做更改，请检查网卡的高级 IPv4 设置。',
  20: '新默认网关未能同时写入当前和永久路由表。已核对原配置。',
  21: '无法移除原默认网关，已恢复原配置。',
  22: 'Windows 未能设置 IPv4 地址或掩码，已核对原配置。',
  23: 'Windows 未能设置 DNS 服务器，已核对原配置。',
  24: '等待系统更新后仍无法验证新配置，已恢复原配置。',
  25: '无法打开或完成连接确认窗口，已恢复原配置。'
}

function trusted(event) {
  return window && event.senderFrame === window.webContents.mainFrame &&
    event.senderFrame.url === pageURL
}

// Only the subscription downloader uses these memory partitions. The store serializes downloads.
const subscriptions = createSubscriptions(app.getPath('userData'), safeStorage, async (url, options) => {
  const {route, insecure} = options
  const {running, port} = vpn.state()
  if (route === 'core' && (!running || !port)) throw new SubscriptionError('本机代理未开启，无法通过内核更新。')
  const partition = 'manta-subscriptions-' + route + (insecure ? '-relaxed' : '')
  const isolated = session.fromPartition(partition, { cache:false })
  try {
    if (route === 'core') {
      await isolated.closeAllConnections()
      await isolated.setProxy({mode:'fixed_servers', proxyRules:'http://127.0.0.1:' + port, proxyBypassRules:'<-loopback>'})
    } else if (route === 'direct') await isolated.setProxy({ mode:'direct' })
    if (insecure) isolated.setCertificateVerifyProc((req, callback) => callback(req.hostname === url.hostname ? 0 : -3))
    return await download(url, request => net.request({...request, session:isolated}), options)
  } catch (error) {
    if (error instanceof SubscriptionError) throw error
    throw new SubscriptionError('无法下载订阅，请检查代理和网络设置。')
  } finally {
    if (insecure) {
      isolated.setCertificateVerifyProc(null)
      await isolated.closeAllConnections()
    }
  }
})
const updates = subscriptionUpdates(subscriptions, async data => {
  if (data.item) await vpn.reconcile(data.item)
  if (window && !window.isDestroyed()) window.webContents.send('subscriptions:changed', data)
  if (data.item) updateTray()
})
ipcMain.handle('subscriptions', async (event, action, input) => {
  if (!trusted(event)) throw new Error('来源无效')
  return runSubscription(action,input)
})
async function runSubscription(action,input) {
  if (['activate','strategy'].includes(action) && (vpn.state().action || vpn.state().testing.length)) {
    return {error:'请等待当前代理操作或测速结束。'}
  }
  if (action === 'rules') return subscriptions.ruleList(input)
  if (action === 'remove' && ((vpn.state().running && vpn.state().current?.subscriptionId === input) || vpn.state().action)) {
    return { error:'订阅正在使用，请先关闭代理或切换到其他订阅。' }
  }
  const result = await subscriptions(action, input)
  if (!result.error && action !== 'details') {
    if (action === 'strategy') {
      const selection = await vpn.command('select','auto')
      if (selection.error) result.warning = selection.error
    }
    if (result.replaced || action === 'import') await vpn.reconcile(result.item)
    if (action === 'remove') await vpn.reconcile({id:input})
    if (['list','activate','remove'].includes(action)) vpn.syncSubscription()
    if (action === 'list') setImmediate(() => updates.start())
    else if (!['activate','strategy'].includes(action)) updates.reset(result.item?.id || input)
    updateTray()
  }
  return result
}

const tunHelper = createTunHelper({ directory: app.getPath('userData') })
const systemProxy = windowsProxy(app.getPath('userData'), shell)
const vpn = createVpn({
  lightweight: () => lightweight && (!window?.isVisible() || window.isMinimized()),
  directory: app.getPath('userData'),
  tunHelper,
  lookup: subscriptions.lookup,
  pool: subscriptions.pool,
  getStrategy: subscriptions.strategy,
  testPool: () => subscriptions.views().flatMap(plan =>
    plan.nodes.filter(node => node.key).map(node => subscriptions.lookup(node.key)).filter(Boolean)),
  memory: subscriptions.memory,
  activeSubscription: () => subscriptions.active()?.id,
  proxy: systemProxy,
  notify(data) {
    if (data.state) updateTray()
    if (!window || window.isDestroyed()) return
    window.webContents.send('vpn:event', data)
    if (data.error && !window.isVisible()) tray?.displayBalloon({ title:productName, content:data.error })
  }
})
let confirmingProxy = false
let inspectingPorts
ipcMain.handle('vpn:ports', event => {
  if (!trusted(event)) throw Error('来源无效')
  inspectingPorts ??= run('system-proxy.ps1', ['-Mode', 'Inspect'], 6000)
    .then(output => output.trim()).catch(() => 'unknown')
    .finally(() => { inspectingPorts = undefined })
  return inspectingPorts
})
ipcMain.handle('vpn:info', event => {
  if (!trusted(event)) throw Error('来源无效')
  return { os:os.version(), arch:process.arch, version:app.getVersion(), electron:process.versions.electron,
    login:app.getLoginItemSettings().openAtLogin, packaged:app.isPackaged }
})
ipcMain.handle('vpn:diagnose', (event, kind, host) => {
  if (!trusted(event) || !window.isVisible()) return {error:'窗口已隐藏。'}
  return diagnose(vpn.state(), kind, host)
})
async function confirmAction(state, options, event) {
  confirmingProxy = true
  try {
    const result = window.isVisible() && !window.isMinimized()
      ? await dialog.showMessageBox(window, { type: 'question', title: productName, defaultId: 0, cancelId: 0, ...options })
      : await dialog.showMessageBox({ type: 'question', title: productName, defaultId: 0, cancelId: 0, ...options })
    const current = vpn.state()
    return result.response && !(event && !trusted(event)) &&
      current.current?.key === state.current?.key && current.port === state.port &&
      current.mode === state.mode && current.tun === state.tun
  } finally { confirmingProxy = false }
}

async function runVpn(action, value, event) {
  if (event && !trusted(event)) throw new Error('来源无效')
  if (!['status','select','start','stop','restart','enable','disable','recover','delay','cancel','disconnect','mode','tun','port','tun-init','tun-clear'].includes(action)) {
    throw new Error('未知操作')
  }
  const state = vpn.state()
  const enableTun = action === 'tun' && value === true
  const restartTun = action === 'restart' && state.tun
  if (action === 'restart' && (confirmingProxy || (event && !window.isVisible()))) return {state:vpn.state(),cancelled:true}
  if (action === 'enable' && (confirmingProxy || (event && !window.isVisible()))) return {state:vpn.state(),cancelled:true}
  if (action === 'recover') {
    if (confirmingProxy || (event && !window.isVisible())) return { state, cancelled:true }
    const ok = await confirmAction(state, {
      buttons: [tr('取消'), tr('恢复备份')],
      message: tr('尝试恢复之前的系统代理？'),
      detail: tr('仅在系统代理仍指向 Manta 的原端口时恢复。其他程序设置的代理会保留。')
    }, event)
    if (!ok) return { state: vpn.state(), cancelled:true }
    return vpn.command(action, value)
  }
  if (action === 'tun-init' || enableTun || restartTun) {
    if (!vpn.state().tunReady) {
      if (confirmingProxy || (event && !window.isVisible())) return { state: vpn.state(), cancelled:true }
      const ok = await confirmAction(vpn.state(), {
        buttons: [tr('取消'), action === 'tun-init' ? tr('初始化授权') : enableTun ? tr('初始化并开启') : tr('初始化并重启')],
        message: tr('初始化 TUN 授权？'),
        detail: tr('需要一次 Windows 管理员授权来安装 Manta 专用的 TUN 服务。服务仅在需要时启动，平时不会在后台运行。之后开启、关闭或重启 TUN 都不再弹窗或请求授权。TUN 会创建虚拟网卡并调整路由、接管 DNS（223.5.5.5、119.29.29.29），可能中断当前网络、代理或其他 VPN；请先关闭其他 TUN。')
      }, event)
      if (!ok) return { state: vpn.state(), cancelled:true }
      const initialized = await vpn.command('tun-init')
      if (initialized.error) return initialized
      if (!vpn.state().tunReady) return { state: vpn.state(), error: tr('无法初始化 TUN 授权，请检查 Windows 服务。') }
    }
    return vpn.command(action, value)
  }
  if (action === 'tun-clear') {
    if (confirmingProxy || (event && !window.isVisible())) return { state, cancelled:true }
    const ok = await confirmAction(state, {
      buttons: [tr('取消'), tr('清除授权')],
      message: tr('清除 TUN 授权？'),
      detail: tr('将停止 TUN（如果正在运行）并卸载 Manta 的 TUN 服务，同时请求一次 Windows 管理员授权。清除后，下次开启 TUN 需要重新初始化。')
    }, event)
    if (!ok) return { state: vpn.state(), cancelled:true }
    return vpn.command(action, value)
  }
  return vpn.command(action, value)
}
ipcMain.handle('vpn:command', (event, action, value) => runVpn(action, value, event))

function trayNotice(message, error = false) {
  message = tr(message)
  if (!window || window.isDestroyed() || quitting) return
  if (window.isVisible() && !window.isMinimized()) window.webContents.send('vpn:event', error ? {error:message} : {message})
  else tray?.displayBalloon({title:productName,content:message,noSound:true})
}

async function trayVpn(action, value) {
  if (confirmingProxy || !window || window.isDestroyed()) return
  try {
    const result = await runVpn(action, value)
    if (result.cancelled) return
    if (result.error) return trayNotice(result.error,true)
    const {state} = result
    const message = {
      mode:tr('已切换至') + ({rule:tr('规则'),global:tr('全局'),direct:tr('直连')})[state.mode] + tr('模式。'),
      enable:tr('系统代理已开启。'),disable:tr('原系统代理已恢复。'),
      tun:state.tun ? tr('TUN 已开启。') : tr('TUN 已关闭。'),
      start:tr('本机代理已开启。'),stop:tr('本机代理已关闭。'),restart:tr('Mihomo 内核已重启。')
    }[action]
    trayNotice(message || tr('已选择「') + (state.current.key==='auto' ? tr('自动选择') : nodeLabel(state.current.name)) + tr('」') +
      (!state.running ? tr('，开启代理后使用。') : state.mode === 'direct' ? tr('，当前仍为直连。') : tr('。')))
  } catch { trayNotice(tr('操作未完成，请检查代理状态。'),true) }
  finally { updateTray() }
}

async function traySubscription(id) {
  try {
    const result = id==='auto' ? await runSubscription('strategy',subscriptions.strategy()) : await runSubscription('activate',id)
    if (result.error) return trayNotice(result.error,true)
    window?.webContents.send('subscriptions:changed',{activeId:result.activeId})
    if (result.warning) return trayNotice(result.warning,true)
    const state = vpn.state()
    const previous = state.running && state.current && state.current.subscriptionId!==id
    trayNotice(tr('已选择「')+(id==='auto' ? tr('自动选择') : subscriptions.active().name)+tr('」')+(previous ? tr('，切换节点前继续使用原线路。') : tr('。')))
  } catch { trayNotice(tr('切换订阅失败。'),true) }
  finally { updateTray() }
}

function syncWindowTheme() {
  if (window && !window.isDestroyed()) window.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#1c1c1c' : '#f7f7f7')
}
ipcMain.on('ui:theme', (event, theme) => {
  if (!trusted(event) || !['light','dark','system'].includes(theme)) return
  nativeTheme.themeSource = theme
  syncWindowTheme()
})

function sendWindowState() {
  if (window && !window.isDestroyed()) {
    window.webContents.send('window:maximized', window.isMaximized())
  }
}

ipcMain.handle('about:open', (event, destination) => {
  if (!trusted(event) || !window.isVisible()) throw Error(tr('窗口不可用'))
  if (destination === 'github') return desktopShell.openExternal(homepage)
  if (destination === 'email') return desktopShell.openExternal('mailto:' + author.email)
  throw Error(tr('未知链接'))
})

// Native draggable regions swallow hover events on the interactive traffic chart.
let chartDrag
ipcMain.on('window:drag', (event, phase) => {
  if (!trusted(event) || !window.isVisible() || window.isFullScreen()) return
  if (phase === 'end') { chartDrag = null; return }
  const cursor = screen.getCursorScreenPoint()
  if (phase === 'start') {
    const bounds = window.getBounds()
    const normal = window.isMaximized() ? window.getNormalBounds() : bounds
    chartDrag = { x:Math.round((cursor.x - bounds.x) * normal.width / bounds.width),
      y:cursor.y - bounds.y, width:normal.width, height:normal.height, cursor }
  } else if (phase === 'move' && chartDrag) {
    if (window.isMaximized()) {
      if (Math.hypot(cursor.x - chartDrag.cursor.x, cursor.y - chartDrag.cursor.y) < 4) return
      window.unmaximize()
    }
    // Re-reading the size on each move accumulates fractional DPI rounding on Windows.
    const {x,y,width,height} = chartDrag
    window.setBounds({x:cursor.x-x, y:cursor.y-y, width, height})
  }
})

ipcMain.on('window:action', (event, action) => {
  if (!trusted(event)) return
  switch (action) {
    case 'state': sendWindowState(); break
    case 'minimize': window.minimize(); break
    case 'toggle-maximize':
      if (window.isMaximized()) window.unmaximize()
      else window.maximize()
      break
    case 'close': window.close(); break
  }
})

function handle(name, fn) {
  ipcMain.handle(name, async (event, ...args) => {
    if (!trusted(event)) throw new Error(tr('来源无效'))
    if (busy) throw new Error(tr('上一次操作尚未完成'))
    busy = true
    try { return await fn(...args) } finally { busy = false }
  })
}

handle('network:list', async () => {
  if (process.platform !== 'win32') throw new Error(tr('仅支持 Windows'))
  adapters = []
  const result = await run('list.ps1', [], 30000)
  adapters = JSON.parse(result.replace(/^\uFEFF/, ''))
  return adapters
})

handle('network:apply', async (id, form) => {
  const { prepare } = await import('./config.mjs')
  const payload = prepare(adapters.find(a => a.id === id), form)
  const progress = await openProgress(stage => {
    if (window && !window.isDestroyed()) window.webContents.send('network:stage', stage)
  })
  payload.progress = progress.name
  payload.dark = nativeTheme.shouldUseDarkColors
  payload.english = trayState.language === 'en'
  const data = Buffer.from(JSON.stringify(payload)).toString('base64')
  try {
    await run('elevate.ps1', ['-Payload', data])
    return { ok: true, message: tr('已保留新的网络配置。') }
  } catch (error) {
    return { ok: false, message: outcomes[error.code] || tr('无法确认操作结果，请检查 Windows 网络设置。') }
  } finally {
    progress.close()
  }
})

function showWindow() {
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

let iconMode = ''
function updateTray() {
  if (!tray || tray.isDestroyed()) return
  const state = trayState
  const connection = vpn.state()
  const variant = connection.tun ? '-tun' : connection.system ? '-system' : connection.running ? '-active' : ''
  if (iconMode !== variant) {
    const suffix = variant + '.ico'
    tray.setImage(path.join(__dirname, 'assets', 'tray' + suffix))
    if (window && !window.isDestroyed()) window.setIcon(path.join(__dirname, 'assets', 'manta' + suffix))
    iconMode = variant
  }
  const mode = connection.tun ? tr('TUN 已开启') : connection.system ? tr('系统代理已开启')
    : connection.running ? tr('仅本机代理') : tr('代理未开启')
  tray.setToolTip([productName, mode, state.status].filter(Boolean).join(' · '))
  const shortcuts = profileMenu(state, adapters, item => {
    if (state !== trayState || busy || !window || window.isDestroyed()) return
    window.webContents.send('tray:action', item)
  })
  const active = subscriptions.active()
  const views = subscriptions.views()
  const folders = [
    [tr('应用目录'),path.dirname(process.execPath)], [tr('数据目录'),app.getPath('userData')],
    [tr('内核目录'),path.join(root,'core')]
  ].map(([label,folder])=>({label,click:async()=>{
    if (await desktopShell.openPath(folder)) trayNotice(tr('无法打开')+label+tr('。'),true)
  }}))
  tray.setContextMenu(Menu.buildFromTemplate(trayMenu({
    state:connection, activeId:active?.id, views, shortcuts, folders,
    nodeViews:active?.id==='auto' ? includedPlans(views,subscriptions.strategy().excludedSubscriptions) : active ? [active] : [],
    run:trayVpn, activate:traySubscription, quit:()=>app.quit(),
    openPage(page) {
      showWindow()
      window?.webContents.send('tray:page',page)
    },
    lightweight, toggleLight() {
      lightweight = !lightweight
      updateTray()
      trayNotice(lightweight ? tr('轻量模式已开启，后台流量采样降至每 5 秒一次。') : tr('轻量模式已关闭。'))
    },
    copyEnv() {
      const {port,running} = vpn.state()
      if (!running || !port) return trayNotice(tr('代理端口未启动。'),true)
      const url = 'http://127.0.0.1:' + port
      clipboard.writeText('$env:HTTP_PROXY="' + url + '"\r\n$env:HTTPS_PROXY="' + url + '"')
      trayNotice(tr('已复制 PowerShell 代理环境变量。'))
    }
  })))
}

ipcMain.on('tray:state', (event, state) => {
  if (!trusted(event) || !Array.isArray(state?.groups) || typeof state.status !== 'string') return
  trayState = state
  setLanguage(state.language)
  updateTray()
})

ipcMain.on('tray:result', (event, message) => {
  if (!trusted(event) || !tray || typeof message !== 'string') return
  if (!window.isVisible() || window.isMinimized()) {
    tray.displayBalloon({ title: productName, content: message, noSound: true })
  }
})

function createTray() {
  tray = new Tray(path.join(__dirname, 'assets', 'tray.ico'))
  tray.on('click', showWindow)
  tray.on('balloon-click', showWindow)
  updateTray()
}

function createWindow() {
  window = new BrowserWindow({
    title: productName, icon: path.join(__dirname, 'assets', 'manta.ico'),
    width: 1136, height: 802, minWidth: 680, minHeight: 560,
    backgroundColor: '#f7f7f7', show: false, autoHideMenuBar: true,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  })
  window.setMenu(null)
  window.webContents.on('before-input-event',(event,key)=>{
    if (key.type==='keyDown' && key.control && !key.alt && !key.shift && key.code==='KeyQ') {
      event.preventDefault()
      app.quit()
    }
  })
  window.on('maximize', sendWindowState)
  window.on('unmaximize', sendWindowState)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.once('ready-to-show', () => window.show())
  window.on('query-session-end', ()=>app.quit())
  window.on('close', event => {
    if (quitting || !tray || tray.isDestroyed()) return
    event.preventDefault()
    window.hide()
  })
  window.on('closed', () => { window = null })
  return window.loadURL(pageURL)
}

const ownsLock = app.requestSingleInstanceLock()
if (!ownsLock) app.quit()
else {
  app.on('second-instance', showWindow)
  for (const signal of ['SIGINT','SIGBREAK','SIGTERM']) process.on(signal,()=>app.quit())
  app.whenReady().then(async () => {
    nativeTheme.on('updated', syncWindowTheme)
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, reply) => reply(false))
    if (development) await startDevServer()
    createTrafficWindow({trusted, pageURL, showWindow, getState:()=>vpn.state(), run:trayVpn, send:(...args)=>{
      if (window && !window.isDestroyed()) window.webContents.send('desktop-traffic:event',...args)
    }})
    // Only the lock owner may recover an interrupted session. Leave the
    // manual recovery control available if ownership cannot be verified.
    await systemProxy.recover({automatic:true}).catch(()=>{})
    await vpn.initializePort()
    await tunHelper.refresh()
    // Warm the elevated helper in the background so the next TUN toggle is fast.
    if (tunHelper.ready) tunHelper.warm().catch(() => {})
    await createWindow()
    createTray()
  }).catch(error => {
    console.error(error)
    dialog.showErrorBox(tr('无法启动 ') + productName, error.message)
    app.quit()
  })
}
let shutdownTask
app.on('before-quit', event => {
  if (!ownsLock || quitting) return
  event.preventDefault()
  if (shutdownTask) return
  updates.stop()
  shutdownTask = vpn.shutdown().catch(error => dialog.showErrorBox(tr('请检查 Windows 代理'), error.message))
    .then(() => tunHelper.stopService().catch(() => {}))
    .finally(() => {
      quitting = true
      app.quit()
    })
})
app.on('will-quit', () => {
  tray?.destroy()
  devServer?.close()
})
app.on('window-all-closed', () => app.quit())
