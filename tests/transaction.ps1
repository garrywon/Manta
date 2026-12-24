$ErrorActionPreference = 'Stop'
$dir = Join-Path $PSScriptRoot '..\windows'
foreach ($script in (Get-ChildItem $dir -Filter '*.ps1')) {
    $parseErrors = $null
    $null = [Management.Automation.Language.Parser]::ParseFile($script.FullName,[ref]$null,[ref]$parseErrors)
    if ($parseErrors) { throw ($parseErrors | Out-String) }
}

# Import only the command builders and transaction logic. No UAC, UI or OS calls.
. "$dir\transaction.ps1"
$script:progressWriter = [IO.StringWriter]::new()
function Invoke-IPv4Command($Card, [string[]]$Arguments) {
    $script:commands.Add(($Arguments -join ' '))
    if ($script:commands.Count -eq $script:failAt) { throw 'Simulated rejection' }
}
function Read-Adapters { $script:fixture }
function Confirm-Network($Card) { $script:keep }
function Test-CurrentSettings($Request, $Config) {
    if ($Config.ip -eq '10.0.0.5') { return !$script:rollbackFails }
    return !$script:verifyFails
}
function Assert-Equal($Actual, $Expected) {
    if ($Actual -ne $Expected) { throw "Expected $Expected, received $Actual" }
}
function Reset-Fixture {
    $script:commands = New-Object 'System.Collections.Generic.List[string]'
    $script:failAt = -1
    $script:keep = $true
    $script:verifyFails = $script:rollbackFails = $false
    $old = [pscustomobject]@{ ipMode='manual'; ip='10.0.0.5'; mask='255.255.255.0'; gateway='10.0.0.1'; dnsMode='manual'; primary='10.0.0.1'; secondary='10.0.0.2' }
    $script:fixture = [pscustomobject]@{ id='test'; index=42; metric=5; blocked=''; config=$old }
    $script:req = [pscustomobject]@{ id='test'; index=42; metric=5; expected=$old.PSObject.Copy(); target=$old.PSObject.Copy() }
}

Reset-Fixture
Assert-Equal (Invoke-Change $req) 11
$req.target.ip = '10.0.0.10'
$req.expected.ip = '10.0.0.9'
Assert-Equal (Invoke-Change $req) 11
Assert-Equal $commands.Count 0

Reset-Fixture
$req.target.secondary = ''
Assert-Equal (Invoke-Change $req) 0
Assert-Equal $commands.Count 1
Assert-Equal $commands[0] 'set dnsservers name=42 source=static address=10.0.0.1 validate=no'
Assert-Equal (($script:progressWriter.ToString().Trim() -split '\s+') -join ',') 'checking,checking,checking,dns,verifying,confirming'
$null = $script:progressWriter.GetStringBuilder().Clear()

Reset-Fixture
$req.target.ipMode = 'auto'
$req.target.dnsMode = 'auto'
$keep = $false
Assert-Equal (Invoke-Change $req) 12
Assert-Equal (($script:progressWriter.ToString().Trim() -split '\s+') -join ',') 'checking,address,dns,verifying,confirming,restoring,checking-restore'
$script:progressWriter.Dispose()
Assert-Equal $commands.Count 5
Assert-Equal $commands[0] 'set address name=42 source=dhcp'
Assert-Equal $commands[1] 'set dnsservers name=42 source=dhcp'
Assert-Equal $commands[2] 'set address name=42 source=static address=10.0.0.5 mask=255.255.255.0 gateway=10.0.0.1 gwmetric=5'
Assert-Equal $commands[4] 'add dnsservers name=42 address=10.0.0.2 index=2 validate=no'

Reset-Fixture
$req.target.ip = '10.0.0.9'
$req.target.primary = '10.0.0.4'
$req.target.gateway = ''
$failAt = 3
Assert-Equal (Invoke-Change $req) 23
Assert-Equal $commands.Count 6
Assert-Equal $commands[0] 'set address name=42 source=static address=10.0.0.9 mask=255.255.255.0 gateway=none'
Assert-Equal $commands[4] 'set dnsservers name=42 source=static address=10.0.0.1 validate=no'

Reset-Fixture
$req.target.ip = '10.0.0.10'
$verifyFails = $true
Assert-Equal (Invoke-Change $req) 24
Assert-Equal $commands.Count 2
$rollbackFails = $true
Assert-Equal (Invoke-Change $req) 14
Assert-Equal $commands.Count 4

Reset-Fixture
$req.target.ip = '10.0.0.10'
$fixture.blocked = 'unsupported'
Assert-Equal (Invoke-Change $req) 11
Assert-Equal $commands.Count 0
'Simulated Windows transactions OK'
