param(
    [Parameter(Mandatory)][int]$ParentId,
    [Parameter(Mandatory)][ValidatePattern('^manta-tun-[a-f0-9]{48}$')][string]$PipeName,
    [Parameter(Mandatory)][ValidateRange(1,65535)][int]$Control,
    [Parameter(Mandatory)][ValidateRange(1,65535)][int]$Port,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9+/]+=*$')][string]$Home64
)
$ErrorActionPreference = 'Stop'
$parent = [Diagnostics.Process]::GetProcessById($ParentId)
$null = $parent.Handle
$pipe = [IO.Pipes.NamedPipeClientStream]::new('.', $PipeName, [IO.Pipes.PipeDirection]::InOut,
    [IO.Pipes.PipeOptions]::Asynchronous, [Security.Principal.TokenImpersonationLevel]::Identification)
$core = $null
try {
    $pipe.Connect(5000)
    if ($parent.HasExited) { exit 5 }
    $binary = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\core\mihomo.exe')).Path
    $image = [IO.File]::OpenRead($binary)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $digest = [BitConverter]::ToString($sha.ComputeHash($image)).Replace('-', '') }
    finally { $sha.Dispose() }
    if ($digest -ne '91252a65f22b21fe9185872f38b58e793c994bd2a3749df2327612c827eef292') { exit 3 }
    $directory = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Home64))
    if (-not [IO.Path]::IsPathRooted($directory) -or [IO.Path]::GetFileName($directory) -ne 'proxy-core' -or $directory.Contains('"')) { exit 4 }
    # A killed or crashed guard must also tear down its child and virtual adapter.
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class MantaJob {
    [DllImport("kernel32.dll")] static extern SafeFileHandle CreateJobObject(IntPtr attr, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(SafeFileHandle job, int kind, byte[] data, int len);
    [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr process);
    public static SafeFileHandle Create() {
        var job = CreateJobObject(IntPtr.Zero, null);
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION.BasicLimitInformation.LimitFlags
        var data = new byte[IntPtr.Size == 8 ? 144 : 112];
        BitConverter.GetBytes(0x2000).CopyTo(data, 16); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (job.IsInvalid || !SetInformationJobObject(job, 9, data, data.Length))
            throw new InvalidOperationException("Cannot create TUN job");
        return job;
    }
}
'@
    $job = [MantaJob]::Create()
    $bytes = [byte[]]::new(32)
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $secret = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    # Only bootstrap a loopback controller. Electron verifies it before enabling TUN.
    $config = @{ 'external-controller'="127.0.0.1:$Control"; secret=$secret; 'allow-lan'=$false; 'mixed-port'=$Port; 'bind-address'='127.0.0.1'
        'log-level'='silent'; 'geo-auto-update'=$false; 'mode'='rule'; 'rules'=@('MATCH,REJECT'); 'tun'=@{enable=$false} } | ConvertTo-Json -Compress
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $binary
    $start.Arguments = '-d "' + $directory + '"'
    $start.WorkingDirectory = [IO.Path]::GetDirectoryName($binary)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    foreach ($key in @($start.EnvironmentVariables.Keys)) {
        if ($key -match '^(CLASH_|MIHOMO_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|GODEBUG$)') { $start.EnvironmentVariables.Remove($key) }
    }
    $start.EnvironmentVariables['CLASH_CONFIG_STRING'] = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($config))
    $core = [Diagnostics.Process]::Start($start)
    if (-not [MantaJob]::AssignProcessToJobObject($job, $core.Handle)) { throw 'Cannot monitor TUN process' }
    $message = [Text.Encoding]::ASCII.GetBytes("$($core.Id) $secret`n")
    $pipe.Write($message,0,$message.Length)
    $read = $pipe.ReadAsync([byte[]]::new(1),0,1)
    while (-not $core.HasExited -and -not $parent.HasExited -and -not $read.IsCompleted) {
        Start-Sleep -Milliseconds 150
    }
} finally {
    try {
        if ($core -and -not $core.HasExited) { $core.Kill(); $null = $core.WaitForExit(4000) }
    } finally {
        if ($job) { $job.Dispose() }
        if ($image) { $image.Dispose() }
        $pipe.Dispose()
    }
}
