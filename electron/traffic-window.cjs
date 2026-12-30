const { app, BrowserWindow, ipcMain, nativeTheme, screen, Menu } = require('electron')
const { execFile } = require('node:child_process')
const os = require('node:os')
const path = require('node:path')
const { tr } = require('./language.cjs')

const small = {width:91,height:64}
const large = {width:272,height:166}
const edgeGap = 8
const nativeGlass = process.platform==='win32' && Number(os.release().split('.')[2])>=22621

// Electron's hasShadow flag doesn't adjust the Windows acrylic shadow.
// Apply the native frame before the first paint and after theme changes.
function prepareShadow(view) {
  if (!nativeGlass) return
  const handle = view.getNativeWindowHandle().readBigUInt64LE().toString()
  return new Promise(resolve=>{
    const mode = nativeTheme.shouldUseDarkColors ? '--dark' : '--light'
    const args = [handle,String(process.pid),mode]
    execFile(path.join(__dirname,'native','widget-corners.exe'),args,
      {windowsHide:true,timeout:1500},error=>{
        if (error && !view.isDestroyed()) {
          console.warn('Using default widget material:',error.message)
          try { view.setBackgroundMaterial('acrylic') }
          catch (fallback) { console.warn('Widget material unavailable:',fallback.message) }
        }
        resolve()
      })
  })
}

function inset(area) {
  return {x:area.x+edgeGap,y:area.y+edgeGap,width:area.width-2*edgeGap,height:area.height-2*edgeGap}
}

function widgetBounds(anchor, workArea, size, scale=1) {
  const area = inset(workArea)
  const width = Math.round(size.width*scale), height = Math.round(size.height*scale)
  const clamp = (p,start,span,extent) => Math.max(start,Math.min(start+span-extent,Math.round(p-extent/2)))
  return {x:clamp(anchor.x,area.x,area.width,width),y:clamp(anchor.y,area.y,area.height,height),width,height}
}

function pickerBounds(box, workArea, count) {
  const area = inset(workArea)
  const gap = 8
  const below = area.y + area.height - box.y - box.height - gap
  const above = box.y - area.y - gap
  const wanted = Math.min(count,8)*36+12
  const down = below>=wanted || below>=above
  const height = Math.min(wanted,Math.max(above,below))
  if (height<48) return
  const width = Math.min(large.width,area.width)
  const x = Math.max(area.x,Math.min(box.x,area.x+area.width-width))
  return {x,y:down ? box.y+box.height+gap : box.y-gap-height,width,height}
}

// Accept only the switch shown by the widget, and recheck it against live state.
function powerCommand(state, method, request) {
  const active = state.tun ? 'tun' : state.system ? 'system' : state.running ? 'local' : null
  const kind = active || method
  const turnOn = !active
  if (!request || state.action || request.kind!==kind || request.on!==turnOn) return
  if (kind==='tun') return ['tun',turnOn]
  if (kind==='system') return [active ? 'disable' : 'enable']
  if (active==='local') return ['stop']
}

