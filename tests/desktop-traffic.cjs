const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Exercise the native window with an isolated profile and synthetic IPC samples.
async function test() {
  fs.mkdirSync('test-results',{recursive:true})
  const profile = fs.mkdtempSync(path.resolve('test-results/widget-'))
  const app = await _electron.launch({executablePath:require('electron'),
    args:['--user-data-dir='+profile,path.resolve('tests/widget-app.cjs')]})
  try {
    await app.evaluate(({dialog})=>{
      globalThis.widgetErrors=[]
      dialog.showErrorBox=(title,detail)=>globalThis.widgetErrors.push([title,detail])
    })
    const main = await app.firstWindow()
    main.setDefaultTimeout(10000)
    app.on('window',page=>page.on('pageerror',e=>console.error(e.message)))
    await main.locator('.splash').waitFor({state:'detached',timeout:35000})
    await app.evaluate(({ipcMain})=>{
      ipcMain.removeHandler('subscriptions')
      ipcMain.handle('subscriptions',()=>({activeId:'demo',items:[{id:'demo',name:'测试',revision:'v1',
        nodes:[{name:'日本东京 06',key:'jp'},{name:'新加坡 02',key:'sg'},{name:'香港 03',key:'hk'},
          ...Array.from({length:32},(_,i)=>({name:'测试节点 '+i,key:'demo-'+i}))]}]}))
    })
    const assertCentered = async ()=>{
      const [main,widget] = await app.evaluate(({BrowserWindow})=>{
        const windows = BrowserWindow.getAllWindows()
        return [windows.find(w=>!w.webContents.getURL().includes('?desktop-')).getContentBounds(),
          windows.find(w=>w.webContents.getURL().endsWith('?desktop-traffic')).getBounds()]
      })
      for (const [axis,size] of [['x','width'],['y','height']]) {
        assert.ok(Math.abs(main[axis]+main[size]/2-widget[axis]-widget[size]/2)<=2, JSON.stringify({main,widget}))
      }
    }
    // A valid legacy drag position must not override the center of Manta.
    await main.evaluate(()=>localStorage.setItem('manta.desktopPosition',JSON.stringify({x:90,y:60})))
    await main.reload()
    await main.getByRole('button',{name:'界面设置',exact:true}).click()
    const enabled = main.getByRole('checkbox',{name:'桌面悬浮窗',exact:true})
    assert.equal(await enabled.isChecked(),false)
    const launch = async ()=>{
      const opened = app.waitForEvent('window',{timeout:8000})
      await enabled.check()
      const pet = await opened
      pet.setDefaultTimeout(7000)
      await pet.locator('.pet:not(.open) canvas').waitFor()
      assert.equal(await pet.locator('.route').count(),0)
      assert.equal(await pet.locator('.dots').getAttribute('aria-expanded'),'false')
      assert.equal(await pet.evaluate(()=>!!(window.network || window.vpn || window.subscriptions)),false)
      return pet
    }
    const pet = await launch()
    await main.bringToFront()
    const bounds = ()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()
      .find(w=>w.webContents.getURL().endsWith('?desktop-traffic')).getBounds())
    await pet.waitForTimeout(350)
    const compact = await bounds()
    assert.ok(Math.abs(compact.width-91)<=2 && Math.abs(compact.height-64)<=2)
    await assertCentered()
    await app.evaluate(({BrowserWindow,ipcMain})=>{
      const main = BrowserWindow.getAllWindows().find(w=>!w.webContents.getURL().includes('?desktop-traffic'))
      ipcMain.removeHandler('vpn:command')
      globalThis.selected=[]
      ipcMain.handle('vpn:command',(_event,kind,input)=>{
        if (kind==='delay') return {key:input.keys[0],ms:87}
        if (kind==='select') {
          globalThis.selected.push(input)
          return {state:{running:true,system:true,testing:[],mode:'global',port:7890,
            current:{subscriptionId:'demo',name:'新加坡 02',key:input}}}
        }
        throw Error('Unexpected VPN command')
      })
      const time = Date.now()
      main.webContents.send('vpn:event',{state:{running:true,system:true,testing:[],mode:'global',port:7890,
        current:{name:'日本东京 06',key:'jp',subscriptionId:'demo'}},traffic:{time,up:31744,down:2380000,memory:54321000,
        history:Array.from({length:61},(_,i)=>({time:time-(60-i)*1000,
          up:500000*(1+Math.cos(i*.51))**2,down:300000*(1+Math.sin(i*.33))**2}))}})
    })
    await pet.waitForTimeout(950)
    const widths = await app.evaluate(()=>globalThis.sizes)
    assert.ok(widths.some(w=>w<compact.width-1),'scaled opening frames: '+widths)
    const singleSurface = async ()=>{
      assert.equal(await app.evaluate(({BaseWindow})=>BaseWindow.getAllWindows().length),2)
      const box = await pet.locator('.pet').boundingBox()
      const frame = await bounds()
      assert.ok(Math.abs(box.width-frame.width)<=2 && Math.abs(box.height-frame.height)<=2,
        JSON.stringify({box,frame}))
    }
    const capture = async name=>{
      await singleSurface()
      await pet.screenshot({path:'test-results/widget-'+name+'.png'})
    }
    await pet.evaluate(()=>{
      window.widths=[]
      new ResizeObserver(([entry])=>window.widths.push(entry.borderBoxSize[0].inlineSize))
        .observe(document.querySelector('.pet'))
    })
    async function checkTransition(width) {
      await pet.waitForFunction(w=>Math.abs(document.querySelector('.pet').getBoundingClientRect().width-w)<=2,width)
      await pet.waitForTimeout(160)
      const frames=await pet.evaluate(()=>window.widths.splice(0))
      assert.ok(frames.filter(w=>w>153 && w<271).length>=2,'intermediate widths: '+frames)
    }
    assert.equal(await pet.locator('body').innerText(),'')
    await capture('compact')
    await pet.locator('.dots').click()
    await checkTransition(272)
    await pet.locator('.route').getByText('日本东京 06').waitFor()
    assert.equal(await pet.locator('.node .lucide-chevron-down').count(),0)
    assert.ok(Math.abs((await bounds()).width-272)<=2)
    assert.equal(await pet.locator('.dismiss').count(),0)
    // Clear any automatic result so we also exercise the unmeasured button.
    await app.evaluate(({BrowserWindow})=>{
      const main = BrowserWindow.getAllWindows().find(w=>!w.webContents.getURL().includes('?desktop-'))
      main.webContents.send('vpn:event',{key:'jp',ms:undefined})
    })
    await pet.locator('.latency svg').waitFor()
    for (const name of ['node','latency']) {
      const button = pet.locator('.route .'+name)
      await button.hover()
      assert.ok(await button.evaluate(el=>{
        const box = el.getBoundingClientRect()
        const content = document.createRange()
        content.selectNodeContents(el)
        const inner = content.getBoundingClientRect()
        return inner.left-box.left>=5 && box.right-inner.right>=5 &&
          inner.top>box.top && inner.bottom<box.bottom
      }),name+' hover should leave space around its contents')
      await capture(name+'-hover')
    }
    await pet.locator('.latency').click()
    await pet.getByText('87 ms').waitFor()
    assert.ok(await pet.locator('.route').evaluate(row=>
      row.closest('.pet').getBoundingClientRect().bottom-row.getBoundingClientRect().bottom>=7))
    await capture('open')
    async function checkFrost(page) {
      const surface = page.locator('html[data-glass=frost] .desktop-glass.frost')
      await surface.waitFor()
      assert.equal(await page.locator('#glass-edge').count(),0)
      assert.equal(await main.locator('.desktop-lens').count(),0)
      const style = await surface.evaluate(el=>{
        const css=getComputedStyle(el)
        return [css.backgroundImage,css.boxShadow,css.borderRadius,css.backgroundColor]
      })
      // The native frame supplies the only rounded clip, including the acrylic.
      assert.deepEqual(style.slice(0,3),['none','none','0px'])
      return style[3]
    }
    await main.locator('html[data-glass=liquid]').waitFor()
    await checkFrost(pet)
    const openList = async ()=>{
      const opened = app.waitForEvent('window',{timeout:5000})
      await pet.locator('.node').click()
      const popup = await opened
      popup.setDefaultTimeout(5000)
      await popup.locator('.choices button[aria-current=true]').waitFor()
      assert.equal(await checkFrost(popup),await checkFrost(pet))
      assert.ok(popup.url().endsWith('?desktop-nodes'))
      assert.equal(await pet.locator('.choices').count(),0)
      assert.ok(await pet.locator('.dots canvas').isVisible())
      const a = await bounds()
      const b = await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()
        .find(w=>w.webContents.getURL().endsWith('?desktop-nodes')).getBounds())
      assert.ok(a.y+a.height<b.y || b.y+b.height<a.y, JSON.stringify({a,b}))
      return popup
    }
    const first = await openList()
    assert.ok(await first.locator('.picker-scroll').evaluate(el=>el.scrollHeight>el.clientHeight))
    await first.keyboard.press('ArrowDown')
    assert.equal(await first.locator(':focus .option-name').innerText(),'新加坡 02')
    await first.screenshot({path:'test-results/widget-chooser.png'})
    await first.keyboard.press('Escape').catch(error=>{ if (!first.isClosed()) throw error })
    await pet.locator('.node[aria-expanded=false]').waitFor()
    await singleSurface()
    const list = await openList()
    await list.locator('.choices').getByText('新加坡 02').click()
    await pet.locator('.node').getByText('新加坡 02').waitFor()
    assert.deepEqual(await app.evaluate(()=>globalThis.selected),['sg'])
    await singleSurface()
    const power = pet.getByRole('switch')
    assert.equal(await power.getAttribute('aria-checked'),'true')
    await power.click()
    await pet.locator('.proxy-switch[aria-checked=false]').waitFor()
    await main.getByRole('button',{name:'连接管理',exact:true}).click()
    await main.locator('.method button').getByText('TUN',{exact:true}).first().click()
    await pet.locator('.proxy-switch[data-proxy=tun]').waitFor()
    await power.click()
    await pet.locator('.proxy-switch[data-proxy=tun][aria-checked=true]').waitFor()
    await power.click()
    await pet.locator('.proxy-switch[aria-checked=false]').waitFor()
    await main.locator('.method button').getByText('系统代理',{exact:true}).first().click()
    await pet.locator('.proxy-switch[data-proxy=system]').waitFor()
    await power.click()
    await pet.locator('.proxy-switch[aria-checked=true]').waitFor()
    assert.deepEqual(await app.evaluate(()=>globalThis.powerCalls.map(([name,value])=>[name,value ?? null])),
      [['disable',null],['tun',true],['tun',false],['enable',null]])
    await main.getByRole('button',{name:'界面设置',exact:true}).click()
    await main.getByRole('button',{name:'深色',exact:true}).click()
    await main.getByRole('button',{name:'毛玻璃',exact:true}).click()
    await pet.locator('html[data-theme=dark][data-glass=frost]').waitFor()
    const tint=await checkFrost(pet)
    await main.getByRole('button',{name:'液态玻璃',exact:true}).click()
    await main.locator('html[data-glass=liquid]').waitFor()
    assert.equal(await checkFrost(pet),tint)
    await main.evaluate(()=>window.windowControls.close())
    assert.equal(await checkFrost(pet),tint)
    const pending = await openList()
    assert.ok(await pending.locator('html[data-theme=dark][data-glass=frost]').count())
    await app.evaluate(({BrowserWindow})=>{
      const pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('?desktop-traffic'))
      if (!pet.isVisible() || !pet.isAlwaysOnTop()) throw Error('Widget visible='+pet.isVisible()+' topmost='+pet.isAlwaysOnTop())
      const main=BrowserWindow.getAllWindows().find(w=>!w.webContents.getURL().includes('?desktop-'))
      main.webContents.send('subscriptions:changed',{activeId:'auto'})
      main.webContents.send('vpn:event',{state:{running:true,system:true,testing:[],mode:'global',port:7890,
        current:{key:'auto'},autoNode:{name:'香港 03',key:'hk',alive:false}}})
    })
    await pet.getByText('超时').waitFor()
    await pet.getByText('香港 03').waitFor()
    assert.ok(await pet.locator('.node').isDisabled())
    await singleSurface()
    await pet.evaluate(()=>window.trafficWidget.action('select','1-0'))
    assert.deepEqual(await app.evaluate(()=>globalThis.selected),['sg'])
    await capture('frost')
    await power.click()
    await pet.locator('.proxy-switch[aria-checked=false]').waitFor()
    assert.equal(await app.evaluate(()=>globalThis.powerCalls.at(-1)[0]),'disable')
    await pet.locator('.dots').click()
    await checkTransition(91)
    await pet.locator('.pet:not(.open)').waitFor()
    assert.equal(await checkFrost(pet),tint)
    await pet.waitForFunction(w=>Math.abs(innerWidth-w)<=2,compact.width)
    assert.deepEqual(await bounds(),compact)
    // Interrupt in both directions, then allow the last transition to settle.
    for (let step=0;step<6;step++) {
      await pet.evaluate(()=>window.trafficWidget.action('toggle'))
      await pet.waitForTimeout(75)
    }
    await pet.waitForTimeout(450)
    assert.deepEqual(await bounds(),compact)
    await singleSurface()
    await app.evaluate(({screen,ipcMain})=>{
      screen.getCursorScreenPoint=()=>({x:400,y:300})
      globalThis.dragEvents=[]
      ipcMain.on('widget:action',(_event,action)=>globalThis.dragEvents.push(action))
    })
    const card=await pet.locator('.pet').boundingBox()
    await pet.mouse.move(card.x+46,card.y+32)
    await pet.mouse.down()
    await pet.waitForTimeout(120)
    await app.evaluate(({screen})=>{ screen.getCursorScreenPoint=()=>({x:200,y:140}) })
    await pet.mouse.move(card.x+26,card.y+20,{steps:3})
    await pet.mouse.up()
    await pet.waitForTimeout(350)
    const moved = await bounds()
    const actions = await app.evaluate(()=>globalThis.dragEvents)
    assert.deepEqual(await app.evaluate(()=>globalThis.widgetErrors),[])
    assert.ok(actions.includes('move'),JSON.stringify({actions,compact,moved}))
    // At 125% DPI, rounding both edges to physical pixels can add one DIP.
    assert.ok(Math.abs(moved.width-compact.width)<=1,JSON.stringify(moved))
    assert.ok(Math.abs(moved.width-91)<=2)
    assert.ok(moved.x<compact.x,JSON.stringify({actions,compact,moved}))
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()
      .find(w=>!w.webContents.getURL().includes('?desktop-traffic')).show())
    await app.evaluate(()=>{globalThis.sizes=[]})
    await enabled.uncheck()
    await pet.waitForEvent('close',{timeout:3000}).catch(()=>assert.ok(pet.isClosed()))
    const closingWidths = await app.evaluate(()=>globalThis.sizes)
    assert.ok(closingWidths.at(-1)<closingWidths[0],'scaled closing frames: '+closingWidths)
    assert.equal(await app.evaluate(({BaseWindow})=>BaseWindow.getAllWindows().length),1)
    await app.evaluate(({BrowserWindow})=>{
      const main=BrowserWindow.getAllWindows()[0]
      const [x,y]=main.getPosition()
      main.setPosition(x+68,y+30)
    })
    const again = await launch()
    await again.waitForTimeout(350)
    await assertCentered()
    await again.locator('.dots').click()
    await app.evaluate(({Menu})=>{
      Menu.prototype.popup=function() { this.items.at(-1).click() }
    })
    await again.locator('.dots').click({button:'right'})
    await main.waitForFunction(()=>localStorage.getItem('manta.desktopTraffic')==='off')
    await again.waitForEvent('close',{timeout:3000}).catch(()=>assert.ok(again.isClosed()))
    assert.equal(await enabled.isChecked(),false)
    // A hidden window can miss its first native paint. Also exercise stale
    // desktop coordinates after unplugging a monitor.
    await main.evaluate(()=>localStorage.setItem('manta.desktopPosition',JSON.stringify({x:2**40,y:2**40})))
    await main.reload()
    await main.getByRole('button',{name:'界面设置',exact:true}).click()
    await app.evaluate(({app})=>{
      app.once('browser-window-created',(_,w)=>{
        w.webContents.once('did-start-loading',()=>w.removeAllListeners('ready-to-show'))
      })
    })
    const recovered = await launch()
    await recovered.waitForTimeout(400)
    assert.ok(await app.evaluate(({BrowserWindow,screen})=>{
      const w = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('?desktop-traffic'))
      const b = w.getBounds(), a = screen.getPrimaryDisplay().workArea
      return w.isVisible() && b.x>=a.x && b.y>=a.y && b.x+b.width<=a.x+a.width && b.y+b.height<=a.y+a.height
    }))
    await recovered.locator('.dots').click()
    await recovered.waitForFunction(()=>Math.abs(innerWidth-272)<=2)
    await enabled.evaluate(input=>input.click())
    await enabled.evaluate(input=>input.click())
    await recovered.locator('.pet:not(.open) canvas').waitFor()
    await recovered.waitForFunction(()=>Math.abs(innerWidth-91)<=2)
    assert.equal(await recovered.locator('.pet.closing').count(),0)
    await assertCentered()
    await app.evaluate(({BrowserWindow})=>{
      const w = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('?desktop-traffic'))
      w.webContents.emit('render-process-gone',{}, {reason:'simulated crash'})
    })
    await main.waitForFunction(()=>localStorage.getItem('manta.desktopTraffic')==='off')
    await main.getByText('桌面悬浮窗打开失败，请重新开启。').waitFor()
    const retry = await launch()
    await enabled.uncheck()
    await retry.waitForEvent('close',{timeout:3000}).catch(()=>assert.ok(retry.isClosed()))
    assert.deepEqual(await app.evaluate(()=>globalThis.widgetErrors),[])
    console.log('Desktop traffic widget OK')
  } finally {
    await app.close()
  }
}

test().catch(error=>{console.error(error);process.exitCode=1})
