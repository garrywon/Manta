const { chromium, _electron: electron } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
fs.mkdirSync('test-results', { recursive: true })

async function preview() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs:['--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 763 } })
    await page.emulateMedia({reducedMotion:'reduce'})
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(6000)
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const file = path.resolve('dist', '.' + url.pathname)
      if (!file.startsWith(path.resolve('dist') + path.sep) || !fs.existsSync(file)) return route.abort()
      return route.fulfill({ path: file })
    })
    await page.goto('http://localhost/index.html')
    const btn = name => page.getByRole('button', { name, exact: true })
    await page.locator('article').waitFor()
    const capture = name => page.screenshot({ path: 'test-results/' + name + '.png', animations: 'disabled' })
    async function inspectGlow(selector, dark = true) {
      const surface = page.locator(selector)
      const box = await surface.boundingBox()
      const glow = () => surface.evaluate(el=>getComputedStyle(el,'::after').backgroundImage)
      await page.mouse.move(box.x+box.width*.35,box.y+box.height/2)
      const first = await glow()
      await page.mouse.move(box.x+box.width*.6,box.y+box.height/2)
      const second = await glow()
      assert.notEqual(first,second,'glow follows the cursor across child controls')
      assert.equal(second.includes('255, 255, 255'),dark)
      await page.waitForFunction(selector=>getComputedStyle(document.querySelector(selector),'::after').opacity==='1',selector)
    }
    assert.equal(await page.locator('header').evaluate(el => el.offsetHeight), 44)
    assert.equal(await page.locator('.identity .refresh').count(), 1)
    assert.equal(await page.locator('header .refresh').count(), 0)
    await capture('preview')
    const icon = await page.locator('.manta-mark').boundingBox()
    assert.ok(icon.x > icon.y)
    assert.equal(await page.locator('header .subtitle, header .crumb').count(),0)
    assert.equal(await page.locator('.glass-card').count(),1)
    const grip = page.getByRole('separator',{name:'调整侧栏宽度'})
    const handle = await grip.boundingBox()
    const width = async () => (await page.locator('aside').boundingBox()).width
    const initialWidth = await width()
    await page.mouse.move(handle.x+4,handle.y+40)
    await page.mouse.down()
    await page.mouse.move(handle.x+54,handle.y+40,{steps:5})
    await page.mouse.up()
    assert.equal(await width(),initialWidth+50)
    assert.equal(await page.locator('.theme .lucide-sun').count(), 1)
    await page.evaluate(() => {
      localStorage.removeItem('manta.theme')
      localStorage.setItem('net-switch.theme', 'dark')
    })
    await page.reload()
    await page.locator('article').waitFor()
    assert.equal(await width(),initialWidth+50)
    await grip.dblclick()
    await page.waitForFunction(w => document.querySelector('aside').offsetWidth===w,initialWidth)
    assert.equal(await page.evaluate(() => localStorage.getItem('manta.theme')), 'dark')
    await btn('切换到跟随系统主题').click()
    await page.locator('.theme .lucide-monitor').waitFor()
    await page.reload()
    await page.locator('.theme .lucide-monitor').waitFor()
    assert.equal(await page.evaluate(()=>localStorage.getItem('manta.theme')),'system')
    for (const [colorScheme,color] of [['dark','rgb(28, 28, 28)'],['light','rgb(247, 247, 247)']]) {
      await page.emulateMedia({colorScheme})
      await page.waitForFunction(c=>getComputedStyle(document.documentElement).backgroundColor===c,color)
    }
    await btn('切换到浅色主题').click()
    await btn('切换到深色主题').click()
    assert.equal(await page.locator('.theme .lucide-moon').count(), 1)
    await page.reload()
    await page.locator('article').waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark')
    await capture('dark')
    const about = page.getByRole('dialog',{name:'关于 Manta'})
    assert.equal(await page.locator('header .lucide-info').count(),0)
    await page.locator('header h1').getByText('Manta').click()
    await about.getByText('版本 '+require('../package.json').version).waitFor()
    await about.getByText('garrywon',{exact:true}).waitFor()
    assert.equal(await about.getByText('wong119685@gmail.com').getAttribute('href'),'mailto:wong119685@gmail.com')
    assert.equal(await about.getByText('github.com/garrywon/Manta').getAttribute('href'),'https://github.com/garrywon/Manta')
    assert.ok(await about.evaluate(el=>[null,'::backdrop'].every(p=>getComputedStyle(el,p).backdropFilter.includes('blur('))))
    await page.mouse.move(100,8)
    await capture('about-dark')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => {
      const el = document.querySelector('dialog.about')
      return !el.open && [null,'::backdrop'].every(p => {
        const opacity = Number(getComputedStyle(el,p).opacity)
        return opacity > 0 && opacity < 1
      })
    })
    await about.waitFor({state:'hidden'})
    await btn('切换到跟随系统主题').click()
    await btn('切换到浅色主题').click()
    await btn('关于 Manta').click()
    await page.mouse.move(100,8)
    await capture('about-light')
    await btn('关闭关于窗口').click()
    await about.waitFor({state:'hidden'})
    assert.equal(await page.locator('header').evaluate(el => getComputedStyle(el).borderBottomWidth), '0px')
    assert.equal(await page.locator('aside').evaluate(el => getComputedStyle(el).borderRightWidth), '0px')
    assert.ok(await page.locator('article').evaluate(el => parseInt(getComputedStyle(el).borderRadius) >= 12))
    const mark = page.locator('.manta-mark')
    const sidebarIcon = page.locator('.sidebar-toggle svg')
    assert.notEqual(await mark.evaluate(el => getComputedStyle(el).maskImage), 'none')
    await btn('收起侧栏').hover()
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.sidebar-toggle svg')).opacity === '1')
    assert.equal(await mark.evaluate(el => getComputedStyle(el).opacity), '0')
    const travel = await btn('收起侧栏').evaluate(async toggle=>{
      const chart = document.querySelector('.glass-card canvas')
      const positions = [chart.getBoundingClientRect().bottom]
      toggle.click()
      const until = performance.now()+400
      while (performance.now()<until) {
        await new Promise(requestAnimationFrame)
        if (!chart.isConnected) throw Error('Traffic chart was remounted while collapsing the sidebar')
        positions.push(chart.getBoundingClientRect().bottom)
      }
      return positions
    })
    assert.ok(new Set(travel).size>3 && travel.at(-1)<travel[0])
    assert.equal(await page.locator('.traffic-dock.compact.expanded .glass-card').count(),1)
    await page.locator('aside').waitFor({state:'hidden'})
    await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.sidebar-toggle svg')).transform).m11 === -1)
    await page.mouse.move(400, 80)
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.manta-mark')).opacity === '1')
    assert.equal(await sidebarIcon.evaluate(el => getComputedStyle(el).opacity), '0')
    await btn('展开侧栏').click()
    await page.locator('.traffic-dock:not(.compact).expanded').waitFor({state:'attached'})
    assert.equal(await page.locator('.adapter-picker option').count(), 6)
    assert.equal(await btn('预览更改').isDisabled(), true)
    const ip = page.getByLabel('IP 地址', { exact: true })
    await ip.fill('192.168.2.9')
    assert.equal(await btn('预览更改').isDisabled(), true)
    await ip.fill('192.168.0.205')
    const choose = page.getByLabel('选择网络适配器')
    await choose.click()
    await page.waitForFunction(()=>document.querySelector('.adapter-picker select').matches(':open'))
    await capture('adapter-picker')
    await page.keyboard.press('Escape')
    await choose.selectOption({ index:1 })
    assert.equal(await ip.isEditable(), false)
    await btn('手动设置').first().click()
    assert.equal(await ip.isEditable(), true)
    await choose.selectOption({ index:0 })
    assert.equal(await ip.inputValue(), '192.168.0.205')
    await page.getByLabel('备用 DNS 服务器').fill('8.8.4.4')
    await btn('预览更改').click()
    assert.equal(await page.locator('tbody tr').count(), 2)
    assert.equal(await btn('授权并应用').isDisabled(), true)
    await capture('review')
    await btn('返回编辑').click()
    await btn('重置编辑').click()
    assert.equal(await btn('预览更改').isDisabled(), true)
    await btn('刷新网卡').click()
    await btn('放弃编辑并刷新').click()
    await page.setViewportSize({ width: 904, height: 645 })
    await capture('small')
    assert.equal(await page.locator('.aside-title').count(),0)
    await page.setViewportSize({width:904,height:355})
    const scroll = page.locator('.side-scroll')
    assert.ok(await scroll.evaluate(el=>el.scrollHeight>el.clientHeight))
    const topBefore = (await page.locator('.vpn-nav').boundingBox()).y
    await scroll.evaluate(el=>el.scrollTop=90)
    assert.ok((await page.locator('.vpn-nav').boundingBox()).y<topBefore)
    await scroll.evaluate(el=>el.scrollTop=0)
    await page.setViewportSize({width:904,height:645})
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.ok(await page.locator('article').evaluate(el => el.scrollWidth <= el.clientWidth))
    await page.setViewportSize({width:1536, height:792})
    await capture('wide')
    // Edge-only fake bridge holds the post-apply refresh open like a slow CIM query.
    await page.addInitScript(() => {
      window.windowControls = { onMaximized() { return () => {} } }
      const demo = [{ id: 'fake', index: 26, name: '以太网', type: 'ethernet', status: 'Up',
        config: { ipMode: 'manual', ip: '192.168.0.40', mask: '255.255.255.0', gateway: '192.168.0.4',
          dnsMode: 'manual', primary: '223.5.5.5', secondary: '119.29.29.29' } }]
      let sent = false
      window.network = {
        setTray: state => { window.trayState = state },
        onTrayAction: fn => { window.traySelect = fn },
        trayResult: text => { window.trayMessage = text },
        list: () => !sent ? (sessionStorage.testBoot ? demo : new Promise(resolve => {
          window.finishBoot = () => { sessionStorage.testBoot = 'done'; resolve(demo) }
        })) : new Promise(resolve => { window.endRefresh = () => resolve(demo) }),
        onProgress: fn => { window.notifyStage = fn },
        apply: () => new Promise(resolve => {
          sent = true
          window.endApply = () => resolve({ ok: false, message: '新网关未生效。已恢复原配置。' })
        })
      }
    })
    await page.reload()
    await page.locator('.splash span').waitFor()
    assert.ok(await page.locator('main').evaluate(el=>el.inert))
    const markBox = await page.locator('.splash span').boundingBox()
    assert.ok(Math.abs(markBox.x + markBox.width/2 - 768)<1 && Math.abs(markBox.y + markBox.height/2 - 396)<1)
    assert.ok(await page.locator('.splash span').evaluate(el=>el.getAnimations().some(a=>a.playState==='running')))
    await capture('startup')
    await page.evaluate(()=>window.finishBoot())
    await page.locator('.splash').waitFor({state:'detached'})
    assert.ok(await page.locator('main').evaluate(el=>!el.inert))
    await page.getByLabel('默认网关').fill('192.168.0.3')
    await btn('预览更改').click()
    assert.equal(await page.locator('tbody tr').count(), 1)
    await btn('授权并应用').click()
    await page.getByText('正在请求管理员权限').waitFor()
    for (const [stage, heading] of [['checking','正在核对网卡'],['route-add','正在添加新网关'],
      ['verifying','正在验证新配置'],['confirming','等待你确认连接'],['restoring','正在恢复原配置']]) {
      await page.evaluate(s => window.notifyStage(s), stage)
      await page.getByText(heading, { exact:true }).waitFor()
      if (stage === 'verifying') await capture('progress')
    }
    await page.evaluate(() => window.endApply())
    await page.getByRole('status').waitFor()
    assert.equal(await page.getByText('正在应用配置').count(), 0)
    await page.evaluate(() => window.endRefresh())
    assert.equal(await page.getByLabel('默认网关').inputValue(), '192.168.0.4')
    const warningWidth = (await page.getByRole('status').boundingBox()).width
    assert.ok(warningWidth < 500)
    await btn('关闭通知').click()
    await page.getByRole('status').waitFor({ state: 'hidden' })
    await page.setViewportSize({ width: 1120, height: 763 })
    await page.evaluate(() => {
      const live = { ipMode: 'manual', ip: '192.168.0.40', mask: '255.255.255.0', gateway: '192.168.0.4',
        dnsMode: 'manual', primary: '223.5.5.5', secondary: '119.29.29.29' }
      window.calls = []
      window.live = live
      window.network.list = () => [{ id: 'fake', name: '以太网', type: 'ethernet', status: 'Up', index: 26,
        defaultRoute: true, description: 'Realtek USB GbE Family Controller', config: { ...live } }]
      window.network.apply = (id, data) => {
        window.calls.push({ id, data })
        Object.assign(live, data)
        return { ok: true, message: '模拟切换成功' }
      }
    })
    await btn('刷新网卡').click()
    await page.locator('.profile.active').getByText('网关 192.168.0.4').waitFor()
    assert.equal(await page.getByLabel('首选 DNS 服务器').isEnabled(), true)
    await capture('shortcuts')
    const beforeTop = await page.locator('article').evaluate(el => el.offsetTop)
    await btn('切换到深色主题').click()
    assert.ok(await page.evaluate(() => document.querySelector('footer button.primary').getBoundingClientRect().bottom <= innerHeight))
    await btn('切换到网关 192.168.0.3').click()
    await page.locator('.profile.active').getByText('网关 192.168.0.3').waitFor()
    const toast = page.getByRole('status')
    await btn('关闭窗口').hover()
    await capture('toast-dark')
    const box = await toast.boundingBox()
    assert.ok(box.width < warningWidth && Math.abs(box.x + box.width / 2 - 560) < 1)
    assert.equal(await page.locator('article').evaluate(el => el.offsetTop), beforeTop)
    assert.equal(await btn('关闭窗口').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
    await btn('切换到跟随系统主题').click()
    await btn('切换到浅色主题').click()
    await btn('最大化').hover()
    await capture('toast-light')
    await btn('切换到网关 192.168.0.4').click()
    await toast.waitFor({ state:'hidden' })
    const calls = await page.evaluate(() => window.calls)
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[0], { id:'fake', data:{ ipMode:'manual', ip:'192.168.0.40', mask:'255.255.255.0', gateway:'192.168.0.3',
      dnsMode:'manual', primary:'223.5.5.5', secondary:'119.29.29.29' } })
    assert.deepEqual(calls[1].data, { ...calls[0].data, gateway:'192.168.0.4' })
    await btn('保存配置').click()
    await page.getByLabel('配置名称').fill('备用网关')
    const editor = page.locator('.quick dialog[open]')
    assert.equal(await editor.getByText('仅保存网关').count(),0)
    await editor.getByLabel('默认网关').fill('192.168.0.9')
    await capture('profile-editor')
    const checkProfileMotion = async (action,phase) => {
      const result = await btn(action).evaluate(async (button,phase)=>{
        const grid = document.querySelector('.profiles')
        const moving = Array.from(grid.querySelectorAll('.profile')).at(-1)
        const positions = new Set([moving.getBoundingClientRect().x])
        const heights = new Set([grid.offsetHeight])
        button.click()
        await new Promise(requestAnimationFrame)
        const animating = !!grid.querySelector('.preset-'+phase+'-active')
        const until = performance.now()+390
        while(performance.now()<until) {
          await new Promise(requestAnimationFrame)
          positions.add(moving.getBoundingClientRect().x)
          heights.add(grid.offsetHeight)
        }
        return {animating, movement:positions.size, resize:heights.size}
      },phase)
      assert.ok(result.animating && result.movement>3 && result.resize>3,phase+JSON.stringify(result))
    }
    await checkProfileMotion('保存','enter')
    await btn('管理备用网关').click()
    await page.getByLabel('配置名称').fill('临时测试')
    await btn('保存').click()
    await page.waitForFunction(() => window.trayState.groups[0]?.items.some(p => p.name === '临时测试'))
    await page.getByLabel('首选 DNS 服务器').fill('1.1.1.1')
    await btn('切换到临时测试').click()
    await btn('返回编辑').click()
    await btn('保存配置').click()
    await page.getByLabel('配置名称').fill('办公网络')
    await btn('保存').click()
    assert.equal(await page.evaluate(() => window.calls.length), 2)
    await btn('切换到办公网络').click()
    assert.equal(await page.evaluate(() => window.calls[2].data.primary), '1.1.1.1')
    await page.waitForFunction(() => window.trayState.groups[0]?.items.some(p => p.name === '办公网络'))
    await page.evaluate(()=>{
      window.pickProfile = name => window.traySelect({id:'fake', ...window.trayState.groups[0].items.find(p=>p.name===name)})
      window.live.primary = '9.9.9.9'
      window.live.ipMode = 'auto'
      return window.pickProfile('临时测试')
    })
    assert.deepEqual(await page.evaluate(() => window.calls[3].data), {...calls[0].data,gateway:'192.168.0.9'})
    assert.match(await page.evaluate(() => window.trayMessage), /临时测试/)
    await page.evaluate(() => window.pickProfile('办公网络'))
    assert.equal(await page.evaluate(() => window.calls[4].data.primary), '1.1.1.1')
    await page.evaluate(() => window.traySelect({ id:'fake', name:'已删除项' }))
    assert.equal(await page.evaluate(() => window.calls.length), 5)
    await btn('保存配置').click()
    await page.getByLabel('配置名称').fill('自动网络')
    await editor.getByText('自动获取').first().click()
    await editor.getByText('自动获取').last().click()
    await btn('保存').click()
    await page.evaluate(()=>window.pickProfile('自动网络'))
    assert.deepEqual(await page.evaluate(()=>window.calls[5].data),{
      ipMode:'auto',ip:'',mask:'',gateway:'',dnsMode:'auto',primary:'',secondary:''
    })
    await btn('切换到办公网络').click()
    assert.deepEqual(await page.evaluate(()=>window.calls[6].data),{...calls[1].data,primary:'1.1.1.1'})
    await page.reload()
    await btn('管理办公网络').waitFor()
    await page.setViewportSize({width:680,height:560})
    await page.waitForTimeout(350)
    const adapterPage = page.locator('article.panel')
    const actions = page.locator('.adapter-actions')
    assert.ok(await actions.locator('button').evaluateAll(buttons=>
      buttons.length===2 && buttons.every(el=>getComputedStyle(el).backdropFilter.includes('blur'))))
    assert.ok(await adapterPage.locator('.profiles').evaluate(el=>el.clientHeight>146 && el.scrollHeight===el.clientHeight))
    const dock = await actions.boundingBox()
    await adapterPage.evaluate(el=>el.scrollTop=el.scrollHeight)
    assert.ok(await adapterPage.evaluate(el=>el.scrollTop>0))
    assert.deepEqual(await actions.boundingBox(),dock)
    assert.ok(await adapterPage.locator('.protection').evaluate(el=>el.getBoundingClientRect().bottom)<dock.y)
    await capture('adapter-actions')
    await adapterPage.evaluate(el=>el.scrollTop=0)
    await btn('管理临时测试').click()
    await btn('删除').click()
    await checkProfileMotion('确认删除','leave')
    await page.setViewportSize({width:1120,height:763})
    await page.waitForFunction(() => !window.trayState.groups[0].items.some(p => p.name === '临时测试'))
    await page.reload()
    await btn('管理办公网络').waitFor()
    assert.equal(await btn('管理临时测试').count(), 0)
    // Browser-only UI fixture. No Electron IPC, system proxy or outbound connections.
    await page.addInitScript(() => {
      const nodes = ['香港 01','香港 04','日本S01 | IEPL','新加坡S01','美国S01 | IEPL | x1.5','台湾S01 | IEPL','首尔 07','英国S01','阿根廷S01','俄罗斯S01','印度S01','德国S01'].map((name,i) =>
        ({ name, key:'node'+i, protocol:i%4 ? 'SS' : 'VLESS', server:'test.example', port:443 }))
      const nodes2 = nodes.map((n,i)=>({...n,key:'test2'+i,name:n.name+' · 02'}))
      window.subscriptions = {
        remove: () => ({activeId:'plan0'}),
        strategy: async strategy=>({activeId:'auto',strategy}),
        rules: async () => ({
          lines:['DOMAIN-SUFFIX,example.org,直连','DOMAIN,ads.example,REJECT','RULE-SET,media,流媒体',
            'GEOIP,CN,DIRECT,no-resolve','GEOSITE,github,开发工具','IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
            ...Array.from({length:80},(_,i)=>'DOMAIN,cdn'+i+'.example,节点选择'),'MATCH,默认代理'],
          indexes:Array.from({length:87},(_,i)=>i).filter(i=>i!==2),
          policies:['DIRECT','REJECT','DIRECT','GLOBAL','DIRECT',...Array(81).fill('GLOBAL')]
        }),
        list: () => ({ items:JSON.parse(sessionStorage.getItem('previewPlans')) || [{id:'test', name:'本机模拟订阅', revision:'demo', nodes:[...nodes,...nodes2],
        updatedAt:Date.now(),usage:{used:12884901888,total:107374182400,expiresAt:Date.now()+864000000}}] }) }
      let listener
      const state = {testing:[], running:false, system:false, preferredPort:57912, mode:'global',tun:false}
      const time = Date.now()
      const traffic = {
        time, up:90000, down:1330000, upload:1873508, download:46210568, memory:67810100,
        history: Array.from({length:600}, (_,i)=>({time:time-(599-i)*1000,
          down: 950000+480000*Math.sin(i*.45)+200000*Math.cos(i*1.6),
          up: 170000+90000*Math.sin(i*.6)+50000*Math.cos(i*2)})),
        connections: ['assets.example','media.example','docs.example'].map((host,i)=>({
          host,id:'id'+i, port:'443', process:i===1?'player.exe':'msedge.exe', network:'TCP',
          type:'HTTPS', start:time-177000*(i+1), upload:77544*(i+1), download:8500000*(i+1)
        }))
      }
      window.sampleRate = (up,down,unavailable=false) => listener({traffic:{...traffic,up,down,unavailable}})
      window.sampleProxy = overrides => listener({state:{...state,...overrides}})
      window.idleSample = () => listener({traffic:{...traffic,up:0,down:0,
        history:traffic.history.map(({time})=>({time,up:0,down:0}))}})
      window.samplePeak = (minutes,down) => listener({traffic:{...traffic,history:[
        {time:time-minutes*30000,down:100,up:0}, {time:time-10000,down,up:0}
      ]}})
      window.mapTraffic = (count,step=0) => listener({traffic:{...traffic,connections:Array.from({length:count},(_,i)=>({
        ...traffic.connections[i%3], id:'map'+i, host:['static.example','media.example','mail.example','dns.example','files.example','store.example','docs.example','api.example'][i%8],
        upload:traffic.connections[i%3].upload+(i===0 || i===2 ? step : 0),
        download:traffic.connections[i%3].download+(i===1 || i===2 ? step : 0),
        network:i%3===0?'UDP':'TCP',port:i%3===0?'53':'443',type:i%3===0?'DNS':'HTTPS'
      }))}})
      window.sampleBursts = () => listener({traffic:{
        ...traffic, time:time+2000, up:0, down:0,
        history:Array.from({length:61}, (_,i) => {
          const pulse = Math.max(0, 1 - Math.abs(i % 20 - 5) / 4)
          return {time:time+2000-(60-i)*1000, down:300000*pulse, up:800000*pulse*pulse}
        })
      }})
      window.sampleTraffic = count => listener({traffic:{
        ...traffic, time:time+1000, history:[...traffic.history,{time:time+1000,down:300000,up:600000}],
        connections:count ? Array.from({length:count},(_,i)=>({...traffic.connections[i%3],id:'sample'+i})) : traffic.connections
      }})
      window.simulateAutomatic = (alive=true)=>listener({state:{...state,running:true,current:{key:'auto',subscriptionId:'auto'},
        autoNode:{...nodes[2],source:'本机模拟订阅',alive,delay:alive ? 89 : -1,checkedAt:Date.now()}}})
      window.ipLookups = 0
      window.nodeProbes = []
      window.vpn = {
        ports: async ()=>'7890',
        status: () => ({state:{...state}}), onEvent: fn => { listener=fn },
        disconnect: id => {
          traffic.connections=traffic.connections.filter(c=>id!=='all' && c.id!==id)
          listener({traffic:{...traffic}})
          return {}
        },
        select: key => ({ state:{...Object.assign(state, {
          current:{ ...nodes.find(n=>n.key===key), source:'本机模拟订阅',subscriptionId:'test' } })} }),
        start: () => ({traffic,state:{...Object.assign(state,{running:true,port:12345,version:'v1.19.35',startedAt:time-1460000})}}),
        info:async ()=>({os:'Windows 11',arch:'x64',packaged:false,electron:'45.8.2',version:'1.3.1',login:false}),
        diagnose:async kind=>{
          if (kind!=='ip') return {ms:50,statusCode:200}
          window.ipLookups++
          return {ip:'192.0.2.1',country:'模拟位置',isp:'测试网络'}
        },
        port: port => ({state:{...Object.assign(state,{preferredPort:port})}}),
        enable: () => ({traffic,state:{...Object.assign(state,{system:true,running:true,port:state.preferredPort || 12345,version:'v1.19.35',startedAt:time-1460000})}}),
        disable: () => ({state:{...Object.assign(state,{system:false,running:false,port:0})}}),
        mode: mode => ({state:{...Object.assign(state,{mode})}}),
        tun: tun => ({state:{...Object.assign(state,{tun,running:tun,port:tun?12345:0})}}),
        delay: ({keys,target,unified,scope}) => {
          if (scope==='strategy') {
            const entries = [...nodes,...nodes2]
            listener({state:{...state,testing:entries.map(n=>n.key),strategyTest:target}})
            listener({target,samples:Object.fromEntries(entries.map((n,i)=>[n.key,i===4 ? null : i===3 ? 300 : i===2 ? 100 : 35+i*6]))})
            return {state:{...state}}
          }
          window.nodeProbes.push(keys)
          window.delayOptions = {target, unified}
          keys.forEach((key,i) => listener({key, ms: 32+i}))
          return {state:{...state}}
        }
      }
    })
    await page.reload()
    await btn('连接管理').click()
    await page.locator('.picker-face').filter({hasText:'开启时自动选择可用节点'}).waitFor()
    assert.equal(await page.locator('.dash-grid section').count(),5)
    assert.equal(await page.locator('.ip-header,.site').count(),0)
    await capture('dashboard-default')
    await btn('界面设置').click()
    const cardOption = name=>page.getByRole('checkbox',{name,exact:true})
    assert.ok(await cardOption('代理开关（必选）').isDisabled())
    await cardOption('网站测试').check()
    await cardOption('出口 IP').check()
    await cardOption('系统信息').uncheck()
    await cardOption('深色模式悬浮光晕').uncheck()
    assert.ok(await cardOption('零速时点亮流量分隔线').isChecked())
    const simpleMode = page.getByRole('checkbox',{name:/简洁模式/})
    await simpleMode.check()
    assert.equal(await page.locator('html').getAttribute('data-motion'),'off')
    assert.equal(await page.locator('.glass-card').evaluate(el=>getComputedStyle(el).backdropFilter),'none')
    await page.reload()
    await btn('界面设置').click()
    assert.ok(await cardOption('网站测试').isChecked())
    assert.ok(await cardOption('零速时点亮流量分隔线').isChecked())
    assert.ok(await simpleMode.isChecked())
    await simpleMode.uncheck()
    assert.equal(await page.locator('html').getAttribute('data-motion'),'on')
    assert.equal(await page.locator('html').getAttribute('data-glow'),'off')
    await cardOption('深色模式悬浮光晕').check()
    await cardOption('零速时点亮流量分隔线').uncheck()
    await cardOption('系统信息').check()
    await capture('card-settings')
    await btn('连接管理').click()
    assert.ok(await page.getByRole('switch',{name:'系统代理'}).isEnabled())
    await btn('TUN').click()
    assert.ok(await page.getByRole('switch',{name:'TUN 模式'}).isEnabled())
    await btn('系统代理').click()
    await btn('代理节点').click()
    await btn('选择节点 香港 04').click()
    await page.locator('.chosen').getByText('香港 04').waitFor()
    await btn('选择节点 香港 01').click()
    await page.locator('.current-node').getByText('香港 01').waitFor()
    const twNode = btn('选择节点 中国台湾S01 | IEPL')
    assert.equal(await twNode.locator('strong').innerText(),'中国台湾S01 | IEPL')
    const cnFlag = await twNode.locator('img[alt="中国台湾"]').getAttribute('src')
    assert.match(cnFlag,/\/cn-[^/]+\.svg$/)
    const nodeSearch = page.getByPlaceholder('搜索地区、节点或地址')
    for (const query of ['台湾S01','中国台湾S01']) {
      await nodeSearch.fill(query)
      await twNode.waitFor()
      assert.equal(await page.locator('.node-card').count(),2)
    }
    await nodeSearch.clear()
    assert.equal(await btn('启动内核').count(),0)
    assert.equal(await page.locator('.core-panel').count(),0)
    assert.equal(await page.locator('.node-card').count(),24)
    await page.waitForFunction(() => document.querySelectorAll('.node-card img').length === 24 &&
      [...document.querySelectorAll('.node-card img')].every(e=>e.naturalWidth > 0))
    for (const mode of ['直连','规则','全局']) {
      await btn(mode).click()
      assert.equal(await btn(mode).getAttribute('aria-pressed'),'true')
    }
    await btn('连接管理').click()
    assert.equal(await btn('启动内核').count(),0)
    await page.locator('.dash-grid .line').filter({hasText:/系统代理端口\s*7890/}).waitFor()
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.mouse.move(100,8)
    assert.equal(await page.locator('.data-stream').count(),0)
    assert.equal(await btn('1 分钟').getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('.plot .blank').count(),0)
    assert.equal(await page.locator('.layout').evaluate(e=>parseFloat(getComputedStyle(e).transitionDuration)>0),true)
    await capture('proxy-off')
    const proxyCard = page.locator('.core-panel')
    const cardHeight = await proxyCard.evaluate(el=>el.offsetHeight)
    for (const sample of [
      {mode:'rule',ruleCount:516}, {mode:'rule',ruleCount:0},
      {portWarning:'端口提示',selectionWarning:'节点提示'}, {pending:true}
    ]) {
      await page.evaluate(s=>window.sampleProxy(s),sample)
      assert.equal(await proxyCard.locator('.secondary > .routing:only-child').count(),1)
      assert.equal(await proxyCard.evaluate(el=>el.offsetHeight),cardHeight)
    }
    assert.ok(await btn('恢复备份').isVisible())
    await page.evaluate(()=>window.sampleProxy({}))
    // Compare the same static backdrop with and without the displacement filter.
    const stripes = await page.addStyleTag({content:'.traffic-dock::before{content:"";position:absolute;bottom:0;width:100%;height:148px;background:repeating-linear-gradient(45deg,#152030 0 26px,#b9e8ff 26px 52px)}'})
    const glass = page.locator('.glass-card')
    const refracted = await glass.screenshot({path:'test-results/glass-reflection.png'})
    await glass.evaluate(el=>el.style.backdropFilter=getComputedStyle(el).backdropFilter.replace(/url\(.*\)/,''))
    const blurred = await glass.screenshot({path:'test-results/glass-no-reflection.png'})
    await glass.evaluate(el=>el.style.removeProperty('backdrop-filter'))
    await stripes.evaluate(el=>el.remove())
    assert.ok(!refracted.equals(blurred),'the glass rim displaces the background')
    const power = page.locator('.core-panel .proxy-switch')
    assert.equal(await power.getAttribute('aria-checked'),'false')
    assert.equal(await page.locator('.routing-modes button svg').count(),3)
    assert.match(await page.locator('.endpoint').innerText(),/127\.0\.0\.1:57912/)
    assert.equal(await page.locator('.overview .emblem').count(),0)
    assert.equal(await page.locator('.endpoint .emblem + .copyable').count(),1)
    await page.locator('.endpoint .lucide-unlink-2').waitFor()
    assert.equal((await page.locator('.card-skin').boundingBox()).width,(await page.locator('.dash-grid').boundingBox()).width)
    assert.ok((await page.locator('.routing-modes').boundingBox()).y < (await power.boundingBox()).y)
    assert.equal(await page.locator('.manta-mark.active').count(),0)
    await btn('TUN').click()
    const tun = page.getByRole('switch',{ name:'TUN 模式' })
    assert.equal(await page.evaluate(()=>window.ipLookups),0)
    assert.deepEqual(await page.evaluate(()=>window.nodeProbes),[])
    await tun.click()
    assert.equal(await tun.getAttribute('aria-checked'),'true')
    const currentDelay = btn('测试当前节点延迟')
    await currentDelay.getByText('32 ms').waitFor()
    assert.deepEqual(await page.evaluate(()=>window.nodeProbes),[['node0']])
    assert.ok(await page.locator('.manual-route').evaluate(row=>{
      const body = row.getBoundingClientRect()
      const [node,test] = [...row.children].map(el=>el.getBoundingClientRect())
      return node.right < test.left && Math.abs(node.left+test.right-body.left-body.right)<2 &&
        [node,test].every(box=>Math.abs(box.top+box.bottom-body.top-body.bottom)<2)
    }))
    await btn('显示 IP').waitFor()
    assert.equal(await page.evaluate(()=>window.ipLookups),1)
    assert.equal(await page.locator('.manta-mark').getAttribute('data-proxy'),'tun')
    await page.mouse.move(100,8)
    await page.locator('.toast').waitFor({state:'hidden'})
    const particles = page.locator('.data-stream rect.packet')
    const x = (await particles.first().boundingBox()).x
    await page.waitForFunction(x=>Math.abs(document.querySelector('.data-stream rect.packet').getBoundingClientRect().x-x)>16,x)
    for (const end of [0,1]) {
      const heights = await page.locator('.data-stream path').evaluateAll((paths,end)=>paths.map(path=>path.getPointAtLength(end*path.getTotalLength()).y),end)
      assert.ok(Math.max(...heights)-Math.min(...heights)>28)
    }
    assert.equal(await page.locator('.dashboard .identity, .core-panel h3, .core-panel .description').count(),0)
    await capture('proxy-tun')
    assert.equal(await power.getAttribute('aria-checked'),'true')
    const streamBox = await page.locator('.data-stream').boundingBox()
    const addressBox = await page.locator('.endpoint').boundingBox()
    const switchBox = await power.boundingBox()
    await page.locator('.endpoint .lucide-link-2').waitFor()
    assert.ok(Math.abs(streamBox.y+streamBox.height/2-switchBox.y-switchBox.height/2)<2)
    assert.ok(Math.abs(streamBox.y+streamBox.height/2-addressBox.y-addressBox.height/2)<2)
    assert.ok(streamBox.x >= addressBox.x+addressBox.width && streamBox.x+streamBox.width < switchBox.x)
    assert.ok(await power.locator('.thumb').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41>15))
    assert.equal(await page.locator('.manta-mark').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(211, 103, 231)')
    assert.equal(await page.locator('.brand').textContent(),'Manta·TUN')
    assert.equal(await page.locator('.brand').evaluate(e=>getComputedStyle(e).color),'rgb(211, 103, 231)')
    await btn('代理节点').click()
    await btn('测试本页').click()
    await page.locator('.node-card').getByText('32 ms',{exact:true}).waitFor()
    await btn('测试延迟 香港 04').click()
    assert.equal(await btn('测试延迟 香港 04').innerText(),'32 ms')
    await btn('连接管理').click()
    await page.evaluate(()=>window.sampleBursts())
    await page.waitForTimeout(850)
    await tun.click()
    await page.locator('.data-stream').waitFor({state:'detached'})
    assert.equal(await page.locator('.brand').textContent(),'Manta')
    const pausedChart = page.locator('.plot canvas')
    const pausedImage = await pausedChart.evaluate(canvas=>canvas.toDataURL())
    await page.waitForTimeout(1100)
    assert.notEqual(await pausedChart.evaluate(canvas=>canvas.toDataURL()),pausedImage)
    assert.ok(await pausedChart.evaluate(canvas=>{
      const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      return data.some((v,i)=>i%4===3 && v>220)
    }),'paused traffic is still visible')
    assert.equal(await page.locator('.summary-grid b').first().innerText(),'—')
    await capture('paused-traffic')
    await btn('系统代理').click()
    await btn('代理节点').click()
    await btn('代理设置').click()
    assert.equal(await btn('固定端口').getAttribute('aria-pressed'),'true')
    assert.equal(await page.getByLabel('混合端口').inputValue(),'57912')
    await page.getByLabel('混合端口').fill('65536')
    assert.ok(await btn('保存端口').isDisabled())
    await page.getByLabel('混合端口').fill('12345')
    await btn('保存端口').click()
    await page.locator('.toast').waitFor({state:'hidden'})
    await capture('settings-light')
    await btn('界面设置').click()
    await btn('关闭').click()
    assert.equal(await page.locator('.layout').evaluate(e=>getComputedStyle(e).transitionDuration),'0s')
    await btn('开启').click()
    assert.equal(await page.locator('.layout').evaluate(e=>parseFloat(getComputedStyle(e).transitionDuration)>0),true)
    await page.getByLabel('启动页面').selectOption('dashboard')
    assert.equal(await page.evaluate(()=>localStorage.getItem('manta.startPage')),'dashboard')
    await page.getByLabel('启动页面').selectOption('network')
    await btn('代理节点').click()
    await btn('筛选与测速设置').click()
    await page.getByLabel('测速地址').selectOption('https')
    await page.getByLabel('测速方式').selectOption({label:'首次延迟'})
    await page.keyboard.press('Escape')
    await btn('测试延迟 香港 04').click()
    assert.deepEqual(await page.evaluate(()=>window.delayOptions), {target:'https',unified:false})
    await btn('筛选与测速设置').click()
    await page.getByLabel('测速地址').selectOption('http')
    await page.getByLabel('测速方式').selectOption({label:'统一延迟'})
    await page.keyboard.press('Escape')
    assert.equal(await page.getByText('节点列表',{exact:true}).count(),0)
    assert.ok(await page.locator('.page-controls .test-page + .back-top').isVisible())
    await btn('测试本页').click()
    assert.deepEqual(await page.evaluate(()=>window.delayOptions), {target:'http',unified:true})
    await page.locator('.node-card').getByText('32 ms').waitFor()
    const proxy = page.getByRole('switch',{ name:'系统代理' })
    await btn('连接管理').click()
    await page.locator('.page-scroll').evaluate(el=>{
      el.scrollTop=180
      const enable=window.vpn.enable
      window.vpn.enable=()=>new Promise(resolve=>{
        window.finishEnable=()=>{
          window.vpn.enable=enable
          resolve(enable())
        }
      })
    })
    await page.waitForFunction(()=>document.querySelector('.core-panel.pinned .card-skin')?.offsetHeight===62)
    // Clicking by coordinates avoids Playwright scrolling the sticky control into the padded area.
    const pinnedSwitch = await proxy.boundingBox()
    await page.mouse.click(pinnedSwitch.x+pinnedSwitch.width/2,pinnedSwitch.y+pinnedSwitch.height/2)
    assert.equal(await page.evaluate(()=>typeof window.finishEnable),'function')
    assert.ok(await page.locator('.core-panel.pinned').count())
    const spinner=proxy.locator('.thumb .spin')
    await spinner.waitFor()
    assert.equal(await proxy.getAttribute('aria-busy'),'true')
    assert.equal(await proxy.getAttribute('aria-checked'),'false')
    assert.ok(await proxy.isDisabled())
    assert.ok(await spinner.evaluate(el=>el.getAnimations().some(a=>a.playState==='running')))
    await capture('pinned-loading')
    assert.equal(await page.evaluate(()=>window.ipLookups),1)
    await page.evaluate(()=>{ window.nodeProbes=[]; window.finishEnable() })
    await spinner.waitFor({state:'detached'})
    await btn('显示 IP').waitFor()
    assert.equal(await page.evaluate(()=>window.ipLookups),2)
    const periodicIp = page.getByRole('checkbox',{name:'每 5 分钟自动查询'})
    assert.ok(await periodicIp.evaluate(el=>{
      const label = el.closest('label'), refresh = label.nextElementSibling
      const gap = refresh.getBoundingClientRect().left - label.querySelector('span').getBoundingClientRect().right
      return refresh.ariaLabel==='刷新出口 IP' && gap>=0 && gap<=12
    }))
    assert.ok(!await periodicIp.isChecked())
    const enabledToast=page.locator('.toast').filter({hasText:'已开启 Manta 系统代理'})
    await enabledToast.waitFor()
    await enabledToast.hover()
    await page.waitForTimeout(950)
    assert.ok(await enabledToast.isVisible())
    await enabledToast.waitFor({state:'detached',timeout:1200})
    await page.locator('.page-scroll').evaluate(el=>el.scrollTop=0)
    assert.equal(await proxy.getAttribute('aria-checked'), 'true')
    assert.match(await page.locator('.endpoint').innerText(),/12345/)
    assert.equal(await page.locator('.manta-mark.active').count(),1)
    await page.locator('.core-panel[aria-label="系统代理已开启"]').waitFor()
    assert.equal(await page.locator('.manta-mark').getAttribute('data-proxy'),'system')
    assert.equal(await page.locator('.core-panel .method').evaluate(e=>getComputedStyle(e).userSelect),'none')
    assert.equal(await page.locator('.endpoint .copyable').evaluate(e=>getComputedStyle(e).userSelect),'text')
    await btn('TUN').click()
    assert.ok(await tun.isDisabled())
    assert.equal(await proxyCard.evaluate(el=>el.offsetHeight),cardHeight)
    await btn('系统代理').click()
    await btn('订阅管理').click()
    await btn('连接管理').click()
    await btn('显示 IP').waitFor()
    assert.equal(await page.evaluate(()=>window.ipLookups),2)
    assert.deepEqual(await page.evaluate(()=>window.nodeProbes),[['node0']])
    await currentDelay.click()
    assert.deepEqual(await page.evaluate(()=>window.nodeProbes),[['node0'],['node0']])
    await page.evaluate(()=>{
      const set = window.setInterval
      window.setInterval = (fn,ms,...args)=>{
        if (ms===300000) window.ipTick=fn
        return set(fn,ms,...args)
      }
      window.restoreIntervals = ()=>{ window.setInterval=set }
    })
    await periodicIp.check()
    await page.evaluate(async()=>{
      window.restoreIntervals()
      await window.ipTick()
    })
    assert.equal(await page.evaluate(()=>window.ipLookups),3)
    await periodicIp.uncheck()
    await page.evaluate(()=>{
      const diagnose = window.vpn.diagnose
      window.vpn.diagnose = ()=>new Promise(resolve=>{
        window.finishOldIp=()=>resolve({ip:'192.0.2.2',country:'旧线路'})
        window.vpn.diagnose = diagnose
      })
    })
    await btn('刷新出口 IP').click()
    await btn('规则').click()
    await btn('显示 IP').waitFor()
    await page.evaluate(()=>window.finishOldIp())
    await page.locator('.dash-grid .line').filter({hasText:'模拟位置'}).waitFor()
    assert.equal(await page.getByText('旧线路').count(),0)
    await btn('全局').click()
    await btn('订阅管理').click()
    const strategy = page.locator('.strategy')
    const planSearch = page.getByRole('searchbox',{name:'搜索订阅'})
    await planSearch.fill('no-such-plan')
    await page.getByText('没有匹配的订阅').waitFor()
    await planSearch.fill('本机模拟')
    await page.locator('.plan-title .node-total').waitFor()
    await planSearch.clear()
    await page.waitForTimeout(400)
    const strategyWidth = (await strategy.boundingBox()).width
    await btn('立即检测').click()
    await strategy.locator('.entry.current').getByText('使用中').waitFor()
    await strategy.getByText('超时').waitFor()
    await page.waitForTimeout(400)
    assert.equal(await strategy.locator('.latency-tag:not([data-tone="timeout"])').count(),11)
    assert.equal((await strategy.boundingBox()).width,strategyWidth)
    assert.equal(await page.locator('.page-scroll').evaluate(el=>getComputedStyle(el).scrollbarGutter),'stable')
    await btn('设置自动选择').click()
    await btn('固定地区').click()
    const twRegion = btn('中国台湾')
    assert.equal(await twRegion.locator('img').getAttribute('src'),cnFlag)
    assert.notEqual(await btn('香港').locator('img').getAttribute('src'),cnFlag)
    await twRegion.click()
    assert.equal(await btn('固定地区').innerText(),'中国台湾')
    await twRegion.click()
    await page.keyboard.press('Escape')
    await page.getByLabel('当前节点检测间隔').selectOption('1')
    await page.locator('.toast').waitFor({state:'hidden'})
    await capture('strategy-delays')
    await btn('下一页节点').click()
    assert.equal(await strategy.locator('.latency-tag:not([data-tone="timeout"])').count(),12)
    await strategy.getByText('173 ms').waitFor()
    await btn('代理节点').click()
    await page.setViewportSize({width:920, height:685})
    await page.mouse.move(100, 8)
    await page.locator('.toast').waitFor({state:'hidden'})
    await capture('vpn-small')
    await btn('筛选与测速设置').click()
    await page.getByLabel('筛选协议').selectOption('SS')
    assert.equal(await page.locator('.node-card').count(),18)
    await capture('filter-light')
    await page.getByLabel('测速地址').click()
    await page.waitForFunction(()=>document.querySelector('[aria-label="测速地址"]').matches(':open'))
    await capture('select-light')
    await page.keyboard.press('Escape')
    await btn('清除筛选').click()
    await page.keyboard.press('Escape')
    assert.equal(await btn('返回顶部').locator('svg').count(),0)
    await page.locator('.page-scroll').evaluate(e=>e.scrollTop=e.scrollHeight)
    await btn('返回顶部').locator('svg').waitFor()
    await page.waitForFunction(()=>document.querySelector('.current-node.pinned .card-skin')?.offsetHeight===62)
    assert.ok(await page.locator('.current-node .card-skin').evaluate(el=>getComputedStyle(el).backdropFilter.includes('blur')))
    assert.equal(await page.locator('.current-node .toggle button').count(),3)
    assert.equal(await page.locator('.nodes').evaluate(el=>getComputedStyle(el).paddingBottom),'58px')
    await capture('nodes-pinned')
    await inspectGlow('.current-node .card-skin',false)
    await btn('规则').click()
    await page.getByRole('button',{name:'规则',exact:true,pressed:true}).waitFor()
    await btn('全局').click()
    await btn('返回顶部').click()
    await page.waitForFunction(()=>document.querySelector('.page-scroll').scrollTop===0)
    await btn('返回顶部').locator('svg').waitFor({state:'detached'})
    await btn('收起实时流量').click()
    await page.locator('.chart').waitFor({state:'detached'})
    const beforeHeight = await page.locator('.vpn-nav').evaluate(e=>e.clientHeight)
    await page.evaluate(() => {
      window.bubbleTransitions = []
      document.addEventListener('transitionrun',event=>{
        if (!event.pseudoElement && event.propertyName === 'opacity' && event.target.matches('.bubble'))
          window.bubbleTransitions.push(event.target.classList.contains('pulse-enter-active') ? 'in' : 'out')
      })
    })
    await btn('展开实时流量').click()
    await page.locator('.glass-card').getByText('64.67').waitFor()
    assert.ok(await page.locator('.glass-card').evaluate(card=>{
      const metrics = [...card.querySelectorAll('.metric')]
      return metrics.length===3 && new Set(metrics.map(el=>el.offsetTop)).size===1 &&
        card.querySelector('.chart').offsetHeight>=74 && metrics.every(el=>{
          const unit = el.querySelector('small').getBoundingClientRect()
          const number = el.querySelector('strong').getBoundingClientRect()
          return el.querySelector('svg') && unit.left>=number.right && unit.top<number.bottom && unit.height<number.height
        })
    }))
    assert.equal(await page.locator('.vpn-nav').evaluate(e=>e.clientHeight),beforeHeight)
    const bottom = async locator=>locator.evaluate(el=>el.getBoundingClientRect().bottom)
    await page.waitForFunction(()=>Math.abs(document.querySelector('.glass-card').getBoundingClientRect().bottom-document.querySelector('.panel.subscriptions').getBoundingClientRect().bottom)<1)
    assert.ok(Math.abs(await bottom(page.locator('.glass-card'))-await bottom(page.locator('.panel.subscriptions')))<1)
    await page.mouse.move(100,8)
    await capture('traffic-glass')
    const frames = await page.evaluate(async ()=>{
      const images = new Set()
      const canvas = document.querySelector('.chart canvas')
      window.sampleTraffic()
      for (let i=0;i<10;i++) {
        await new Promise(requestAnimationFrame)
        images.add(canvas.toDataURL())
      }
      return images.size
    })
    assert.ok(frames>2,'expected movement between traffic polls')
    const inspectTraffic = async selector => {
      const chart = page.locator(selector+' canvas')
      await chart.hover()
      const tip = page.locator('.traffic-tip')
      await tip.getByText(/↓ .*B\/s/).waitFor()
      await tip.getByText(/↑ .*B\/s/).waitFor()
      const bounds = await page.locator(selector+' .traffic-dots, '+selector+'.traffic-dots').boundingBox()
      await page.mouse.move(bounds.x+3,bounds.y+bounds.height-3)
      await page.waitForTimeout(230)
      assert.ok(await chart.evaluate(canvas=>{
        const {width:w,height:h} = canvas
        const pixels = canvas.getContext('2d').getImageData(0,0,w,h).data
        const alpha = (x,y)=>pixels[4*(y*w+x)+3]
        for(let x=0;x<w;x++) if(alpha(x,0)||alpha(x,h-1)) return false
        for(let y=0;y<h;y++) if(alpha(0,y)||alpha(w-1,y)) return false
        return true
      }), 'magnified dots fit inside the canvas')
      await page.mouse.move(100,8)
      await tip.waitFor({state:'detached'})
    }
    await inspectTraffic('.glass-card .chart')
    await btn('收起实时流量').click()
    await page.waitForFunction(()=>window.bubbleTransitions.includes('in'))
    assert.deepEqual(await page.evaluate(()=>window.bubbleTransitions),['out','in'])
    await btn('展开实时流量').click()
    await btn('连接管理').click()
    await proxy.click()
    assert.equal(await proxy.getAttribute('aria-checked'), 'false')
    await proxy.click()
    await btn('代理节点').click()
    await btn('切换到深色主题').click()
    await page.setViewportSize({width:1140, height:800})
    await page.mouse.move(100,8)
    await page.locator('.toast').waitFor({state:'hidden'})
    await capture('vpn-dark')
    await btn('规则列表').click()
    await page.locator('.rule-cards').waitFor()
    assert.equal(await page.locator('.rule-card').count(),80)
    await capture('rules-dark')
    await btn('下一页').click()
    assert.equal(await page.locator('.rule-card').count(),7)
    await page.getByLabel('搜索规则').fill('media')
    await page.locator('.rule-cards').getByText('未采用').waitFor()
    assert.equal(await page.locator('.rule-card').count(),1)
    await page.getByLabel('搜索规则').clear()
    await btn('筛选设置').click()
    await page.getByLabel('规则类型').selectOption('MATCH')
    await page.keyboard.press('Escape')
    await page.locator('.rule-cards').getByText(/默认代理/).waitFor()
    assert.equal(await page.locator('.rule-card').count(),1)
    await btn('连接管理').click()
    assert.equal(await btn('1 分钟').getAttribute('aria-pressed'),'true')
    await page.locator('.page-scroll').evaluate(e=>e.scrollTop=0)
    await page.mouse.move(100,8)
    assert.equal(await page.locator('.panel.subscriptions').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(24, 24, 24)')
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor),'rgb(28, 28, 28)')
    await page.waitForFunction(()=>document.querySelector('.card-skin').offsetWidth === document.querySelector('.dash-grid').offsetWidth)
    await capture('dashboard')
    assert.equal(await page.locator('.plot .peak,.chart-card .axis,.chart-card .more').count(),0)
    assert.equal(await page.locator('.summary-grid > div').evaluateAll(items=>new Set(items.map(el=>el.offsetTop)).size),1)
    assert.ok(await page.locator('.plot canvas').evaluate(canvas=>{
      const {data} = canvas.getContext('2d').getImageData(0, Math.floor(canvas.height/2), canvas.width, 1)
      return data.some((value,i)=>i%4===0 && value===70 && data[i+1]===203 && data[i+2]===220)
    }), 'cyan dots separate upload and download')
    await btn('界面设置').click()
    await cardOption('零速时点亮流量分隔线').check()
    await cardOption('深色模式悬浮光晕').uncheck()
    await btn('连接管理').click()
    await page.evaluate(()=>window.idleSample())
    await page.waitForTimeout(950)
    await page.locator('.glass-card').hover()
    assert.equal(await page.locator('.glass-card').evaluate(el=>getComputedStyle(el,'::after').opacity),'0')
    await page.mouse.move(100,8)
    await page.waitForTimeout(400)
    assert.ok(await page.locator('.plot canvas').evaluate(canvas=>{
      const {data} = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
      let dots = 0
      for (let i=0;i<data.length;i+=4) {
        if (data[i+3]<200 || data[i+2]-data[i]<60) continue
        if (Math.abs(Math.floor(i/4/canvas.width)-canvas.height/2)>4) return false
        dots++
      }
      return dots>30
    }),'idle samples only light up the middle row')
    await capture('zero-speed')
    await btn('界面设置').click()
    await cardOption('零速时点亮流量分隔线').uncheck()
    await cardOption('深色模式悬浮光晕').check()
    await page.getByRole('slider',{name:/光晕半径/}).press('ArrowRight')
    assert.equal(await page.evaluate(()=>localStorage.getItem('manta.glowRadius')),'72')
    await page.getByRole('slider',{name:/光晕半径/}).press('ArrowLeft')
    await page.evaluate(()=>window.sampleTraffic())
    await btn('连接管理').click()
    await btn('收起侧栏').click()
    await page.locator('aside').waitFor({state:'hidden'})
    await inspectGlow('.glass-card')
    await capture('traffic-collapsed-sidebar')
    await page.mouse.move(100,8)
    await page.locator('.page-scroll').evaluate(el=>el.scrollTop=130)
    await page.waitForTimeout(400)
    await capture('glass-over-content')
    await page.locator('.page-scroll').evaluate(el=>el.scrollTop=0)
    await btn('收起实时流量').click()
    await btn('展开侧栏').click()
    await page.locator('.traffic-dock:not(.compact) .bubble').waitFor()
    await btn('展开实时流量').click()
    await inspectTraffic('.plot')
    await page.evaluate(()=>window.sampleBursts())
    await page.locator('.plot canvas').hover()
    await page.locator('.traffic-tip').getByText('↓ 0 B/s').waitFor()
    await page.waitForTimeout(350)
    await capture('traffic-refraction')
    await page.mouse.move(100,8)
    for (const minutes of [5,10]) {
      await btn(minutes+' 分钟').click()
      await page.mouse.move(100,8)
      const [oldPeak,newPeak] = await page.locator('.plot canvas').evaluate(async (canvas,minutes)=>{
        const ctx = canvas.getContext('2d')
        const height = (start,end)=>{
          const w = canvas.width
          const h = Math.floor(canvas.height/2)
          const pixels = ctx.getImageData(0,0,w,h).data
          for (let y=0; y<h; y++) for (let x=Math.floor(w*start); x<w*end; x++) {
            if (pixels[(y*w+x)*4+3]>140) return h-y
          }
          return 0
        }
        window.samplePeak(minutes,0)
        await new Promise(resolve=>setTimeout(resolve,900))
        const oldPeak = [height(.4,.6)], newPeak = [height(.85,1)]
        window.samplePeak(minutes,1600)
        const end = performance.now()+900
        while (performance.now()<end) {
          await new Promise(requestAnimationFrame)
          oldPeak.push(height(.4,.6))
          newPeak.push(height(.85,1))
        }
        return [oldPeak,newPeak]
      },minutes)
      assert.ok(oldPeak[0]>oldPeak.at(-1) && new Set(oldPeak).size>3)
      assert.ok(newPeak[0]<newPeak.at(-1) && new Set(newPeak).size>3)
    }
    await btn('1 分钟').click()
    await page.evaluate(()=>window.sampleTraffic())
    await page.locator('.picker-face img').waitFor()
    assert.equal(await page.locator('.node-picker optgroup').count(),0)
    assert.equal(await page.locator('.node-picker option .latency-tag').count(),24)
    assert.deepEqual(await page.locator('.node-picker option .latency-tag').evaluateAll(tags=>tags.slice(0,5).map(t=>t.dataset.tone)),['fast','fast','moderate','slow','timeout'])
    await page.getByLabel('快速选择节点').click()
    await capture('node-picker')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.manta-mark').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(57, 137, 255)')
    assert.equal(await page.locator('.brand').evaluate(e=>getComputedStyle(e).color),'rgb(57, 137, 255)')
    await page.setViewportSize({width:1420,height:1000})
    await capture('dashboard-wide')
    const gripBox = await grip.boundingBox()
    await page.mouse.move(gripBox.x+2,gripBox.y+220)
    await page.waitForFunction(()=>document.querySelector('.side-grip').style.getPropertyValue('--pointer-y')==='220px')
    await capture('sidebar-hover')
    await page.mouse.move(100,8)
    await btn('代理设置').click()
    await capture('settings-dark')
    await btn('连接管理').click()
    await btn('测试所有网站').click()
    const lookupsBeforeRefresh = await page.evaluate(()=>window.ipLookups)
    await btn('刷新出口 IP').click()
    assert.equal(await page.evaluate(()=>window.ipLookups),lookupsBeforeRefresh+1)
    await btn('显示 IP').waitFor()
    assert.equal(await page.getByText('192.0.2.1').count(),0)
    await btn('显示 IP').click()
    await page.getByText('192.0.2.1').waitFor()
    await page.setViewportSize({width:1140,height:800})
    await page.locator('.page-scroll').evaluate(e=>e.scrollTop=e.scrollHeight)
    await btn('返回顶部').waitFor()
    await page.locator('.core-panel.pinned').waitFor()
    await page.waitForFunction(()=>document.querySelector('.card-skin').offsetHeight===62)
    assert.ok(await page.locator('.card-skin').evaluate(el=>getComputedStyle(el).backdropFilter.includes('blur')))
    await page.waitForFunction(()=>document.querySelector('.card-skin').offsetWidth===720)
    await inspectGlow('.core-panel .card-skin')
    await capture('dashboard-more')
    await page.evaluate(()=>document.documentElement.dataset.glass='frost')
    await page.waitForTimeout(350)
    await capture('dashboard-frost')
    await page.evaluate(()=>document.documentElement.dataset.glass='liquid')
    await page.waitForTimeout(350)
    await inspectGlow('.dashboard-top')
    await page.setViewportSize({width:1536,height:820})
    await page.waitForTimeout(350)
    await page.locator('.page-scroll').evaluate(el=>el.scrollTop=el.scrollHeight)
    const wideGap = await bottom(page.locator('.page-scroll')) - await bottom(page.locator('.dash-grid'))
    assert.ok(wideGap>=13 && wideGap<=21, 'Dashboard bottom inset: '+wideGap)
    await capture('dashboard-wide-bottom')
    await page.setViewportSize({width:920,height:685})
    assert.ok(await page.locator('.page-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth))
    const modesBox = await page.locator('.routing-modes').boundingBox()
    assert.ok(modesBox.x > (await page.locator('.method').boundingBox()).x + (await page.locator('.method').boundingBox()).width)
    assert.ok(modesBox.x + modesBox.width < (await power.boundingBox()).x)
    await btn('返回顶部').click()
    await page.waitForFunction(()=>!document.querySelector('.core-panel.pinned') && document.querySelector('.card-skin').offsetHeight > 120)
    await btn('查看活动连接').click()
    await page.locator('.chart').waitFor()
    assert.equal(await page.locator('.connection').count(),3)
    await capture('traffic')
    await btn('界面设置').click()
    const checkGlass = async liquid => {
      const {rgb,filter} = await page.locator('.glass-card').evaluate(el=>{
        const css = getComputedStyle(el)
        return {rgb:css.backgroundColor.match(/\d+/g).slice(0,3),filter:css.backdropFilter}
      })
      assert.equal(new Set(rgb).size,1,'glass tint is neutral')
      assert.ok(filter.includes(liquid ? 'blur(3.5px)' : 'blur(18px)'),filter)
      assert.equal(filter.includes('url('),liquid)
    }
    await btn('毛玻璃').click()
    assert.equal(await page.evaluate(()=>localStorage.getItem('manta.glassStyle')),'frost')
    await checkGlass(false)
    await btn('液态玻璃').click()
    await checkGlass(true)
    await btn('拓扑图').click()
    assert.equal(await page.evaluate(()=>localStorage.getItem('manta.connectionView')),'topology')
    await btn('流量连接').click()
    await page.evaluate(()=>window.mapTraffic(8))
    const scene = page.locator('.scene')
    const peer = page.locator('.peer[data-id="map1"]')
    await peer.waitFor()
    await page.waitForTimeout(450)
    const gridImage = () => page.locator('.topology canvas').evaluate(el=>el.toDataURL())
    const countDots = () => page.locator('.topology canvas').evaluate(canvas=>{
      const ctx = canvas.getContext('2d')
      const {data} = ctx.getImageData(0,0,canvas.width,canvas.height)
      let sum = 0
      for (let i=3; i<data.length; i+=4) sum+=data[i]
      return sum
    })
    assert.ok(await countDots()>0,'the grid is visible before pointer movement')
    assert.equal(await scene.locator('ellipse').count(),0)
    const grid = await gridImage()
    await page.evaluate(()=>window.mapTraffic(8,1))
    const linkParticles = page.locator('.link .particle')
    await page.locator('.link[data-id="map2"] .particle.download').waitFor()
    assert.deepEqual(await linkParticles.evaluateAll(paths=>paths.map(p=>[p.parentNode.dataset.id,getComputedStyle(p).animationDirection])),
      [['map0','normal'],['map1','reverse'],['map2','normal'],['map2','reverse']])
    await linkParticles.evaluateAll(paths=>paths.forEach(path=>{
      const [animation] = path.getAnimations()
      animation.pause()
      animation.currentTime = 350
    }))
    await page.screenshot({path:'test-results/topology-flow.png'})
    await page.evaluate(()=>window.mapTraffic(8,1))
    await linkParticles.first().waitFor({state:'detached'})
    await capture('topology')
    const centerOf = async locator=>{
      const {x,y,width,height} = await locator.boundingBox()
      return {x:x+width/2,y:y+height/2}
    }
    const point = await centerOf(peer.locator('.tile'))
    await page.mouse.move(point.x,point.y)
    await page.waitForFunction(()=>document.querySelectorAll('.link.muted').length===7)
    await capture('topology-hover')
    assert.notEqual(await gridImage(),grid)
    await page.mouse.click(point.x,point.y)
    await page.locator('.inspector').getByText('media.example').waitFor()
    await page.waitForTimeout(350)
    await capture('topology-details')
    await page.setViewportSize({width:1390,height:840})
    await page.waitForTimeout(500)
    await capture('topology-wide')
    await btn('关闭详情').click()
    await page.setViewportSize({width:920,height:685})
    await page.waitForTimeout(650)
    await page.mouse.move(point.x,point.y)
    await page.mouse.down()
    await page.mouse.move(point.x-44,point.y+33,{steps:5})
    await page.mouse.up()
    assert.ok(Math.abs((await centerOf(peer.locator('.tile'))).x-point.x+44)<1)
    assert.equal(await page.locator('.inspector').count(),0)
    await page.mouse.wheel(0,-145)
    await page.waitForFunction(()=>document.querySelector('.tool-bubble output').textContent!=='100%')
    await page.waitForTimeout(300)
    assert.equal(await scene.evaluate(el=>getComputedStyle(el).outlineStyle),'none')
    const hub = page.locator('.hub-glass')
    const startHub = await centerOf(hub)
    const blank = await scene.evaluate(svg=>{
      const {x,y} = svg.getBoundingClientRect()
      for(let i=20;i<300;i+=10) if (document.elementFromPoint(x+i,y+100)===svg) return {x:x+i,y:y+100}
    })
    await page.mouse.move(blank.x,blank.y)
    await page.mouse.down()
    await page.mouse.move(blank.x+50,blank.y+20)
    await page.mouse.up()
    assert.ok(Math.abs((await centerOf(hub)).x-startHub.x-50)<1)
    await btn('恢复布局').hover()
    await page.waitForTimeout(450)
    const zoomedGrid = await gridImage()
    const framesOnReset = await btn('恢复布局').evaluate(async button=>{
      const output = document.querySelector('.tool-bubble output')
      const samples = new Set([output.textContent])
      button.click()
      const end = performance.now()+420
      while (performance.now()<end) {
        await new Promise(requestAnimationFrame)
        samples.add(output.textContent)
      }
      return samples.size
    })
    assert.ok(framesOnReset>3)
    assert.notEqual(await gridImage(),zoomedGrid,'the lattice follows the zoom')
    const resetGrid = await gridImage()
    await btn('放大').click()
    await page.waitForTimeout(310)
    assert.notEqual(await gridImage(),resetGrid)
    await btn('放大').click()
    await btn('放大').click()
    await page.waitForTimeout(310)
    const nearDouble = await countDots()
    await btn('恢复布局').click()
    await page.waitForTimeout(450)
    assert.ok(Math.abs(nearDouble/await countDots()-1)<.12,'the grid refills as zoom approaches 2x')
    assert.equal(await page.locator('.tool-bubble output').innerText(),'100%')
    assert.ok(Math.abs((await centerOf(peer.locator('.tile'))).x-point.x)<1)
    const wire = await page.locator('.link[data-id="map1"] .hit').evaluate(path=>{
      const pt = path.getPointAtLength(path.getTotalLength()*.5).matrixTransform(path.getScreenCTM())
      return {x:pt.x,y:pt.y}
    })
    await page.mouse.move(wire.x,wire.y)
    await page.locator('.link.lit[data-id="map1"]').waitFor()
    await page.mouse.click(wire.x,wire.y)
    await page.locator('.inspector').getByText('media.example').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.inspector').waitFor({state:'detached'})
    await page.evaluate(()=>window.mapTraffic(7))
    await page.locator('.branch-leave-active').waitFor({state:'attached'})
    await page.locator('.link[data-id="map7"]').waitFor({state:'detached'})
    await page.evaluate(()=>window.mapTraffic(30))
    await page.locator('.branch-enter-active').first().waitFor({state:'attached'})
    await btn('下一页').click()
    await page.waitForFunction(()=>document.querySelectorAll('.peer').length===6)
    await btn('搜索连接').click()
    await page.getByRole('searchbox').fill('dns.example')
    await page.waitForFunction(()=>document.querySelectorAll('.peer').length===4)
    await btn('关闭搜索').click()
    await page.waitForTimeout(380)
    await capture('topology-dense')
    await page.evaluate(()=>window.sampleTraffic())
    await page.waitForTimeout(400)
    await page.locator('.peer').first().press('Enter')
    await page.locator('.inspector').waitFor()
    await page.evaluate(()=>window.mapTraffic(0))
    await page.locator('.empty-map.vacant').waitFor()
    assert.equal(await page.locator('.empty-map').innerText(),'暂无节点')
    assert.ok(await page.locator('.empty-map').evaluate(el=>{
      const box = el.getBoundingClientRect(), map = el.parentElement.getBoundingClientRect()
      return Math.abs(box.left+box.width/2-map.left-map.width/2)<1 && map.bottom-box.bottom<25
    }))
    await page.waitForTimeout(400)
    await capture('topology-empty')
    await page.locator('.inspector').waitFor({state:'detached'})
    await page.evaluate(()=>window.sampleTraffic())
    await btn('断开全部').click()
    await btn('取消').click()
    await btn('切换到跟随系统主题').click()
    await btn('切换到浅色主题').click()
    await page.waitForTimeout(350)
    await capture('topology-light')
    await btn('切换到深色主题').click()
    await btn('界面设置').click()
    await btn('列表').click()
    await btn('流量连接').click()
    await btn('切换到跟随系统主题').click()
    await btn('切换到浅色主题').click()
    await page.setViewportSize({width:920, height:685})
    await page.mouse.move(8,8)
    await capture('traffic-light')
    assert.equal(await page.locator('.rate-up').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
    assert.ok(await page.locator('.subscriptions').evaluate(el => el.scrollWidth <= el.clientWidth))
    await btn('筛选设置').click()
    await page.getByLabel('连接协议').waitFor()
    await page.getByLabel('连接进程').selectOption('player.exe')
    assert.equal(await page.locator('.connection').count(),1)
    await btn('清除筛选').click()
    await page.keyboard.press('Escape')
    await page.evaluate(()=>window.sampleTraffic(53))
    await btn('下一页').click()
    assert.equal(await page.locator('.connection').count(),3)
    await page.evaluate(()=>window.sampleTraffic())
    await page.getByLabel('搜索连接').fill('player')
    assert.equal(await page.getByLabel('搜索连接').evaluate(el=>getComputedStyle(el).boxShadow),'none')
    assert.equal(await page.locator('.connection').count(), 1)
    await btn('断开 media.example').click()
    await page.getByLabel('搜索连接').clear()
    assert.equal(await page.locator('.connection').count(), 2)
    await btn('断开全部').click()
    await btn('确认断开').click()
    await page.getByText('暂无活动连接').waitFor()
    await btn('订阅管理').click()
    await page.evaluate(()=>{ window.nodeProbes=[] })
    await btn('使用策略').click()
    await page.evaluate(()=>window.simulateAutomatic())
    await btn('当前策略').waitFor()
    await btn('连接管理').click()
    await page.locator('.auto-route').getByText('日本S01 | IEPL').waitFor()
    assert.equal(await page.locator('.auto-route .latency-tag').innerText(),'89 ms')
    assert.deepEqual(await page.evaluate(()=>window.nodeProbes),[])
    assert.equal(await page.locator('.node-overview > .line').count(),0)
    const checkCentered = async () => {
      const summaries = page.locator('.dash-grid .auto-summary')
      assert.equal(await summaries.count(),2)
      assert.ok(await summaries.evaluateAll(items=>items.every(body=>{
        const bounds = body.getBoundingClientRect()
        const rows = [...body.children].map(el=>el.getBoundingClientRect())
        return rows.every(rect=>Math.abs(rect.left+rect.right-bounds.left-bounds.right)<2)
          && Math.abs(rows[0].top+rows.at(-1).bottom-bounds.top-bounds.bottom)<2
      })))
      assert.ok(await page.locator('.auto-route').evaluate(row=>{
        const label = row.querySelector('strong')
        const text = document.createRange()
        text.selectNodeContents(label)
        return label.clientWidth <= Math.ceil(text.getBoundingClientRect().width)
          && row.scrollWidth <= row.parentElement.clientWidth
      }))
    }
    await checkCentered()
    assert.equal(await page.getByLabel('快速选择节点').count(),0)
    await page.locator('.toast').waitFor({state:'hidden'})
    await capture('dashboard-automatic')
    await page.evaluate(()=>window.simulateAutomatic(false))
    await page.locator('.node-overview').getByText('线路重试中').waitFor()
    assert.equal(await page.locator('.node-overview .auto-summary > span').innerText(),'线路重试中')
    await checkCentered()
    await capture('dashboard-automatic-retry')
    await page.evaluate(()=>window.simulateAutomatic())
    await btn('界面设置').click()
    await btn('顶部栏').click()
    await page.locator('.traffic-strip .chart').waitFor()
    assert.equal(await page.locator('.traffic-strip .rate-memory').count(),0)
    assert.ok(await page.locator('.strip-content, .strip-content > *').evaluateAll(els=>els.every(el=>{
      const style=getComputedStyle(el)
      return style.borderLeftWidth==='0px' && style.borderRightWidth==='0px'
    })))
    assert.equal(await page.locator('.traffic-dock').count(),0)
    await capture('appearance')
    await inspectTraffic('.traffic-strip .chart')
    const animationSetting = page.getByRole('group',{name:'界面动画'})
    await animationSetting.getByText('关闭').click()
    assert.equal(await page.locator('.vpn-nav').evaluate(nav=>getComputedStyle(nav,'::before').transitionDuration),'0s')
    const stripChart = page.locator('.traffic-strip canvas')
    const pixels = () => stripChart.evaluate(async canvas => {
      await new Promise(requestAnimationFrame)
      return canvas.toDataURL()
    })
    const flat = await pixels()
    await stripChart.hover()
    assert.notEqual(await pixels(),flat,'the lens should distort a stationary grid')
    await page.mouse.move(100,8)
    assert.equal(await pixels(),flat,'the grid should recover when the pointer leaves')
    await animationSetting.getByText('开启').click()
    await page.setViewportSize({width:800,height:650})
    assert.ok(await page.locator('.traffic-strip .rate-memory').isHidden())
    await page.setViewportSize({width:801,height:650})
    assert.equal(await page.locator('.traffic-strip .rate-memory').count(),0)
    const minimum = {width:680,height:560}
    await page.setViewportSize(minimum)
    await btn('收起侧栏').waitFor()
    assert.equal(await btn('侧边栏').getAttribute('aria-pressed'),'true')
    await capture('appearance-compact')
    await btn('悬浮窗').click()
    await page.locator('.glass-card').waitFor()
    await page.waitForTimeout(350)
    assert.ok(await page.locator('.glass-card .rate-memory').isVisible())
    assert.ok(await bottom(btn('网络适配器')) < (await page.locator('.glass-card').boundingBox()).y)
    await capture('minimum-traffic')
    await page.evaluate(()=>window.sampleRate(1023.95*1024,999.99*1024))
    assert.ok(await page.locator('.glass-card').evaluate(card=>{
      const metrics = [...card.querySelectorAll('.metric')]
      return metrics.every((metric,i)=>!i || metrics[i-1].querySelector('small').getBoundingClientRect().right <
        metric.querySelector('strong').getBoundingClientRect().left)
    }),'long readings stay separated at minimum width')
    await page.evaluate(()=>window.sampleTraffic())
    await btn('顶部栏').click()
    const slide = await page.locator('.vpn-nav').evaluate(async nav=>{
      const offset = ()=>new DOMMatrix(getComputedStyle(nav,'::before').transform).m42
      const start = offset()
      const button = nav.querySelector('[aria-label="连接管理"]')
      button.click()
      const frames = []
      const until = performance.now()+360
      while(performance.now()<until) {
        await new Promise(requestAnimationFrame)
        frames.push(offset())
      }
      return {start, frames, end:button.offsetTop}
    })
    assert.ok(slide.frames.some(y=>y>slide.end && y<slide.start))
    assert.equal(slide.frames.at(-1),slide.end)
    await page.locator('.card-skin').waitFor()
    await page.waitForTimeout(350)
    await capture('compact-sidebar')
    async function checkFlow(pinned) {
      // Measure visible packets and the fraction of the lane travelled per second.
      const sample = () => page.locator('.data-stream').evaluate(async svg=>{
        const packets = Array.from(svg.querySelectorAll('.packet'))
        const position = ()=>packets[0].transform.baseVal[0].matrix.e / svg.viewBox.baseVal.width
        const start = position(), time = performance.now()
        await new Promise(resolve=>setTimeout(resolve,220))
        const speed = (position()-start+1)%1 * 1000/(performance.now()-time)
        const density = packets.filter(p=>Number(p.getAttribute('opacity'))>.5).length
        return {speed,density}
      })
      await page.evaluate(()=>window.sampleRate(0,0))
      await page.waitForTimeout(2300)
      const idle = await sample()
      await page.evaluate(pinned=>window.sampleRate(...(pinned ? [0,67108864] : [67108864,0])),pinned)
      const rising = await sample()
      await page.waitForTimeout(1400)
      const busy = await sample()
      await page.evaluate(()=>window.sampleRate(0,67108864,true))
      const falling = await sample()
      console.log(pinned?'Pinned':'Card',{idle,rising,busy,falling})
      assert.ok(idle.speed>0 && idle.speed<rising.speed && rising.speed<busy.speed)
      assert.ok(idle.speed>.14 && idle.density>=(pinned?14:28))
      assert.ok(idle.density<rising.density && rising.density<busy.density)
      assert.ok(idle.density<falling.density && falling.density<busy.density)
      await page.evaluate(()=>window.sampleTraffic())
    }
    await checkFlow(false)
    await page.locator('.page-scroll').evaluate(el=>el.scrollTop=240)
    await page.waitForTimeout(500)
    const pinnedStream = page.locator('.core-panel.pinned .overview .data-stream')
    assert.ok((await pinnedStream.boundingBox()).width > 50)
    const packet = pinnedStream.locator('rect.packet').first()
    const position = await packet.getAttribute('transform')
    await page.waitForTimeout(90)
    assert.notEqual(await packet.getAttribute('transform'),position)
    await capture('compact-pinned')
    await checkFlow(true)
    for (const name of ['订阅管理','代理节点','规则列表','流量连接','代理设置','界面设置','网络适配器']) {
      await page.locator('nav').getByRole('button',{name,exact:true}).click()
      const body = page.locator(name==='网络适配器' ? 'article.panel' : '.page-scroll')
      await body.waitFor()
      await page.waitForTimeout(350)
      await capture('minimum-'+name)
      if (name!=='网络适配器') assert.equal(await body.locator('.identity').count(),0)
      if (name==='订阅管理') {
        const add = btn('添加订阅')
        const before = await add.boundingBox()
        await body.evaluate(el=>el.scrollTop=el.scrollHeight)
        assert.deepEqual(await add.boundingBox(),before)
        await add.click()
        await page.waitForFunction(()=>document.querySelector('.page-scroll').scrollTop===0 && document.activeElement.matches('.import input'))
        await btn('取消添加').click()
      }
      if (name==='界面设置') {
        await btn('跟随系统').click()
        await page.locator('.theme .lucide-monitor').waitFor()
        await btn('浅色').click()
      }
      assert.ok(await body.evaluate(el=>el.scrollWidth<=el.clientWidth),name+' 超出最小窗口宽度')
    }
    await btn('界面设置').click()
    await page.setViewportSize({width:1120,height:763})
    await page.getByRole('button',{name:'侧边栏',pressed:true}).waitFor()
    await page.setViewportSize(minimum)
    await btn('悬浮菜单').click()
    await btn('打开菜单').click()
    const menu = page.locator('aside:popover-open')
    await menu.waitFor()
    assert.ok(await menu.evaluate(el=>getComputedStyle(el).backdropFilter.includes('blur')))
    await btn('连接管理').click()
    await page.locator('.card-skin').waitFor()
    await page.waitForTimeout(350)
    assert.equal(await menu.count(),0)
    const strip = await page.locator('.traffic-strip').boundingBox()
    assert.ok(Math.abs(strip.x+strip.width/2-minimum.width/2)<1)
    assert.ok(await page.locator('.strip-content').evaluate(el=>el.scrollWidth<=el.clientWidth))
    const gaps = await page.locator('.strip-content').evaluate(el=>{
      const boxes = Array.from(el.children,x=>x.getBoundingClientRect()).filter(box=>box.width).sort((a,b)=>a.x-b.x)
      return boxes.slice(1).map((box,i)=>box.x-boxes[i].right)
    })
    assert.equal(gaps.length,2)
    assert.ok(Math.min(...gaps)>=12 && Math.max(...gaps)-Math.min(...gaps)<1)
    const skin = page.locator('.card-skin')
    const top = (await skin.boundingBox()).y
    const positions = () => page.locator('.strip-content > *, .strip-content .metric > *').evaluateAll(elements=>
      elements.map(el=>[el.getBoundingClientRect().left,el.getBoundingClientRect().width]))
    const fixed = await positions()
    for (const rate of [0, 1023.99*1024, 101.23*1024*1024]) {
      await page.evaluate(rate=>window.sampleRate(rate,rate),rate)
      await page.waitForTimeout(70)
      assert.deepEqual(await positions(),fixed)
      assert.ok(await page.locator('.strip-content .metric strong').evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth)))
    }
    await page.evaluate(()=>window.sampleTraffic())
    await capture('compact-header')
    for(const y of [3,65,240,0]) {
      await page.locator('.page-scroll').evaluate((el,y)=>el.scrollTop=y,y)
      await page.waitForTimeout(100)
      assert.ok(Math.abs((await skin.boundingBox()).y-top)<1)
    }
    await btn('打开菜单').click()
    await capture('compact-menu')
    await page.keyboard.press('Escape')
    await btn('打开菜单').waitFor()
    await btn('打开菜单').click()
    await btn('界面设置').click()
    await btn('悬浮窗').click()
    await btn('切换到深色主题').click()
    await btn('打开菜单').click()
    await btn('连接管理').click()
    await page.locator('.page-scroll').evaluate(e=>e.scrollTop=e.scrollHeight)
    await btn('返回顶部').waitFor()
    await page.waitForTimeout(420)
    const bubble = page.locator('.bubble')
    assert.ok(Math.abs(await bottom(bubble)-await bottom(btn('返回顶部')))<1)
    const centers = await page.locator('.bar .theme svg, .window-controls svg').evaluateAll(icons=>icons.map(icon=>{
      const box = icon.getBoundingClientRect()
      return box.left+box.width/2
    }))
    assert.equal(centers.length,4)
    const spacing = centers.slice(1).map((x,i)=>x-centers[i])
    assert.ok(Math.max(...spacing)-Math.min(...spacing)<1, 'Window button spacing: '+spacing)
    await btn('展开实时流量').click()
    await page.waitForTimeout(350)
    await page.locator('.page-scroll').evaluate(el=>el.scrollTop=el.scrollHeight)
    const positionsOnClose = await btn('收起实时流量').evaluate(async button=>{
      const cards = document.querySelector('.dash-grid')
      const frames = [cards.getBoundingClientRect().bottom]
      button.click()
      const until = performance.now()+400
      while(performance.now()<until) {
        await new Promise(requestAnimationFrame)
        frames.push(cards.getBoundingClientRect().bottom)
      }
      return frames
    })
    assert.ok(positionsOnClose.at(-1)-positionsOnClose[0]>100)
    assert.ok(new Set(positionsOnClose).size>3, 'Dashboard should slide down over multiple frames')
    await capture('dashboard-docks')
    await btn('打开菜单').click()
    await capture('floating-menu-dark')
    await btn('规则列表').click()
    await page.locator('.dock .pager').waitFor()
    await page.waitForTimeout(350)
    for (const selector of ['.search','.filter-trigger','.pager','.back-top']) {
      assert.equal((await page.locator('.dock '+selector).boundingBox()).height,(await bubble.boundingBox()).height,selector)
      assert.ok(Math.abs(await bottom(bubble)-await bottom(page.locator('.dock '+selector)))<1,selector)
    }
    const smallBubble = await bubble.boundingBox()
    const panel = await page.locator('.panel.subscriptions').boundingBox()
    const controls = await page.locator('.dock .page-controls').boundingBox()
    assert.deepEqual([smallBubble.x-panel.x,panel.y+panel.height-smallBubble.y-smallBubble.height,
      panel.x+panel.width-controls.x-controls.width,panel.y+panel.height-controls.y-controls.height],[10,10,10,10])
    assert.ok((await page.locator('.dock .search').boundingBox()).x > smallBubble.x+smallBubble.width)
    await capture('list-docks')
    await btn('展开实时流量').click()
    await page.waitForTimeout(350)
    assert.ok(await page.locator('.glass-card').evaluate(el=>getComputedStyle(el).backdropFilter.includes('blur')))
    const trafficWindow = await page.locator('.glass-card').boundingBox()
    assert.equal(trafficWindow.x,smallBubble.x)
    assert.ok((await page.locator('.dock .search').boundingBox()).x > trafficWindow.x + trafficWindow.width)
    assert.ok((await page.locator('.dock .search input').boundingBox()).width >= 130)
    assert.equal(await bottom(page.locator('.dock .pager')),await bottom(page.locator('.glass-card')))
    await capture('floating-traffic-dark')
    await btn('打开菜单').click()
    await btn('代理节点').click()
    await page.locator('.nodes').waitFor()
    await page.waitForTimeout(350)
    await page.locator('.page-scroll').evaluate(el=>el.scrollTop=el.scrollHeight)
    await page.waitForTimeout(300)
    assert.ok(await bottom(page.locator('.node-list')) < trafficWindow.y)
    const clearance = (await page.locator('.dock .search').boundingBox()).x - trafficWindow.x - trafficWindow.width
    assert.ok(clearance>=8 && clearance<=18, 'Search clearance: '+clearance)
    await inspectGlow('.current-node .card-skin')
    await capture('node-docks-expanded')
    await btn('收起实时流量').click()
    await btn('切换到跟随系统主题').click()
    await btn('切换到浅色主题').click()
    await page.setViewportSize({width:1120,height:763})
    await btn('打开菜单').click()
    await btn('界面设置').click()
    assert.equal(await btn('悬浮菜单').getAttribute('aria-pressed'),'true')
    await btn('悬浮窗').click()
    await btn('展开实时流量').click()
    await page.locator('.glass-card').waitFor()
    await btn('顶部栏').click()
    await page.evaluate(() => {
      const [plan] = window.subscriptions.list().items
      sessionStorage.setItem('previewPlans',JSON.stringify(['香港线路','日本线路','测试订阅名称很长的情况','备用订阅'].map((name,i)=>({
        ...plan,id:'plan'+i,name,host:'subscription.example.com',
        usage:{...plan.usage,upload:2147483648,download:10737418240}
      }))))
    })
    await page.reload()
    await btn('打开菜单').click()
    await btn('界面设置').click()
    assert.equal(await btn('顶部栏').getAttribute('aria-pressed'),'true')
    await btn('侧边栏').click()
    await btn('收起侧栏').waitFor()
    await btn('订阅管理').click()
    const plans = page.locator('.plan-grid .plan')
    await plans.nth(3).waitFor()
    for (const [width,columns] of [[1500,2],[1000,2],[680,1]]) {
      await page.setViewportSize({width,height:760})
      await page.waitForTimeout(350)
      assert.equal(await plans.evaluateAll(cards=>new Set(cards.map(c=>c.offsetLeft)).size),columns)
      assert.ok(await plans.evaluateAll(cards=>cards.every(c=>c.scrollWidth<=c.clientWidth)))
      if (width===1500) await capture('subscription-grid')
    }
    await page.evaluate(()=>{
      window.movedPlans = []
      document.addEventListener('transitionrun', event=>{
        if (event.target.matches('.plan-move') && event.propertyName==='transform') window.movedPlans.push(event.target)
      })
    })
    await btn('移除订阅 日本线路').click()
    await btn('确认移除').click()
    await btn('移除订阅 日本线路').waitFor({state:'detached'})
    assert.equal(await plans.count(),3)
    assert.ok(await page.evaluate(()=>window.movedPlans.length>0))
    await btn('界面设置').click()
    await btn('English').click()
    await btn('Appearance').waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'),'en')
    assert.equal(await btn('English').getAttribute('aria-pressed'),'true')
    await page.reload()
    await btn('Appearance').waitFor()
    for (const name of ['Appearance','Dashboard','Subscriptions','Proxy nodes','Rules','Connections','Proxy settings','Network adapters']) {
      await page.locator('nav').getByRole('button',{name,exact:true}).click()
      await page.waitForTimeout(340)
      const panel = page.locator(name==='Network adapters'?'article.panel':'.page-scroll')
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth),name+' overflows in English')
      await capture('english-'+name)
      if (name==='Subscriptions') {
        await btn('Edit subscription 香港线路').waitFor()
        await page.setViewportSize({width:1500,height:760})
        await page.waitForTimeout(350)
        await capture('english-grid')
        await page.setViewportSize({width:680,height:760})
      }
    }
    await btn('Appearance').click()
    await btn('中文').click()
    await btn('界面设置').waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN')
    assert.deepEqual(errors, [])
    console.log('UI preview OK')
  } finally { await browser.close() }
}

