param(
    [Parameter(Mandatory)][int]$ParentId,
    [Parameter(Mandatory)][ValidatePattern('^manta-tun-[a-f0-9]{48}$')][string]$PipeName,
    [Parameter(Mandatory)][ValidateRange(1,65535)][int]$Control,
    [Parameter(Mandatory)][ValidateRange(1,65535)][int]$Port,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9+/]+=*$')][string]$Home64,
    [switch]$Elevated
)
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    if ($Elevated) { exit 2 }
    $arguments = @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',('"' + $PSCommandPath + '"'),
        '-ParentId',$ParentId,'-Control',$Control,'-Port',$Port,'-PipeName',$PipeName,'-Home64',$Home64,'-Elevated')
    try {
        Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -WindowStyle Hidden -ArgumentList $arguments
    } catch {
        $cause = $_.Exception.GetBaseException()
        if ($cause.NativeErrorCode -eq 1223 -or ($cause.HResult -band 65535) -eq 1223) { exit 1223 }
        exit 2
    }
    exit 0
}

& (Join-Path $PSScriptRoot 'tun-core.ps1') -ParentId $ParentId -Control $Control -Port $Port -PipeName $PipeName -Home64 $Home64
