[Setup]
AppId=Manta.Desktop
AppName=Manta
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}
AppPublisher=garrywon
AppPublisherURL=https://github.com/garrywon/Manta
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DefaultDirName={localappdata}\Programs\Manta
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\Manta.exe
SetupIconFile={#Stage}\resources\app\electron\assets\manta.ico
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; Flags: unchecked

[Files]
Source: "{#PrepareUpgrade}"; Flags: dontcopy
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Manta"; Filename: "{app}\Manta.exe"; AppUserModelID: "Manta.Desktop"
Name: "{userdesktop}\Manta"; Filename: "{app}\Manta.exe"; IconFilename: "{app}\resources\app\electron\assets\manta.ico"; Tasks: desktopicon; AppUserModelID: "Manta.Desktop"

[Run]
Filename: "{app}\Manta.exe"; Description: "启动 Manta"; Flags: nowait postinstall skipifsilent unchecked

[Messages]
SetupAppTitle=安装
SetupWindowTitle=安装 %1
ButtonBack=上一步(&B)
ButtonNext=下一步(&N)
ButtonInstall=安装(&I)
ButtonOK=确定
ButtonCancel=取消
ButtonYes=是(&Y)
ButtonNo=否(&N)
ButtonFinish=完成(&F)
ButtonBrowse=浏览(&B)...
ButtonWizardBrowse=浏览(&R)...
ButtonNewFolder=新建文件夹(&M)
BrowseDialogTitle=浏览文件夹
BrowseDialogLabel=选择文件夹，然后点击“确定”。
ExitSetupTitle=退出安装
ExitSetupMessage=安装尚未完成，确定要退出吗？
WizardSelectDir=选择安装位置
SelectDirDesc=将 [name] 安装到哪个文件夹？
SelectDirLabel3=[name] 将安装到以下文件夹。
SelectDirBrowseLabel=点击“下一步”继续，或点击“浏览”选择其他文件夹。
DiskSpaceGBLabel=至少需要 [gb] GB 可用空间。
DiskSpaceMBLabel=至少需要 [mb] MB 可用空间。
DirExistsTitle=文件夹已存在
DirExists=文件夹 %1 已存在。要继续安装到该文件夹吗？
WizardSelectTasks=其他选项
SelectTasksDesc=选择安装选项
SelectTasksLabel2=选择需要的选项，然后点击“下一步”。
WizardReady=准备安装
ReadyLabel1=即将安装 [name]。
ReadyLabel2a=点击“安装”继续，或点击“上一步”修改设置。
ReadyLabel2b=点击“安装”继续。
ReadyMemoDir=安装位置
ReadyMemoTasks=其他选项
WizardPreparing=准备安装
PreparingDesc=正在准备安装 [name]。
ApplicationsFound=以下应用正在使用需要更新的文件。请先从托盘退出 Manta。
CloseApplications=自动关闭应用
DontCloseApplications=不关闭应用
WizardInstalling=正在安装
InstallingLabel=正在安装 [name]，请稍候。
StatusClosingApplications=正在关闭应用...
StatusCreateDirs=正在创建文件夹...
StatusExtractFiles=正在解压文件...
StatusCreateIcons=正在创建快捷方式...
StatusSavingUninstall=正在保存卸载信息...
StatusRunProgram=正在完成安装...
FinishedHeadingLabel=[name] 安装完成
FinishedLabel=[name] 已安装，可以从开始菜单启动。
FinishedLabelNoIcons=[name] 已安装。
ClickFinish=点击“完成”退出安装向导。
UninstallAppTitle=卸载
UninstallAppFullTitle=卸载 %1
ConfirmUninstall=确定要卸载 %1 及其所有组件吗？
WizardUninstalling=正在卸载
UninstallStatusLabel=正在卸载 %1，请稍候。
StatusUninstalling=正在卸载 %1...
UninstalledAll=已成功卸载 %1。

[Code]
function CloseManta(const Dir: String): String;
var
  Code: Integer;
begin
  Result := '';
  if not FileExists(AddBackslash(Dir) + 'Manta.exe') then Exit;
  Log('Preparing Manta upgrade in ' + Dir);
  if not FileExists(ExpandConstant('{tmp}\prepare-upgrade.exe')) then
    ExtractTemporaryFile('prepare-upgrade.exe');
  if not Exec(ExpandConstant('{tmp}\prepare-upgrade.exe'), '"' + RemoveBackslashUnlessRoot(Dir) + '"',
              ExpandConstant('{tmp}'), SW_HIDE, ewWaitUntilTerminated, Code) then
    Result := '无法启动升级检查。请关闭 Manta 后重试。'
  else if Code = 1 then
    Result := '旧版 Manta 尚未退出，或安装文件仍被占用。请在系统托盘中退出 Manta，等待代理关闭后重试。'
  else if Code = 3 then
    Result := '无法写入安装目录。请检查目录权限，或选择当前用户可写入的目录。'
  else if Code <> 0 then
    Result := '无法确认旧版 Manta 已安全退出。请从系统托盘退出 Manta 后重试。';
  Log('Manta upgrade check returned ' + IntToStr(Code));
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  PreviousDir, TargetDir: String;
begin
  Result := '';
  TargetDir := ExpandConstant('{app}');
  WizardForm.PreparingLabel.Caption := '正在检查旧版本，等待 Manta 关闭代理并退出…';
  if RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\Manta.Desktop_is1',
      'Inno Setup: App Path', PreviousDir) and (PreviousDir <> '') and
      (CompareText(PreviousDir, TargetDir) <> 0) then
    Result := CloseManta(PreviousDir);
  if Result = '' then Result := CloseManta(TargetDir);
end;
