param([Parameter(Mandatory)][string]$Payload)
$ErrorActionPreference = 'Stop'
if ($Payload -notmatch '^[a-zA-Z0-9+/]+=*$') { exit 11 }
$options = @('-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File', ('"{0}\apply.ps1"' -f $PSScriptRoot), '-Payload', $Payload)
try {
    $process = Start-Process -FilePath "$PSHOME\powershell.exe" -ArgumentList $options -WindowStyle Hidden -Verb RunAs -PassThru -Wait
    exit $process.ExitCode
} catch { exit 10 }
