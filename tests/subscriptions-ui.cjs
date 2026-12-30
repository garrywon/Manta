const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const { once } = require('node:events')

// Loopback only, synthetic subscription data. Never apply any adapter or proxy setting.
async function test() {
  let hits = 0, changes = 0
  let fail = false, agent
  const server = http.createServer((req, res) => {
    if (req.url === '/core' && changes++ > 0) return res.end('proxies:\n  - {name: LoopB, type: http, server: 127.0.0.1, port: 44445}\n  - {name: LoopA, type: http, server: 127.0.0.1, port: 44446}\nrules:\n  - DOMAIN,local.example,DIRECT\n  - RULE-SET,remote,Media\n  - MATCH,Proxy\n  - DOMAIN,late.example,REJECT')
    if (req.url === '/core') return res.end('proxies:\n  - {name: LoopA, type: http, server: 127.0.0.1, port: 44444}\n  - {name: LoopB, type: http, server: 127.0.0.1, port: 44445}')
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: '/test?token=private-link' })
      return res.end()
    }
    if (req.url === '/plain') return res.end(Buffer.from('vless://00000000-0000-4000-8000-000000000002@host.example:443#Test').toString('base64'))
    if (!req.url.startsWith('/test?') || fail) {
      res.writeHead(403)
      return res.end()
    }
    agent = req.headers['user-agent']
    hits++
    res.setHeader('subscription-userinfo', 'upload=1073741824; download=' + hits * 4 * 1073741824 + '; total=21474836480; expire=1893456000')
    res.setHeader('profile-title', 'base64:' + Buffer.from('海岸线路').toString('base64'))
    res.end('proxies:\n' + ['香港 01','东京 02','新加坡 03','洛杉矶 04'].map((name, i) =>
      '  - {name: "' + name + '", server: edge' + i + '.example, port: 443, type: ' +
      ['vless','trojan','ss','hysteria2'][i] + ', uuid: "00000000-0000-4000-8000-000000000001", cipher: aes-128-gcm, password: private-password}').join('\n'))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  fs.mkdirSync('test-results', { recursive: true })
  const profile = fs.mkdtempSync(path.resolve('test-results/subscriptions-'))
  let app, page
  const launch = async () => {
    app = await _electron.launch({ executablePath: require('electron'), args: ['--user-data-dir=' + profile, path.resolve('.')] })
    assert.equal((await app.evaluate(({app}) => app.getPath('userData'))).toLowerCase(), profile.toLowerCase())
    // Synthetic proxy tests must never contact the public IP service.
    await app.evaluate(({ipcMain}) => {
      ipcMain.removeHandler('vpn:diagnose')
      ipcMain.handle('vpn:diagnose', () => ({ip:'192.0.2.1',country:'模拟位置'}))
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(9000)
    page.on('pageerror', err => console.error(err.message))
    await page.locator('.splash').waitFor({state:'detached',timeout:35000})
    await button('订阅管理').click()
    await page.emulateMedia({reducedMotion:'no-preference'})
    await page.evaluate(()=>{
      window.cardTransitions = []
      document.addEventListener('transitionrun', e=>{
        if (e.target.matches('.plan') && e.propertyName==='opacity') {
          window.cardTransitions.push(e.target.classList.contains('plan-enter-active') ? 'added' : 'removed')
        }
      })
    })
  }
  const button = name => page.getByRole('button', { name, exact:true })
  const capture = name => page.screenshot({ path:'test-results/' + name + '.png', animations:'disabled' })
  async function add(url) {
    await page.locator('.url-field input').fill(url)
    await button('导入').click()
    await page.waitForFunction(() => !document.querySelector('.import') || document.querySelector('[role=alert]'))
    const problem = await page.locator('[role=alert]').textContent({timeout:250}).catch(() => '')
    assert.equal(problem, '')
  }

  try {
    await launch()
    await button('界面设置').click()
    await button('顶部栏').click()
    // Focus the test window and wait for the new header to settle before
    // taking coordinates and starting the synthetic pointer capture.
    await page.bringToFront()
    const canvas = page.locator('.traffic-strip canvas')
    await canvas.hover()
    const chart = await canvas.boundingBox()
    // Playwright pointer events don't move the OS cursor. Supply screen coordinates
    // in the disposable Electron process and verify the real window displacement.
    const origin = await app.evaluate(({screen,BrowserWindow})=>{
      const win = BrowserWindow.getAllWindows()[0]
      const [x,y] = win.getPosition()
      globalThis.dragSize = win.getSize()
      const original = screen.getCursorScreenPoint
      globalThis.restoreCursor = ()=>{ screen.getCursorScreenPoint = original }
      let step = 0
      screen.getCursorScreenPoint = ()=>{
        const fraction = Math.min(1,step++/24)
        return {x:x+300+Math.round(24*fraction),y:y+20+Math.round(14*fraction)}
      }
      return [x,y]
    })
    await page.mouse.move(chart.x+50,chart.y+15)
    await page.mouse.down()
    // Space the synthetic moves across frames so Chromium cannot coalesce the test cursor steps.
    for (let i=1;i<=24;i++) {
      await page.mouse.move(chart.x+50+i,chart.y+15+i*14/24)
      await page.evaluate(()=>new Promise(requestAnimationFrame))
    }
    await page.mouse.up()
    const moved = await app.evaluate(({BrowserWindow},origin)=>{
      globalThis.restoreCursor()
      const win = BrowserWindow.getAllWindows()[0]
      const moved = win.getPosition()
      if (win.getSize().some((n,i)=>Math.abs(n-globalThis.dragSize[i])>1)) {
        throw Error('Chart drag changed window size '+JSON.stringify([globalThis.dragSize,origin,win.getSize(),moved]))
      }
      win.setPosition(...origin)
      return moved
    },origin)
    assert.ok(Math.abs(moved[0]-origin[0]-24)<=1 && Math.abs(moved[1]-origin[1]-14)<=1)
    await button('悬浮窗').click()
    await button('订阅管理').click()
    await page.locator('.import').waitFor()
    const fixedPort = (await page.evaluate(()=>window.vpn.status())).state.preferredPort
    assert.ok(fixedPort > 0 && fixedPort <= 65535)
    await capture('subscription-empty')
    await page.locator('.url-field input').fill('file:///not-a-subscription')
    await button('导入').click()
    await page.locator('[role=alert]').waitFor()
    assert.match(await page.locator('[role=alert]').innerText(), /HTTPS/)
    await add(base + '/redirect')
    await page.getByText('5 GB', {exact:true}).waitFor()
    assert.equal(await page.locator('progress').getAttribute('value'), '25')
    assert.match(await page.locator('.expiry').innerText(), /20(29|30)-/)
    assert.equal(await page.locator('.plan-head b').innerText(), '海岸线路')
    const publicData = await page.evaluate(() => window.subscriptions.list())
    assert.doesNotMatch(JSON.stringify(publicData), /private-|redirect/)
    await button('添加订阅').click()
    const form = page.locator('.plan-grid > .import:first-child')
    await form.waitFor()
    await form.evaluate(el=>Promise.all(el.parentElement.getAnimations({subtree:true})
      .filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))))
    const [strategy,editorBox,planBox] = await Promise.all([
      page.locator('.strategy').boundingBox(),form.boundingBox(),page.locator('.plan').boundingBox()
    ])
    assert.ok(editorBox.y>=strategy.y+strategy.height && editorBox.x<planBox.x)
    assert.ok(Math.abs(editorBox.width-planBox.width)<1 && Math.abs(editorBox.height-planBox.height)<1)
    assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth && el.contains(document.activeElement)))
    await capture('subscription-add-card')
    await button('取消添加').click()
    await form.waitFor({state:'detached'})
    await button('添加订阅').click()
    await add(base + '/redirect')
    assert.equal(await page.locator('.plan').count(), 1)
    assert.ok(await page.evaluate(()=>window.cardTransitions.includes('added')))
    const disk = fs.readFileSync(path.join(profile, 'subscriptions.v1.dat'))
    for (const key of ['redirect','edge0.example','private-password']) assert.ok(!disk.includes(key))
    console.log('Redirect, YAML, encrypted storage and usage OK')
    await button('更新订阅 海岸线路').click()
    await page.getByText('13 GB', {exact:true}).waitFor()
    const editor = page.getByRole('dialog',{name:'编辑订阅'})
    await button('编辑订阅 海岸线路').click()
    assert.ok(await editor.evaluate(el=>getComputedStyle(el).backdropFilter.includes('blur(')))
    assert.equal(await editor.getByLabel('订阅链接',{exact:true}).getAttribute('type'),'password')
    await editor.getByLabel('更新间隔').fill('360')
    await editor.getByLabel('描述').fill('演示订阅')
    await editor.getByLabel('User Agent').fill('MantaTest/42')
    const systemRoute = editor.getByRole('switch',{name:'使用系统代理更新'})
    const coreRoute = editor.getByRole('switch',{name:'使用内核代理更新'})
    await coreRoute.click()
    assert.equal(await systemRoute.getAttribute('aria-checked'),'false')
    await coreRoute.click()
    await page.mouse.move(100,8)
    await page.locator('.toast').waitFor({state:'hidden'})
    await capture('subscription-editor')
    await editor.getByRole('button',{name:'保存'}).click()
    await editor.waitFor({state:'hidden'})
    await page.getByText('演示订阅').waitFor()
    assert.equal(hits,3)
    await button('编辑订阅 海岸线路').click()
    assert.equal(await editor.getByLabel('更新间隔').inputValue(),'360')
    assert.equal(await editor.getByLabel('User Agent').inputValue(),'MantaTest/42')
    await editor.getByLabel('名称',{exact:true}).fill('取消改名')
    await editor.getByRole('button',{name:'取消'}).click()
    await editor.waitFor({state:'hidden'})
    fail = true
    await button('更新订阅 海岸线路').click()
    await page.locator('[role=alert]').waitFor()
    assert.match(await page.locator('[role=alert]').textContent(), /403/)
    await page.getByText('13 GB', {exact:true}).waitFor()
    fail = false
    await button('添加订阅').click()
    await add(base + '/plain')
    await page.getByText('未提供', {exact:true}).first().waitFor()
    await page.locator('.toast').waitFor({ state:'hidden' })
    await capture('subscriptions')
    assert.equal(await page.locator('.plan-bottom').count(),0)
    assert.equal(await page.locator('.plan-head .update').first().innerText(),'')
    assert.equal(await page.locator('.plan-head .edit').count(),2)
    const searchPlans = page.getByRole('searchbox',{name:'搜索订阅'})
    await searchPlans.fill('演示订阅')
    await page.waitForFunction(()=>document.querySelectorAll('.plan').length===1)
    assert.equal(await page.locator('.plan-head small').innerText(),'演示订阅')
    assert.match(await page.locator('.plan-title .node-total').innerText(),/4 个节点/)
    await searchPlans.clear()
    await button('代理节点').click()
    assert.equal(await page.getByLabel('筛选订阅').count(),0)
    assert.equal(await page.locator('.node-list .node-card').count(), 4)
    await page.getByLabel('搜索节点').fill('香港')
    assert.equal(await page.locator('.node-list .node-card').count(), 1)
    await page.getByLabel('搜索节点').fill('美国')
    assert.equal(await page.locator('.node-list strong').innerText(), '洛杉矶 04')
    await page.getByLabel('搜索节点').clear()
    await button('筛选与测速设置').click()
    await page.getByLabel('筛选协议').selectOption('TROJAN')
    assert.equal(await page.locator('.node-list .node-card').count(), 1)
    await page.keyboard.press('Escape')
    await button('订阅管理').click()
    const activePlan = name => page.waitForFunction(name=>document.querySelector('.choose-plan[aria-pressed=true]')?.getAttribute('aria-label')==='选择订阅 '+name,name)
    await activePlan('海岸线路')
    async function verifyFold(control) {
      const heights = await control.evaluate(async el=>{
        const card = el.closest('.strategy')
        const samples = [card.offsetHeight]
        el.click()
        const end = performance.now()+450
        do {
          await new Promise(requestAnimationFrame)
          samples.push(card.offsetHeight)
        } while (performance.now()<end)
        return samples
      })
      const opening = await control.getAttribute('aria-expanded') === 'true'
      assert.ok(opening ? heights.at(-1)>heights[0] : heights.at(-1)<heights[0])
      assert.ok(new Set(heights).size>2,'expected intermediate card heights')
    }
    const settings = button('设置自动选择')
    const catalog = page.locator('.strategy .disclose')
    await verifyFold(settings)
    const subscriptions = page.locator('#strategy-subscriptions')
    const checkGaps = async menu=>{
      const gaps = await menu.locator('.picker-scroll > button').evaluateAll(rows=>rows.slice(1).map((row,i)=>
        row.getBoundingClientRect().top-rows[i].getBoundingClientRect().bottom))
      assert.ok(gaps.length && gaps.every(gap=>gap>=3.9),JSON.stringify(gaps))
    }
    const feed = name=>subscriptions.getByRole('button',{name,exact:true})
    await button('包含订阅').click()
    assert.equal(await subscriptions.locator('button[aria-pressed=true]').count(),3)
    await checkGaps(subscriptions)
    await feed('127.0.0.1').click()
    assert.equal(await button('包含订阅').innerText(),'海岸线路')
    await capture('strategy-subscriptions')
    await feed('海岸线路').click()
    assert.ok(await button('保存并使用').isDisabled())
    assert.ok(await button('立即检测').isDisabled())
    await feed('全部可用订阅').click()
    assert.equal(await button('包含订阅').innerText(),'全部可用订阅')
    await page.keyboard.press('Escape')
    await button('固定地区').click()
    await button('日本').click()
    await button('新加坡').click()
    assert.equal(await page.locator('.region-menu button[aria-pressed=true]').count(),2)
    await checkGaps(page.locator('.region-menu'))
    assert.ok(await button('全部地区').evaluate(b=>b.firstElementChild.getBoundingClientRect().left-b.getBoundingClientRect().left < 16))
    await capture('strategy-regions')
    await page.keyboard.press('Escape')
    await page.getByLabel('当前节点检测间隔').selectOption('15')
    await page.getByLabel('全局检测间隔').selectOption('60')
    await page.getByLabel('切换阈值').click()
    await capture('strategy-threshold')
    await page.keyboard.press('Escape')
    await page.getByLabel('切换阈值').selectOption('1500')
    await verifyFold(catalog)
    await verifyFold(catalog)
    await verifyFold(settings)
    await verifyFold(settings)
    await verifyFold(catalog)
    assert.equal(await page.getByLabel('切换阈值').inputValue(),'1500')
    console.log('Strategy settings and node list expanded and collapsed through intermediate heights')
    const candidates = (await page.evaluate(()=>window.subscriptions.list())).items.flatMap(s=>s.nodes).filter(n=>n.key)
    assert.equal(await page.locator('.strategy .entry').count(),candidates.length)
    assert.equal(await page.locator('.strategy .entry [aria-label="候选节点"]').count(),2)
    assert.equal(await page.locator('.strategy .entry.current').count(),0)
    await button('包含订阅').click()
    await feed('127.0.0.1').click()
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.strategy .entry').count(),candidates.length-1)
    await button('保存并使用').click()
    await page.locator('.strategy.selected h3 svg').waitFor()
    await button('当前策略').click()
    await page.getByText(/已使用自动选择/).waitFor()
    await page.locator('.toast').waitFor({state:'hidden'})
    await capture('auto-strategy')
    await button('代理节点').click()
    assert.equal(await page.locator('.node-card').count(),candidates.length-1)
    await button('连接管理').click()
    await page.locator('.auto-summary').getByText('开启代理后自动选择节点').waitFor()
    await page.getByText('2 个候选节点',{exact:true}).waitFor()
    await capture('automatic-waiting')
    assert.equal(await page.getByLabel('快速选择节点').count(),0)
    const automatic = (await page.evaluate(()=>window.vpn.status())).state
    assert.equal(automatic.running,false)
    assert.equal(automatic.candidateCount,2)
    assert.equal(automatic.current.key,'auto')
    assert.doesNotMatch(JSON.stringify(automatic),/private-|edge0\.example/)
    await page.reload()
    await page.locator('.splash').waitFor({state:'detached',timeout:35000})
    await button('订阅管理').click()
    await page.locator('.strategy.selected h3 svg').waitFor()
    assert.ok(await button('当前策略').isEnabled())
    await button('设置自动选择').click()
    assert.equal(await button('固定地区').innerText(),'日本、新加坡')
    assert.equal(await button('包含订阅').innerText(),'海岸线路')
    assert.equal(await page.getByLabel('当前节点检测间隔').inputValue(),'15')
    assert.equal(await page.getByLabel('全局检测间隔').inputValue(),'60')
    assert.equal(await page.getByLabel('切换阈值').inputValue(),'1500')
    await button('选择订阅 海岸线路').click()
    await activePlan('海岸线路')
    await button('选择订阅 127.0.0.1').click()
    await activePlan('127.0.0.1')
    await button('代理节点').click()
    assert.equal(await page.locator('.node-list .node-card').count(),1)
    await button('连接管理').click()
    assert.equal(await page.locator('.node-picker optgroup').count(),0)
    assert.equal(await page.locator('.node-picker option:not([hidden])').count(),1)
    await button('订阅管理').click()
    await button('选择订阅 海岸线路').click()
    await activePlan('海岸线路')
    await button('代理节点').click()
    assert.equal(await page.locator('.node-list .node-card').count(),4)
    await button('切换到深色主题').click()
    await capture('subscription-nodes')
    // Make just the opted-in loopback fixture overdue in this disposable profile.
    const cache = path.join(profile,'subscriptions.v1.dat')
    const aged = await app.evaluate(async ({safeStorage}, encoded) => {
      const {result} = await safeStorage.decryptStringAsync(Buffer.from(encoded,'base64'))
      const records = JSON.parse(result)
      if (!records.every(r=>new URL(r.url).hostname==='127.0.0.1')) throw Error('Expected loopback fixtures')
      records.find(r=>r.view.intervalMinutes===360).view.updatedAt -= 7 * 3600000
      return (await safeStorage.encryptStringAsync(JSON.stringify(records))).toString('base64')
    },fs.readFileSync(cache,'base64'))
    await app.close()
    fs.writeFileSync(cache,Buffer.from(aged,'base64'))
    await launch()
    await page.locator('.plan-head').getByText(/4 个节点/).waitFor()
    assert.equal(await page.evaluate(async()=> (await window.subscriptions.list()).items.find(s=>s.name==='海岸线路').intervalMinutes),360)
    await page.getByText('17 GB', {exact:true}).waitFor()
    assert.equal(hits, 4)
    await activePlan('海岸线路')
    await button('选择订阅 127.0.0.1').click()
    await activePlan('127.0.0.1')
    await button('移除订阅 127.0.0.1').click()
    await button('确认移除').click()
    await page.waitForFunction(() => document.querySelectorAll('.plan').length === 1)
    assert.ok(await page.evaluate(()=>window.cardTransitions.includes('removed')))
    await activePlan('海岸线路')
    const saved = await page.evaluate(() => window.subscriptions.list())
    assert.equal(saved.items.length, 1)
    assert.equal(saved.items[0].usage.used, 17 * 1073741824)
    assert.equal(saved.items[0].nodes[0].key, publicData.items[0].nodes[0].key)
    assert.equal(agent,'MantaTest/42')
    console.log('Manual refresh, failed update, scheduled refresh on restart, filtering and removal OK')
    // Only select loopback nodes. Do not trigger delay probes or the Windows proxy switch.
    await button('添加订阅').click()
    await add(base + '/core')
    await page.locator('.plan-head').getByText(/2 个节点/).waitFor()
    await button('选择订阅 127.0.0.1').click()
    await activePlan('127.0.0.1')
    await button('代理节点').click()
    const toggle = page.getByRole('switch', {name:'系统代理'})
    assert.equal(await toggle.count(),0)
    await app.evaluate(({Tray,BrowserWindow}) => {
      globalThis.iconUpdates = []
      for (const [obj,method] of [[Tray,'setImage'],[BrowserWindow,'setIcon']]) {
        const original = obj.prototype[method]
        obj.prototype[method] = function(image) {
          globalThis.iconUpdates.push(image.split(/[\\/]/).pop())
          return original.call(this,image)
        }
      }
      const original = Tray.prototype.setContextMenu
      Tray.prototype.setContextMenu = function(menu) {
        globalThis.testMenu = menu
        globalThis.testTray = this
        return original.call(this, menu)
      }
    })
    await button('选择节点 LoopA').click()
    await page.locator('.node-card.chosen').getByText('LoopA').waitFor()
    const before = await page.evaluate(()=>window.vpn.status())
    assert.equal(before.state.running,false)
    assert.equal(before.state.port,0)
    await button('连接管理').click()
    assert.ok(await toggle.isEnabled())
    await button('代理设置').click()
    const local = page.getByRole('switch',{name:'仅本机代理'})
    await local.click()
    await page.waitForFunction(()=>document.querySelector('[aria-label="仅本机代理"]').getAttribute('aria-checked')==='true',null,{timeout:26000}).catch(async error=>{
      console.log('Synthetic core status', await page.evaluate(async()=> (await window.vpn.status()).state))
      console.log('Notice',await page.locator('.toast').allTextContents())
      throw error
    })
    await button('连接管理').click()
    await page.locator('.manta-mark.active').waitFor()
    assert.deepEqual(await app.evaluate(()=>globalThis.iconUpdates), ['tray-active.ico','manta-active.ico'])
    async function restartLocal(trigger) {
      const old = (await page.evaluate(()=>window.vpn.status())).state
      assert.ok(old.running && !old.system && !old.tun)
      await trigger()
      let current
      const deadline = Date.now()+25000
      do {
        await page.waitForTimeout(100)
        current = (await page.evaluate(()=>window.vpn.status())).state
      } while (Date.now()<deadline && (current.action || current.startedAt===old.startedAt))
      assert.ok(!current.action && current.running && current.startedAt>old.startedAt,
        JSON.stringify({state:current,notice:await page.locator('.toast').allTextContents()}))
      assert.equal(current.current.key,old.current.key)
      assert.equal(current.port,old.port)
      assert.equal(current.system,false)
      assert.equal(current.tun,false)
    }
    await button('代理设置').click()
    await restartLocal(()=>button('重启内核').click())
    await restartLocal(()=>app.evaluate(()=>globalThis.testMenu.items.find(i=>i.label==='重启内核').click()))
    await app.evaluate(()=>globalThis.testMenu.items.find(i=>i.label==='仪表板').click())
    await page.locator('.dash-grid').waitFor()
    const running = await page.evaluate(()=>window.vpn.status())
    assert.equal(running.state.port,fixedPort)
    assert.ok((await page.locator('.endpoint').innerText()).includes(String(running.state.port)))
    await button('订阅管理').click()
    await app.evaluate(()=>globalThis.testMenu.items.find(i=>i.label==='订阅').submenu.items.find(i=>i.label==='海岸线路').click())
    await activePlan('海岸线路')
    await button('连接管理').click()
    assert.equal(await page.locator('.node-picker option:not([hidden])').count(),4)
    assert.equal(await page.locator('.node-picker optgroup').count(),0)
    assert.equal(await page.getByLabel('快速选择节点').inputValue(),'')
    assert.equal((await page.evaluate(()=>window.vpn.status())).state.current.name,'LoopA')
    await button('订阅管理').click()
    await button('选择订阅 127.0.0.1').click()
    await activePlan('127.0.0.1')
    await button('连接管理').click()
    await button('更新当前订阅').click()
    await page.waitForFunction(old=>document.querySelector('[aria-label="快速选择节点"]').value !== old,before.state.current.key)
    const after = await page.evaluate(()=>window.vpn.status())
    assert.equal(after.state.current.name,'LoopA')
    assert.notEqual(after.state.current.key,before.state.current.key)
    assert.equal(after.state.port,running.state.port)
    assert.equal(after.state.system,false)
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    await button('规则列表').click()
    await page.locator('.rule-cards').waitFor()
    assert.equal(await page.locator('.rule-card').count(),4)
    assert.equal(await page.locator('.rule-cards').getByText('未采用').count(),2)
    const listings = await page.evaluate(async()=>window.subscriptions.rules((await window.vpn.status()).state.current.subscriptionId))
    assert.deepEqual(listings.policies,['DIRECT','GLOBAL'])
    assert.deepEqual(listings.indexes,[0,2])
    assert.doesNotMatch(JSON.stringify(listings),/private-|password|LoopA/)
    await button('筛选设置').click()
    await page.getByLabel('查看订阅规则').selectOption({label:'海岸线路'})
    await page.keyboard.press('Escape')
    await page.getByText('此订阅未提供规则').waitFor()
    await button('代理节点').click()
    await page.locator('.node-card.chosen').getByText('LoopA').waitFor()
    assert.equal(after.state.current.port,44446)
    assert.doesNotMatch(await page.locator('.current-node').innerText(),/44446/)
    for (const [label,mode] of [['规则','rule'],['直连','direct'],['全局','global']]) {
      await button(label).click()
      await page.locator('.current-node .toggle button[aria-pressed="true"]:enabled').filter({hasText:label}).waitFor()
      const {state} = await page.evaluate(()=>window.vpn.status())
      assert.equal(state.mode,mode)
      assert.equal(state.action,'')
      assert.equal(state.running,true)
      assert.equal(state.current?.name,'LoopA')
      assert.equal(state.pending,false)
      assert.equal(state.tun,false)
      assert.equal(state.system,false)
    }
    await app.evaluate(async ({BrowserWindow}) => {
      const window = BrowserWindow.getAllWindows()[0]
      window.hide()
      const items = globalThis.testMenu.items
      const proxy = items.find(i=>i.label==='系统代理')
      if (proxy.checked || !proxy.enabled) throw Error('Unexpected proxy state')
      const groups = items.find(i=>i.label.startsWith('切换节点')).submenu.items
      await new Promise((resolve,reject) => {
        const timer = setTimeout(()=>reject(Error('Tray switch timed out')), 8000)
        globalThis.testTray.displayBalloon = ({content}) => {
          clearTimeout(timer)
          if (window.isVisible() || !content.includes('LoopB')) reject(Error('Expected background selection'))
          else resolve()
        }
        if (groups.length!==2) throw Error('Tray lists inactive nodes')
        groups.find(n=>n.label==='LoopB').click()
      })
      globalThis.testTray.emit('click')
    })
    await page.locator('.node-card.chosen').getByText('LoopB').waitFor()
    await button('流量连接').click()
    await button('收起实时流量').waitFor()
    await page.locator('.chart').waitFor()
    await button('连接管理').click()
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    await button('代理设置').click()
    await local.click()
    await page.waitForFunction(()=>document.querySelector('[aria-label="仅本机代理"]').getAttribute('aria-checked')==='false')
    assert.equal((await page.evaluate(()=>window.vpn.status())).state.running,false)
    await page.locator('.manta-mark:not(.active)').waitFor()
    assert.deepEqual(await app.evaluate(()=>globalThis.iconUpdates.slice(-2)), ['tray.ico','manta.ico'])
    await app.close()
    await launch()
    await button('连接管理').click()
    const restored = (await page.evaluate(()=>window.vpn.status())).state
    assert.equal(restored.current?.name,'LoopB')
    assert.equal(restored.running,false)
    assert.equal(restored.preferredPort,fixedPort)
    assert.equal(restored.system,false)
    assert.equal(restored.tun,false)
    assert.equal(await page.getByLabel('快速选择节点').inputValue(),restored.current.key)
    assert.doesNotMatch(fs.readFileSync(path.join(profile,'last-nodes.json'),'utf8'),/Loop|127\.0\.0\.1|private-/)
    console.log('Electron core selection, window and tray icons, idle node restoration on restart OK')
  } finally {
    await app?.close()
    server.close()
    server.closeAllConnections()
  }
}

test().catch(error => { console.error(error); process.exitCode = 1 })
