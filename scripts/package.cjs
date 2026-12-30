const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const runtime = path.dirname(require('electron'))
const brandExe = require('./brand-exe.cjs')
const { verifyCore } = require('../electron/mihomo.cjs')
const { productName, version } = require('../package.json')
const release = path.join(root, 'release')
const name = productName + '-' + version

function stage(out) {
  const executable = path.join(out, productName + '.exe')
  const dest = path.join(out, 'resources', 'app')
  fs.mkdirSync(dest, { recursive: true })
  for (const file of fs.readdirSync(runtime)) {
    const from = path.join(runtime, file)
    if (file === 'electron.exe') {
      brandExe(from, executable)
      continue
    }
    const to = path.join(out, file)
    fs.cpSync(from, to, { recursive: true, filter: source => path.basename(source) !== 'default_app.asar' })
  }
  for (const file of ['dist', 'windows', 'electron', 'package.json']) {
    fs.cpSync(path.join(root, file), path.join(dest, file), { recursive: true })
  }
  fs.mkdirSync(path.join(dest, 'core'), { recursive: true })
  fs.mkdirSync(path.join(dest, 'src'), { recursive:true })
  fs.copyFileSync(path.join(root,'src','regions.mjs'), path.join(dest,'src','regions.mjs'))
  fs.mkdirSync(path.join(dest,'node_modules','flag-icons'), {recursive:true})
  fs.copyFileSync(path.join(root,'node_modules','flag-icons','country.json'), path.join(dest,'node_modules','flag-icons','country.json'))
  for (const file of ['mihomo.exe', 'LICENSE', 'SOURCE.txt', 'geoip.dat', 'geosite.dat']) {
    fs.copyFileSync(path.join(root, 'core', file), path.join(dest, 'core', file))
  }
  for (const name of ['yaml','undici']) {
    fs.cpSync(path.join(root, 'node_modules', name), path.join(dest, 'node_modules', name), { recursive: true })
  }
  for (const name of ['vue', 'lucide-vue-next', 'flag-icons']) {
    fs.copyFileSync(path.join(root, 'node_modules', name, 'LICENSE'), path.join(out, 'LICENSE-' + name + '.txt'))
  }
  fs.copyFileSync(path.join(root, 'README.md'), path.join(out, 'README.md'))
}

function portable() {
  const out = path.join(release, name)
  stage(out)
  const archive = out + '-win-' + process.arch + '.zip'
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Compress-Archive -LiteralPath $env:MANTA_SOURCE -DestinationPath $env:MANTA_ZIP -CompressionLevel Fastest -Force -ErrorAction Stop'
  ], { stdio: 'inherit', env: { ...process.env, MANTA_SOURCE: out, MANTA_ZIP: archive } })
  console.log(archive)
}

function installer() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('请使用 Windows x64 版 Node.js 生成安装包。')
  }
  const compiler = path.join(root, 'node_modules/innosetup-compiler/bin/ISCC.exe')
  const filename = name + '-Setup-x64'
  fs.mkdirSync(release, { recursive:true })
  // Never include files left over from a previous portable build.
  const tmp = fs.mkdtempSync(path.join(release, '.manta-stage-'))
  try {
    const app = path.join(tmp, 'app')
    stage(app)
    const prepare = path.join(tmp, 'prepare-upgrade.exe')
    require('./build-service.cjs')('scripts/PrepareUpgrade.cs', prepare)
    execFileSync(compiler, [
      '/Qp', '/DAppVersion=' + version, '/DStage=' + app, '/DPrepareUpgrade=' + prepare, '/O' + tmp, '/F' + filename,
      path.join(__dirname, 'installer.iss')
    ], { stdio:'inherit' })
    const output = path.join(release, filename + '.exe')
    fs.renameSync(path.join(tmp, filename + '.exe'), output)
    console.log(output)
  } finally {
    fs.rmSync(tmp, { recursive:true, force:true, maxRetries:3 })
  }
}

verifyCore().then(process.argv.includes('--portable') ? portable : installer)
  .catch(error => { console.error(error); process.exitCode = 1 })
