# Manta 开发与验证

[返回使用说明](../README.md)

Manta 使用 Vue 3 和 Electron，面向 Windows x64。开发环境需要 Node.js 22.12 或更高版本、npm、Windows PowerShell 5.1、系统网络管理模块，以及 Windows 自带的 .NET Framework 4.x（用于构建原生 TUN 服务）。

## 启动和打包

首次从 Git 克隆项目后，在项目根目录运行 `npm run core:install`，下载并校验代理和打包所需的 `core/mihomo.exe`。已有该文件时可跳过。双击项目根目录的脚本即可运行，首次缺少依赖时会执行 `npm ci`。

| 操作 | 结果 |
| --- | --- |
| 双击 `启动前端.bat` | 直接打开 Electron 开发版，读取真实网卡。保存 Vue 或 CSS 文件后窗口会热更新。右键托盘选择「退出 Manta」会停止本地开发服务。 |
| 双击 `打包.bat` | 使用随项目依赖安装的 Inno Setup 编译器生成 `release/Manta-<版本>-Setup-x64.exe`。 |

日常开发不需要运行打包脚本。请先退出旧版客户端。开发版使用本机回环地址 `127.0.0.1:5173`，请保持该端口空闲。修改 Electron 主进程或预加载脚本后需重新启动。浏览器预览、Electron 热更新版和打包版使用不同的本地存储，快捷配置与主题分别保存。

**开发版连接真实网卡。** 修改表单和预览不会写入网络，点击快捷项的「切换」或手动编辑后的「授权并应用」会请求实际修改。需要单独使用模拟网卡时，运行 `npm run dev:web`，按控制台中的地址访问。

## 常用命令

在项目根目录执行 `npm ci` 安装依赖。以下命令也在项目根目录执行。

| 命令 | 功能 |
| --- | --- |
| `npm start` | 构建并运行桌面版，使用本机网卡 |
| `npm run dev` | 直接启动带 Vue 热更新的 Electron 开发版，使用本机网卡 |
| `npm run dev:web` | 单独启动模拟预览服务，不自动打开浏览器 |
| `npm run package` | 在 `release` 下生成 Windows x64 安装包，与 `打包.bat` 相同 |
| `npm run package:portable` | 单独生成便携版目录和 ZIP，供免安装使用或桌面测试 |
| `npm test` | 输入校验、脚本语法与模拟配置事务测试 |
| `npm run test:ui` | 构建后用 Edge 验证模拟数据交互与布局 |
| `npm run test:subscriptions` | 用隔离的 Electron 和本机模拟服务验证导入、定时更新、加密存储、筛选、移除和后台托盘切换 |
| `npm run build:service` | 使用系统自带 .NET Framework 编译器生成原生 TUN 服务 `electron/native/manta-tun-service.exe`（`npm run dev` 和打包前也会自动构建） |
| `node tests/guard-local.cjs` | 普通权限下以独立模式验证原生 TUN 服务的管道鉴权、内核启动与退出清理，虚拟网卡保持关闭 |
| `npm run test:core` | 用真实内核与本机回环模拟节点验证三种转发模式、延迟、流量与断开连接，不启用 TUN 或系统代理 |
| `npm run test:desktop` | 先运行 `npm run package:portable`，再在独立测试目录中验证网卡读取和快捷配置持久化，不写入系统网络 |
| `node tests/ui.cjs --desktop --source` | 使用已构建的前端和本地 Electron 做同样的桌面验证，不需要生成便携包 |
| `node tests/ui.cjs --desktop --dev` | 验证 Electron 开发版、样式热更新、主题和预设持久化 |
| `npm run test:dialog` | 隐藏窗口，验证真实的 60 秒倒计时取消逻辑 |

## TUN 授权与服务

- TUN 提权由原生 Windows 服务 `MantaTun-<hash>` 负责，源码在 `service/MantaTunService.cs`，构建产物为 `electron/native/manta-tun-service.exe`。`npm run build:service` 使用系统自带的 .NET Framework `csc.exe` 编译；`npm run dev` 和打包前也会自动构建。
- 首次初始化时请求一次 UAC：服务 exe 和 mihomo 内核副本被复制到 `C:\Program Files\Manta\TunService\MantaTun-<hash>\`，校验内核 SHA-256 后注册为 **DemandStart（按需启动）** 的 LocalSystem 服务，并只给当前用户授予启动、停止和查询权限。
- 服务通过命名管道接收 Electron 指令，校验客户端进程路径后启动并监控 mihomo，使用 Job Object 保证服务或会话结束时清理内核进程。Manta 启动时在后台按需启动服务，退出 Manta 时停止，服务和空闲 5 分钟后也会自行停止，不会开机常驻。
- 「代理设置 → TUN 授权 → 清除授权」会停止 TUN、卸载服务并删除受保护目录中的服务与内核副本；之后需要重新初始化。服务日志位于 `C:\ProgramData\Manta\tun-service.log`。
- 旧版计划任务 / PowerShell 提权方案已移除；初始化时会清理同名旧计划任务。

## 项目资源

- 修改 `electron/assets/manta.svg` 后运行 `npm run icons`，重新生成 PNG 和多尺寸 ICO，重启客户端查看效果。
- 代理内核及离线数据的版本、下载地址和校验值见 [core/SOURCE.txt](../core/SOURCE.txt)。分发前请阅读 [Mihomo 许可证](../core/LICENSE)。
- 使用说明的截图放在 [screenshots](screenshots/) 中。请使用模拟数据，避免公开真实的订阅凭据、网卡信息和连接记录。
