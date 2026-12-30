const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktopTraffic', {
  update: data => ipcRenderer.send('desktop-traffic:update', data),
  listen: callback => {
    const listener = (_event, ...args) => callback(...args)
    ipcRenderer.on('desktop-traffic:event', listener)
    return () => ipcRenderer.removeListener('desktop-traffic:event', listener)
  }
})
contextBridge.exposeInMainWorld('windowControls', {
  onNavigate: callback => {
    const listener = (_event, page) => callback(page)
    ipcRenderer.on('tray:page', listener)
    return () => ipcRenderer.removeListener('tray:page', listener)
  },
  openAboutLink: destination => ipcRenderer.invoke('about:open', destination),
  drag: phase => ipcRenderer.send('window:drag', phase),
  minimize: () => ipcRenderer.send('window:action', 'minimize'),
  toggleMaximize: () => ipcRenderer.send('window:action', 'toggle-maximize'),
  close: () => ipcRenderer.send('window:action', 'close'),
  onMaximized: callback => {
    const listener = (_event, value) => callback(value)
    ipcRenderer.on('window:maximized', listener)
    ipcRenderer.send('window:action', 'state')
    return () => ipcRenderer.removeListener('window:maximized', listener)
  }
})

contextBridge.exposeInMainWorld('subscriptions', {
  list: () => ipcRenderer.invoke('subscriptions', 'list'),
  activate: id => ipcRenderer.invoke('subscriptions', 'activate', id),
  strategy: settings => ipcRenderer.invoke('subscriptions','strategy',settings),
  rules: id => ipcRenderer.invoke('subscriptions', 'rules', id),
  import: (url, name) => ipcRenderer.invoke('subscriptions', 'import', { url, name }),
  refresh: id => ipcRenderer.invoke('subscriptions', 'refresh', id),
  remove: id => ipcRenderer.invoke('subscriptions', 'remove', id),
  details: id => ipcRenderer.invoke('subscriptions', 'details', id),
  edit: options => ipcRenderer.invoke('subscriptions', 'edit', options),
  onChange: callback => {
    const listener = (_event, data) => callback(data)
    ipcRenderer.on('subscriptions:changed', listener)
    return () => ipcRenderer.removeListener('subscriptions:changed', listener)
  }
})

contextBridge.exposeInMainWorld('vpn', {
  info: () => ipcRenderer.invoke('vpn:info'),
  ports: () => ipcRenderer.invoke('vpn:ports'),
  port: value => ipcRenderer.invoke('vpn:command', 'port', value),
  diagnose: (kind, host) => ipcRenderer.invoke('vpn:diagnose', kind, host),
  status: () => ipcRenderer.invoke('vpn:command', 'status'),
  mode: mode => ipcRenderer.invoke('vpn:command', 'mode', mode),
  tun: enable => ipcRenderer.invoke('vpn:command', 'tun', enable),
  tunInit: () => ipcRenderer.invoke('vpn:command', 'tun-init'),
  tunClear: () => ipcRenderer.invoke('vpn:command', 'tun-clear'),
  disconnect: id => ipcRenderer.invoke('vpn:command', 'disconnect', id),
  start: () => ipcRenderer.invoke('vpn:command', 'start'),
  restart: () => ipcRenderer.invoke('vpn:command', 'restart'),
  stop: () => ipcRenderer.invoke('vpn:command', 'stop'),
  select: key => ipcRenderer.invoke('vpn:command', 'select', key),
  delay: keys => ipcRenderer.invoke('vpn:command', 'delay', keys),
  cancel: () => ipcRenderer.invoke('vpn:command', 'cancel'),
  enable: () => ipcRenderer.invoke('vpn:command', 'enable'),
  disable: () => ipcRenderer.invoke('vpn:command', 'disable'),
  recover: () => ipcRenderer.invoke('vpn:command', 'recover'),
  onEvent: callback => {
    const listener = (_event, data) => callback(data)
    ipcRenderer.on('vpn:event', listener)
    return () => ipcRenderer.removeListener('vpn:event', listener)
  }
})

contextBridge.exposeInMainWorld('network', {
  setTray: state => ipcRenderer.send('tray:state', state),
  onTrayAction: callback => {
    const listener = (_event, item) => callback(item)
    ipcRenderer.on('tray:action', listener)
    return () => ipcRenderer.removeListener('tray:action', listener)
  },
  trayResult: message => ipcRenderer.send('tray:result', message),
  setTheme: theme => ipcRenderer.send('ui:theme', theme),
  onProgress: callback => {
    const listener = (_event, stage) => callback(stage)
    ipcRenderer.on('network:stage', listener)
    return () => ipcRenderer.removeListener('network:stage', listener)
  },
  list: () => ipcRenderer.invoke('network:list'),
  apply: (id, config) => ipcRenderer.invoke('network:apply', id, config)
})
