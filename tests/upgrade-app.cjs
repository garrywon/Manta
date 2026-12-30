// Packaged by tests/upgrade.cjs in an isolated test directory.
const {app,BrowserWindow} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const log = text=>fs.appendFileSync(path.join(__dirname,'events.txt'),text+' ')
const kind = process.env.TEST_CASE
app.setPath('userData',__dirname)
if (!app.requestSingleInstanceLock()) app.exit()
let main, finished=false
app.on('second-instance',()=>{main.show();main.focus()})
app.whenReady().then(async()=>{
  main = new BrowserWindow({title:'Manta',frame:false,show:false})
  main.webContents.on('before-input-event',(event,key)=>{
    if (key.type==='keyDown' && key.control && key.code==='KeyQ') {
      event.preventDefault()
      log('shortcut')
      app.quit()
    }
  })
  if (kind==='current') main.on('query-session-end',()=>{log('query');app.quit()})
  main.on('close',event=>{
    if (!finished) { event.preventDefault(); main.hide() }
  })
  await main.loadURL('data:text/html,<title>Manta</title>')
  main.show()
  main.hide()
  const widget = new BrowserWindow({title:'Manta',frame:false,alwaysOnTop:true,width:91,height:64})
  widget.showInactive()
  log('ready')
  if (kind==='blocked') setInterval(()=>{
    if (fs.existsSync(path.join(__dirname,'finish'))) app.quit()
  },100)
  setTimeout(()=>app.exit(9),50000)
})
app.on('before-quit',event=>{
  if (finished) return
  event.preventDefault()
  setTimeout(()=>{
    if (fs.existsSync(path.resolve(__dirname,'../../updated.txt'))) app.exit(8)
    log('proxy-off core-stopped')
    finished = true
    app.quit()
  },450)
})
app.on('will-quit',()=>log('quit'))
