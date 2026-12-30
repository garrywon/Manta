$ErrorActionPreference = 'Stop'
# Load only the comparison and restore logic. No WinINet assembly or registry access.
$path = Join-Path $PSScriptRoot '..\windows\system-proxy.ps1'
$tree = [Management.Automation.Language.Parser]::ParseFile($path, [ref]$null, [ref]$null)
foreach ($name in 'Test-MantaSame','Restore-MantaProxy','Get-MantaPorts') {
    $func = $tree.Find({ param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -eq $name }, $true)
    . ([scriptblock]::Create($func.Extent.Text))
}
$Backup = Join-Path $PSScriptRoot ('mock-proxy-' + [guid]::NewGuid().ToString() + '.dat')
$original = @{ Flags = 15; Server = 'previous.invalid:7777' }
$owned = @{ Flags = 3; Server = '127.0.0.1:9800' }
$record = @{ original = $original; owned = $owned }
if ((Get-MantaPorts $owned) -ne '9800') { throw 'missing port' }
if ((Get-MantaPorts @{Flags=1;Server='old:8888'}) -ne 'off') { throw 'stale port' }
if ((Get-MantaPorts @{Flags=5}) -ne 'PAC') { throw 'PAC mode' }
if ((Get-MantaPorts @{Flags=3;Server='http=user:pass@fake:7800;https=[::1]:7801'}) -ne 'HTTP 7800 / HTTPS 7801') { throw 'protocol ports' }
$script:changes = 0
function Read-MantaProxy { return $script:mock }
function Set-MantaProxy($Value) { $script:mock = $Value; $script:changes++ }
$script:mock = $owned
if ((Restore-MantaProxy $record) -ne 0 -or $script:changes -ne 1 -or $script:mock.Flags -ne 15) { throw 'restore failed' }
if ((Restore-MantaProxy $record) -ne 0 -or $script:changes -ne 1) { throw 'not idempotent' }
$script:mock = @{ Flags = 3; Server = 'external.invalid:8888' }
if ((Restore-MantaProxy $record) -ne 3 -or $script:changes -ne 1) { throw 'changed external proxy' }
$script:mock = @{ Flags = 1; Server = $owned.Server }
if ((Restore-MantaProxy $record) -ne 3 -or $script:changes -ne 1) { throw 'overwrote external change to flags' }
function Test-MantaListener($Number) {
    if ($Number -ne 9800) { throw 'unexpected port' }
    return $script:listening
}
$script:mock = $owned
$script:listening = $true
try { Restore-MantaProxy $record -Automatic; throw 'accepted live port' }
catch { if ($_.Exception.Message -ne 'Cannot confirm stale proxy') { throw } }
if ($script:changes -ne 1) { throw 'changed a live proxy' }
$script:listening = $false
if ((Restore-MantaProxy $record -Automatic) -ne 0 -or $script:changes -ne 2) { throw 'stale proxy not restored' }
$script:mock = @{Flags=3; Server='external.invalid:8888'}
if ((Restore-MantaProxy $record -Automatic) -ne 3 -or $script:changes -ne 2) { throw 'automatic recovery changed external proxy' }
'Simulated WinINet restore and external ownership checks OK'