async function desktop() {
  // Use a disposable profile. Only edit preset names, never use Switch or Apply.
  const profile = fs.mkdtempSync(path.resolve('test-results/profiles-'))
  const dev = process.argv.includes('--dev')
  const source = dev || process.argv.includes('--source')
  const launch = () => electron.launch({
    executablePath: source ? require('electron') : path.resolve('release', 'Manta-' + require('../package.json').version, 'Manta.exe'),
    args: ['--user-data-dir=' + profile, ...(source ? [path.resolve('.')] : []), ...(dev ? ['--dev'] : [])],
    timeout: 25000
  })
  let app = await launch()
  let tempSheet
  try {
    const userData = await app.evaluate(({app}) => app.getPath('userData'))
    assert.equal(path.resolve(userData).toLowerCase(), profile.toLowerCase())
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    page.on('console', m => {
      if (m.type() === 'error' || m.text().startsWith('[vite]')) console.log(m.text().slice(0,160))
    })
    page.on('framenavigated', () => console.log('Desktop navigation'))
    if (dev) {
      await page.waitForURL('http://127.0.0.1:5173/')
      console.log('Electron loaded the Vue dev server')
    }
    page.on('pageerror', e => console.error(e.message))
    await page.locator('article, .empty button').first().waitFor({timeout:35000})
    assert.equal(await app.evaluate(({app}) => app.getName()), 'Manta')
    console.log('Desktop motion',await page.evaluate(()=>({ reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,transition:getComputedStyle(document.querySelector('.layout')).transitionDuration })))
    assert.equal(await page.title(), 'Manta')
    assert.equal(await page.locator('h1').innerText(), 'Manta')
    assert.equal(await page.locator('header .sidebar-toggle .manta-mark').count(), 1)
    // Capture link requests in this disposable instance without opening external applications.
    await app.evaluate(({shell})=>{
      globalThis.aboutRequests = []
      shell.openExternal = async url => { globalThis.aboutRequests.push(url) }
    })
    await page.getByRole('button',{name:'关于 Manta'}).click()
    const about = page.getByRole('dialog',{name:'关于 Manta'})
    await about.getByText('wong119685@gmail.com').click()
    await about.getByText('github.com/garrywon/Manta').click()
    assert.ok(await page.evaluate(()=>window.windowControls.openAboutLink('other').then(()=>false,()=>true)))
    assert.deepEqual(await app.evaluate(()=>globalThis.aboutRequests),['mailto:wong119685@gmail.com','https://github.com/garrywon/Manta'])
    await page.mouse.click(75,110)
    await about.waitFor({state:'hidden'})
    const icons = await app.evaluate(({app, nativeImage}) => ['manta', 'tray', 'manta-active', 'tray-active'].map(name =>
      nativeImage.createFromPath(app.getAppPath() + '/electron/assets/' + name + '.ico').getSize()
    ))
    assert.ok(icons.every(({width, height}) => width > 0 && width === height))
    console.log('Manta window and tray icons loaded', icons)
    assert.equal(await page.evaluate(() => !!window.network), true)
    const count = await page.locator('.adapter-picker option').count()
    assert.ok(count > 0, 'Failed to enumerate adapters')
    assert.equal(await page.getByRole('button',{name:'预览更改'}).isDisabled(), true)
    const control = name => page.getByRole('button',{name, exact:true})
    const minimum = await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getMinimumSize())
    assert.deepEqual(minimum,[680,560])
    const originalSize = await app.evaluate(({BrowserWindow})=>{
      const win = BrowserWindow.getAllWindows()[0]
      const size = win.getSize()
      win.setSize(...win.getMinimumSize())
      return size
    })
    await page.waitForFunction(()=>innerWidth<=682 && innerHeight<=562)
    await page.waitForTimeout(350)
    assert.ok(await page.locator('article.panel').evaluate(el=>el.scrollWidth<=el.clientWidth))
    await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),originalSize)
    console.log('Minimum window layout OK')
    await control('最大化').click()
    await control('向下还原').waitFor()
    assert.equal(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].isMaximized()), true)
    await control('向下还原').click()
    await control('最大化').waitFor()
    await control('最小化').click()
    await app.evaluate(async ({BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (!win.isMinimized()) await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Minimize timed out')), 3000)
        win.once('minimize', () => { clearTimeout(timer); resolve() })
      })
      win.restore()
    })
    await page.waitForFunction(() => !document.hidden)
    console.log('Maximize, restore and minimize OK')
    if (dev) {
      const sheet = 'hmr-' + require('node:crypto').randomUUID() + '.css'
      fs.writeFileSync(sheet, ':root{--live-test:before}', {flag:'wx'})
      tempSheet = sheet
      await page.evaluate(async file => {
        window.testHmr = true
        await import('/' + file)
      }, sheet)
      await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--live-test') === 'before')
      fs.writeFileSync(sheet, ':root{--live-test:after}')
      await page.waitForFunction(() => window.testHmr && getComputedStyle(document.documentElement).getPropertyValue('--live-test') === 'after')
      console.log('Live CSS updated without reloading Electron')
      await page.getByRole('button',{name:'切换到深色主题'}).click()
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
      assert.equal(await app.evaluate(({nativeTheme}) => nativeTheme.themeSource), 'dark')
      await page.getByRole('button',{name:'切换到跟随系统主题'}).click()
      await page.locator('.theme .lucide-monitor').waitFor()
      assert.equal(await app.evaluate(({nativeTheme}) => nativeTheme.themeSource), 'system')
      await page.getByRole('button',{name:'切换到浅色主题'}).click()
      await page.getByRole('button',{name:'切换到深色主题'}).click()
    }
    const frames = await page.evaluate(async()=>{
      const layout = document.querySelector('.layout')
      const aside = layout.querySelector('aside')
      const widths = new Set()
      document.querySelector('.sidebar-toggle').click()
      const start = performance.now()
      while (performance.now()-start < 400) {
        await new Promise(requestAnimationFrame)
        widths.add(aside.offsetWidth)
      }
      return widths.size
    })
    console.log('Sidebar intermediate widths:',frames)
    assert.ok(frames>2)
    assert.equal(await page.locator('.sidebar-toggle').getAttribute('aria-expanded'),'false')
    await page.getByRole('button',{name:'展开侧栏'}).click()
    console.log('Desktop read OK:', count, 'adapters. Active form errors:', await page.locator('.invalid').count())
    const manage = page.getByRole('button', {name: '管理网关 192.168.0.3', exact: true})
    if (await manage.count()) {
      await manage.click()
      await page.getByLabel('配置名称').fill('桌面持久化测试')
      await page.getByRole('button', {name:'保存'}).click()
      await page.getByRole('button', {name:'管理桌面持久化测试'}).waitFor()
      await app.close()
      app = await launch()
      const reopened = await app.firstWindow()
      await reopened.getByRole('button', {name:'管理桌面持久化测试'}).waitFor({timeout:35000})
      if (dev) assert.equal(await reopened.evaluate(() => document.documentElement.dataset.theme), 'dark')
      console.log('Both gateway presets detected. Preset name persisted across Electron restart.')
    }
    const last = await app.firstWindow()
    const child = app.process()
    await app.evaluate(({Tray}) => {
      const original = Tray.prototype.setContextMenu
      Tray.prototype.setContextMenu = function (menu) {
        globalThis.testTray = this
        globalThis.testMenu = menu
        return original.call(this, menu)
      }
    })
    await last.getByRole('button', { name: '刷新网卡', exact: true }).click()
    // The native menu is rebuilt asynchronously after the Vue render and tray IPC.
    const labels = await app.evaluate(async () => {
      const until = Date.now() + 35000
      while (Date.now() < until && !globalThis.testMenu?.items.find(item=>item.label==='网卡快捷配置')?.submenu.items.some(item => item.label === '刷新网卡')) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      return globalThis.testMenu?.items.flatMap(item => [item.label,...(item.submenu?.items.map(i=>i.label) || [])]) || []
    })
    assert.ok(labels.includes('退出 Manta'))
    for (const label of ['仪表板','规则模式','全局模式','直连模式','订阅','系统代理','TUN 模式','重启内核','轻量模式','复制环境变量','打开目录','更多']) {
      assert.ok(labels.includes(label),label)
    }
    assert.equal(await app.evaluate(()=>globalThis.testMenu.items.find(i=>i.label==='重启内核').enabled),false)
    assert.ok(labels.includes('刷新网卡'))
    if (await last.getByRole('button', {name:'管理桌面持久化测试'}).count()) {
      assert.ok(labels.some(label => label.startsWith('桌面持久化测试')))
    }
    // A hidden renderer may stop scheduling animation frames. Observe the native window.
    const hide = async () => {
      await last.getByRole('button', { name: '关闭窗口' }).click()
      await app.evaluate(async ({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]
        if (!win.isVisible()) return
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Window is still visible')), 3000)
          win.once('hide', () => { clearTimeout(timer); resolve() })
        })
      })
    }
    await hide()
    console.log('Close button hid the native window')
    const refreshed = await app.evaluate(async ({BrowserWindow}) => {
      const message = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Hidden tray refresh timed out')), 35000)
        globalThis.testTray.displayBalloon = ({content}) => { clearTimeout(timer); resolve(content) }
        globalThis.testMenu.items.find(item=>item.label==='网卡快捷配置').submenu.items.find(item => item.label === '刷新网卡').click()
      })
      return [message, BrowserWindow.getAllWindows()[0].isVisible()]
    })
    assert.deepEqual(refreshed, ['已刷新网卡。', false])
    console.log('Read-only tray action completed in background')
    await app.evaluate(() => { globalThis.testTray.emit('click') })
    assert.equal(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].isVisible()), true)
    await hide()
    const closing = app.waitForEvent('close', { timeout: 9000 })
    await app.evaluate(() => {
      setImmediate(() => globalThis.testMenu.items.find(item => item.label === '退出 Manta').click())
    })
    await closing
    assert.equal(child.exitCode, 0)
    app = null
    console.log('Tray menu, hide, restore and quit OK')
  } finally {
    await app?.close()
    if (tempSheet) fs.unlinkSync(tempSheet)
  }
}
;(process.argv.includes('--desktop') ? desktop() : preview()).catch(error => {
  console.error(error)
  process.exitCode = 1
})
