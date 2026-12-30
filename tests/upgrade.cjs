// Windows-only upgrade test. Run with node tests/upgrade.cjs as a normal user.
// No real install registration, shortcuts, VPN settings or user profiles.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { once } = require('node:events')
const wait = require('node:timers/promises').setTimeout

async function test() {
  fs.mkdirSync('test-results',{recursive:true})
  const dir = fs.mkdtempSync(path.resolve('test-results/upgrade-'))
  const stage = path.join(dir,'stage')
  const target = path.join(dir,'old Manta')
  const pkg = path.join(target,'resources','app')
  const helper = path.join(dir,'prepare-upgrade.exe')
  const setup = path.join(dir,'upgrade-test.exe')
  const marker = path.join(target,'updated.txt')
  const trace = path.join(pkg,'events.txt')
  const read = ()=>fs.readFileSync(trace,'utf8')
  const silent = {windowsHide:true,stdio:'inherit'}
  require('../scripts/build-service.cjs')('scripts/PrepareUpgrade.cs',helper)
  fs.mkdirSync(path.join(stage,'resources/app/electron/assets'),{recursive:true})
  fs.copyFileSync('electron/assets/manta.ico',path.join(stage,'resources/app/electron/assets/manta.ico'))
  fs.writeFileSync(path.join(stage,'updated.txt'),'ok')
  const script = fs.readFileSync('scripts/installer.iss','utf8')
    .replaceAll('Manta.Desktop','Manta.UpgradeFixture')
    .replace('[Setup]', '[Setup]\nUninstallable=no\nUsePreviousAppDir=no')
    .replace(/\[Icons\][\s\S]*?\[Messages\]/,'[Messages]')
  fs.writeFileSync(path.join(dir,'fixture.iss'),script)
  execFileSync('node_modules/innosetup-compiler/bin/ISCC.exe',[
    '/Q','/DAppVersion='+require('../package.json').version,'/DStage='+stage,'/DPrepareUpgrade='+helper,
    '/O'+dir,'/Fupgrade-test',path.join(dir,'fixture.iss')
  ],silent)
  const install = (kind)=>spawn(setup,['/DIR='+target,'/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART',
    '/LOG='+path.join(dir,kind+'.log')],silent)
  assert.deepEqual(await once(install('fresh'),'exit'),[0,null])
  assert.ok(fs.existsSync(marker))
  fs.cpSync(path.dirname(require('electron')),target,{recursive:true,filter:file=>path.basename(file)!=='electron.exe'})
  fs.mkdirSync(pkg,{recursive:true})
  fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'MantaFixture',main:'app.cjs'}))
  fs.copyFileSync('tests/upgrade-app.cjs',path.join(pkg,'app.cjs'))
  for (const kind of ['legacy','current','blocked']) {
    fs.unlinkSync(marker)
    fs.writeFileSync(trace,'')
    require('../package.json').version = kind==='legacy' ? '1.2.0' : '1.3.0'
    delete require.cache[require.resolve('../scripts/brand-exe.cjs')]
    const exe = path.join(target,'Manta.exe')
    require('../scripts/brand-exe.cjs')(require('electron'),exe)
    const child = spawn(exe,[],{...silent,env:{...process.env,TEST_CASE:kind}})
    const exited = once(child,'exit')
    for (let i=0; i<150 && !read().includes('ready'); i++) await wait(100)
    assert.match(read(),/ready/)
    const [code] = await once(install(kind),'exit')
    if (kind==='blocked') {
      assert.notEqual(code,0)
      assert.equal(child.exitCode,null)
      assert.ok(!fs.existsSync(marker))
      fs.writeFileSync(path.join(pkg,'finish'),'')
    } else {
      assert.equal(code,0,read())
      assert.ok(fs.existsSync(marker))
      assert.match(read(),kind==='legacy' ? /shortcut/ : /query/)
    }
    assert.deepEqual(await exited,[0,null])
    assert.match(read(),/proxy-off core-stopped quit/)
    console.log(kind,read())
  }
}
test().catch(error=>{console.error(error);process.exitCode=1})