function createTrafficWindow({trusted, pageURL, showWindow, send, getState, run}) {
  const url = pageURL + '?desktop-traffic'
  const listURL = pageURL + '?desktop-nodes'
  let widget, picker, data, anchor, drag, timer, rect, startupTimer, frameReady
  let expanded=false, ready=false, listReady=false, quitting=false, closing=false, switching=false

  // The OS material and content share one HWND, including during resize.
  function surface(box, parent) {
    const view = new BrowserWindow({
      ...box, parent, frame:false, show:false, skipTaskbar:true, alwaysOnTop:true,
      resizable:false, maximizable:false, minimizable:false, fullscreenable:false, thickFrame:!nativeGlass,
      backgroundColor:'#00000000', backgroundMaterial:'none',
      webPreferences:{preload:path.join(__dirname,'traffic-preload.cjs'), partition:'manta-traffic',
        sandbox:true, contextIsolation:true, nodeIntegration:false}
    })
    view.setMenu(null)
    if (nativeGlass) {
      const refreshTheme = () => setImmediate(()=>{
        if (!view.isDestroyed()) prepareShadow(view)
      })
      nativeTheme.on('updated',refreshTheme)
      view.once('closed',()=>nativeTheme.off('updated',refreshTheme))
    }
    view.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    view.webContents.on('will-navigate', event=>event.preventDefault())
    return view
  }

  function publish() {
    if (!ready || !widget || widget.isDestroyed() || closing) return
    const {choices,...snapshot} = data
    widget.webContents.send('widget:data',{...snapshot,canChoose:!switching && !data.automatic && !!choices.length,
      choosing:!!picker, switching},expanded)
    if (listReady && picker) {
      const {theme,language,animations,simple,glow,radius} = data
      picker.webContents.send('widget:data',{choices,theme,language,animations,simple,glow,radius},false)
    }
  }
  function dismissPicker() {
    if (!picker) return
    const old = picker
    picker = null
    listReady = false
    if (!old.isDestroyed()) old.destroy()
    publish()
  }
  function showPicker() {
    if (picker) return dismissPicker()
    if (!expanded || !data || data.automatic || !data.choices.length || switching) return
    // A quick click may arrive before expansion has finished.
    if (rect.width!==large.width || rect.height!==large.height) layout()
    const box = widget.getBounds()
    const target = pickerBounds(box,screen.getDisplayMatching(box).workArea,data.choices.length)
    if (!target) return
    const view = picker = surface(target,widget)
    const shadow = prepareShadow(view)
    publish()
    view.once('ready-to-show',async ()=>{
      await shadow
      if (view!==picker) return
      view.setBounds(target)
      view.show()
      view.focus()
    })
    // Windows moves focus before delivering a second click on the node button.
    // Let that click dismiss the existing list instead of opening another one.
    view.on('blur',()=>setTimeout(()=>{
      if (picker===view && !view.isFocused()) dismissPicker()
    },120))
    view.once('closed',()=>{ if (picker===view) dismissPicker() })
    view.loadURL(listURL).catch(()=>{ if (picker===view) dismissPicker() })
  }

  function bounds(size, scale=1) {
    return widgetBounds(anchor,screen.getDisplayNearestPoint(anchor).workArea,size,scale)
  }
  function layout(duration=0) {
    if (!widget) return
    clearTimeout(timer)
    const from = rect
    const to = bounds(expanded ? large : small,closing ? .78 : 1)
    const start = performance.now()
    function step() {
      const t = duration && data.animations && !data.simple ? Math.min(1,(performance.now()-start)/duration) : 1
      const eased = closing ? t*t : 1-(1-t)**3
      // Never feed rounded physical pixel sizes back into the next frame.
      rect = {}
      for (const k of ['x','y','width','height']) rect[k]=Math.round(from[k]+(to[k]-from[k])*eased)
      widget.setBounds(rect)
      if (t<1) timer=setTimeout(step,16)
      else if (closing) close()
    }
    step()
  }
  function toggle() {
    if (!widget || closing) return
    dismissPicker()
    expanded = !expanded
    publish()
    layout(280)
  }
  function close() {
    clearTimeout(timer)
    clearTimeout(startupTimer)
    frameReady = false
    ready = false
    dismissPicker()
    const old = widget
    widget = data = drag = null
    closing = expanded = false
    if (old && !old.isDestroyed()) old.destroy()
  }
  function dismiss() {
    if (!widget || !ready || !widget.isVisible() || !data?.animations || data.simple) return close()
    if (closing) return
    closing = true
    dismissPicker()
    widget.webContents.send('widget:closing',true)
    layout(190)
  }
  function hide() {
    send('hide')
    dismiss()
  }
  function failed(error) {
    console.warn('Desktop widget failed to open:',error.message)
    close()
    send('failed')
  }
  // The first native paint may never arrive while hidden. Show once the
  // renderer has subscribed to data and the native frame is configured.
  function reveal() {
    if (!ready || !frameReady || closing || widget.isVisible()) return
    try {
      widget.showInactive()
      if (!widget.isVisible()) widget.show()
      widget.setAlwaysOnTop(true,'floating')
      layout(250)
      clearTimeout(startupTimer)
    } catch (error) { failed(error) }
  }
  async function open() {
    rect = bounds(small,data.animations && !data.simple ? .78 : 1)
    const view = widget = surface(rect)
    startupTimer = setTimeout(()=>failed(Error('Widget startup timed out')),15000)
    view.webContents.once('render-process-gone',(_,details)=>{
      if (widget===view) failed(Error(details.reason))
    })
    view.on('close',event=>{
      if (!quitting && widget===view) { event.preventDefault(); hide() }
    })
    view.on('closed', ()=>{ if (widget===view) { close(); send('hide') } })
    try {
      await Promise.all([prepareShadow(view),view.loadURL(url)])
      if (widget!==view) return
      frameReady = true
      reveal()
    } catch (error) { if (widget===view) failed(error) }
  }

  ipcMain.on('desktop-traffic:update',(event,next)=>{
    if (quitting || !trusted(event)) return
    if (!next) return dismiss()
    const previous = data
    data = next
    // Reset only on opening, including a reopen during the closing animation.
    if (!widget || closing) {
      expanded = false
      const main = BrowserWindow.fromWebContents(event.sender)
      const box = main.isMinimized() ? main.getNormalBounds() : main.getContentBounds()
      anchor = {x:box.x+Math.round(box.width/2),y:box.y+Math.round(box.height/2)}
    }
    if (!widget) return void open().catch(failed)
    if (closing) {
      closing=false
      drag=null
      widget.webContents.send('widget:closing',false)
      layout(200)
    }
    if (picker && (data.automatic || !data.choices.length ||
        previous.choices[0]?.id!==data.choices[0]?.id)) dismissPicker()
    publish()
  })
  function from(event,view,address) {
    return view && !view.isDestroyed() && event.senderFrame===view.webContents.mainFrame && event.senderFrame.url===address
  }
  ipcMain.on('widget:action',(event,action,value)=>{
    if (closing || quitting) return
    if (from(event,picker,listURL)) {
      if (action==='ready') { listReady=true; publish() }
      if (action==='select' && expanded && !data.automatic && data.choices.some(n=>n.id===value && !n.selected)) send('select',value)
      if (action==='select' || action==='dismiss') dismissPicker()
      return
    }
    if (!from(event,widget,url)) return
    if (action==='ready') { ready=true; publish(); reveal() }
    if (action==='toggle') toggle()
    if (action==='choices') showPicker()
    if (action==='power' && expanded && !switching && !data.busy) {
      const command = powerCommand(getState(),data.method,value)
      if (!command) return
      dismissPicker()
      switching=true
      publish()
      run(...command).finally(()=>{ switching=false; publish() })
    }
    if (action==='measure' && !switching && data.canTest) send('measure')
    if (action==='menu') Menu.buildFromTemplate([
      {label:expanded ? tr('收起实时流量') : tr('展开实时流量'), click:toggle},
      {label:'Manta', click:showWindow},
      {label:tr('关闭'), click:hide}
    ]).popup({window:widget})
    if (action==='start') {
      dismissPicker()
      const {x,y} = screen.getCursorScreenPoint()
      const box = bounds(expanded ? large : small)
      drag = {dx:box.x+Math.floor(box.width/2)-x, dy:box.y+Math.floor(box.height/2)-y}
    }
    if (drag && action==='move') {
      const point = screen.getCursorScreenPoint()
      anchor = {x:Math.round(point.x+drag.dx),y:Math.round(point.y+drag.dy)}
      layout()
    }
    if (action==='end') drag=null
  })
  function reposition() { dismissPicker(); layout() }
  screen.on('display-removed',reposition)
  screen.on('display-metrics-changed',reposition)
  app.once('before-quit',()=>{ quitting=true; close() })
}
module.exports = {createTrafficWindow, widgetBounds, pickerBounds, powerCommand}
