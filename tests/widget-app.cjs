// Electron entry for desktop-traffic.cjs. Substitute only the switch's backend,
// so even clicks while the main window is hidden cannot change Windows settings.
const { BrowserWindow, app } = require('electron')
const traffic = require('../electron/traffic-window.cjs')
const create = traffic.createTrafficWindow
globalThis.powerCalls = []
globalThis.proxyState = {running:true,system:true,testing:[],mode:'global',port:7890,
  current:{subscriptionId:'demo',name:'新加坡 02',key:'sg'}}
traffic.createTrafficWindow = options=>create({...options,
  getState:()=>globalThis.proxyState,
  async run(action, value) {
    globalThis.powerCalls.push([action,value])
    const tun = action==='tun' && value
    const system = action==='enable'
    const state = globalThis.proxyState = {...globalThis.proxyState,tun,system,running:!!(tun || system)}
    const main = BrowserWindow.getAllWindows().find(w=>!w.webContents.getURL().includes('?desktop-'))
    main.webContents.send('vpn:event',{state})
  }
})
globalThis.sizes=[]
app.on('browser-window-created',(_,w)=>{
  w.on('resize',()=>{
    if (w.webContents.getURL().endsWith('?desktop-traffic')) globalThis.sizes.push(w.getBounds().width)
  })
})
require('../electron/main.cjs')
