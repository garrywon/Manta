const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const windows = process.env.SystemRoot || 'C:\\Windows'
const candidates = [
  path.join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(windows, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
]
const csc = candidates.find(candidate => fs.existsSync(candidate))
if (!csc) throw Error('未找到 .NET Framework C# 编译器 csc.exe，请确认系统已安装 .NET Framework 4.x。')

function build(source, output, references = []) {
  fs.mkdirSync(path.dirname(output), { recursive: true })
  const temp = output + '.tmp.exe'
  try {
    execFileSync(csc, [
      '/nologo', '/optimize+', '/target:winexe', '/platform:x64',
      '/out:' + temp, '/r:System.dll', '/r:System.Core.dll', ...references,
      path.join(root, source)
    ], { stdio: 'inherit', windowsHide: true })
    fs.renameSync(temp, output)
    console.log('Built', path.relative(root, output))
  } finally {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp) } catch {}
  }
}

module.exports = build
if (require.main === module) {
  const outDir = path.join(root, 'electron', 'native')
  build('service/MantaTunService.cs', path.join(outDir, 'manta-tun-service.exe'), ['/r:System.ServiceProcess.dll'])
  build('windows/WidgetCorners.cs', path.join(outDir, 'widget-corners.exe'))
}
