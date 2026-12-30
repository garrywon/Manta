param(
    [Parameter(Mandatory)][ValidateSet('Start','Restore','ValidateOnly','Inspect')][string]$Mode,
    [string]$Backup,
    [int]$Port,
    [int]$CoreId,
    [switch]$Automatic
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

// Default LAN connection, current user. Only change flags and server, never the
// bypass list, PAC URL, WinHTTP settings, adapters or DNS.
public static class MantaWinInet {
    [StructLayout(LayoutKind.Sequential)]
    struct Options { public int size; public IntPtr name; public int count, error; public IntPtr data; }
    [StructLayout(LayoutKind.Sequential)]
    struct Option { public int key; public IntPtr value; }
    [DllImport("wininet.dll", EntryPoint="InternetQueryOptionW", SetLastError=true)]
    static extern bool Query(IntPtr handle, int opt, ref Options list, ref int size);
    [DllImport("wininet.dll", EntryPoint="InternetSetOptionW", SetLastError=true)]
    static extern bool Set(IntPtr handle, int opt, ref Options list, int size);
    [DllImport("wininet.dll", EntryPoint="InternetSetOptionW")]
    static extern bool Notify(IntPtr handle, int opt, IntPtr buffer, int size);
    [DllImport("kernel32.dll")]
    static extern IntPtr GlobalFree(IntPtr value);
    public class State { public int Flags; public string Server; }

    public static State Access(State write) {
        if (IntPtr.Size != 8) throw new PlatformNotSupportedException();
        Option[] options = {new Option { key = write == null ? 10 : 1 }, new Option { key = 2 }};
        var pin = GCHandle.Alloc(options, GCHandleType.Pinned);
        try {
            int size = Marshal.SizeOf(typeof(Options));
            Options list = new Options { size=size, count=2, data=pin.AddrOfPinnedObject() };
            if (write == null) {
                if (!Query(IntPtr.Zero, 75, ref list, ref size)) throw new InvalidOperationException();
                return new State { Flags=options[0].value.ToInt32(), Server=Marshal.PtrToStringUni(options[1].value) ?? "" };
            }
            options[0].value = new IntPtr(write.Flags);
            options[1].value = Marshal.StringToHGlobalUni(write.Server);
            if (!Set(IntPtr.Zero, 75, ref list, size)) throw new InvalidOperationException();
            Notify(IntPtr.Zero, 95, IntPtr.Zero, 0);
            Notify(IntPtr.Zero, 39, IntPtr.Zero, 0);
            Notify(IntPtr.Zero, 37, IntPtr.Zero, 0);
            return null;
        } finally {
            if (options[1].value != IntPtr.Zero) {
                if (write == null) GlobalFree(options[1].value);
                else Marshal.FreeHGlobal(options[1].value);
            }
            pin.Free();
        }
    }
}
'@
if ($Mode -eq 'ValidateOnly') { exit 0 }

function Read-MantaProxy { [MantaWinInet]::Access($null) }
function Get-MantaPorts($Settings) {
    if (!($Settings.Flags -band 2)) {
        if ($Settings.Flags -band 4) { return 'PAC' }
        return 'off'
    }
    $ports = foreach ($entry in ($Settings.Server -split '[;\s]+')) {
        if ($entry -match '^(?:(https?|socks|ftp)=)?[^;]+:(\d{1,5})/?$') {
            $number = [int]$Matches[2]
            if ($number -gt 0 -and $number -le 65535) {
                if ($Matches[1]) { $Matches[1].ToUpperInvariant() + ' ' + $number }
                else { [string]$number }
            }
        }
    }
    if (!$ports) { return 'unknown' }
    return ($ports -join ' / ')
}
if ($Mode -eq 'Inspect') {
    Get-MantaPorts (Read-MantaProxy)
    exit 0
}
function Set-MantaProxy($Value) {
    $state = New-Object MantaWinInet+State
    $state.Flags = $Value.Flags
    $state.Server = $Value.Server
    [void][MantaWinInet]::Access($state)
}
function Test-MantaSame($Left,$Right) {
    return $Left.Flags -eq $Right.Flags -and $Left.Server -ceq $Right.Server
}
function Test-MantaListener([int]$Number) {
    $network = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties()
    foreach ($endpoint in $network.GetActiveTcpListeners()) {
        if ($endpoint.Port -eq $Number) { return $true }
    }
    return $false
}
function Restore-MantaProxy($Record, [switch]$Automatic) {
    $now = Read-MantaProxy
    if (Test-MantaSame $now $Record.owned) {
        if ($Automatic) {
            # An interrupted session may have left a backup, but another
            # instance or a different program could now be using its port.
            if ($Record.owned.Flags -ne 3 -or $Record.owned.Server -notmatch '^127\.0\.0\.1:([0-9]{1,5})$') { throw 'Unknown proxy' }
            $number = [int]$Matches[1]
            if ($number -lt 1 -or $number -gt 65535 -or (Test-MantaListener $number)) { throw 'Cannot confirm stale proxy' }
            if (!(Test-MantaSame (Read-MantaProxy) $Record.owned)) { throw 'Settings changed' }
        }
        Set-MantaProxy $Record.original
        if (!(Test-MantaSame (Read-MantaProxy) $Record.original)) { throw 'Restore failed' }
    } elseif (!(Test-MantaSame $now $Record.original)) {
        # A different program now owns the system settings.
        [IO.File]::Delete($Backup)
        return 3
    }
    [IO.File]::Delete($Backup)
    return 0
}

try {
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    if ($Mode -eq 'Restore') {
        $data = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($Backup), $null, $scope)
        $record = [Text.Encoding]::UTF8.GetString($data) | ConvertFrom-Json
        exit (Restore-MantaProxy $record -Automatic:$Automatic)
    }

    if ($Port -lt 1 -or $Port -gt 65535 -or [IO.File]::Exists($Backup)) { exit 2 }
    $core = [Diagnostics.Process]::GetProcessById($CoreId)
    $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -OwningProcess $CoreId -ErrorAction Stop
    if (!$listener -or $core.HasExited) { exit 2 }
    $original = Read-MantaProxy
    $owned = @{ Flags = 3; Server = "127.0.0.1:$Port" }
    $record = @{ original = $original; owned = $owned }
    $data = [Text.Encoding]::UTF8.GetBytes(($record | ConvertTo-Json -Compress))
    $cipher = [Security.Cryptography.ProtectedData]::Protect($data, $null, $scope)
    $file = [IO.File]::Open($Backup, 'CreateNew', 'Write', 'None')
    try { $file.Write($cipher, 0, $cipher.Length) } finally { $file.Dispose() }

    try {
        if ($core.HasExited -or !(Test-MantaSame (Read-MantaProxy) $original)) { throw 'Settings changed' }
        Set-MantaProxy $owned
        if (!(Test-MantaSame (Read-MantaProxy) $owned)) { throw 'Enable failed' }
        [Console]::WriteLine('READY')
        [Console]::Out.Flush()
        # Closing the pipe (also on Electron failure) releases the proxy.
        $inputPipe = [Console]::OpenStandardInput()
        $read = $inputPipe.ReadAsync([byte[]]::new(1), 0, 1)
        while (!$read.Wait(1500) -and !$core.HasExited) {
            if (!(Test-MantaSame (Read-MantaProxy) $owned)) { break }
        }
    } finally { $status = Restore-MantaProxy $record }
    exit $status
} catch { exit 2 }
