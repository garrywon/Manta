const { contextBridge, ipcRenderer } = require('electron')

// The desktop view has no subscription, network or proxy management APIs.
contextBridge.exposeInMainWorld('trafficWidget', {
  action: (name,value) => ipcRenderer.send('widget:action', name, value),
  ready: (receive, closing) => {
    ipcRenderer.on('widget:data', (_event, ...args) => receive(...args))
    ipcRenderer.on('widget:closing', (_event, value) => closing(value))
    ipcRenderer.send('widget:action', 'ready')
  }
})
