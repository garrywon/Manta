$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\windows\transaction.ps1"

# Model a single static default route. The only external write boundary is replaced.
function Reset-State {
    $config = [pscustomobject]@{ ipMode='manual'; ip='192.168.0.40'; mask='255.255.255.0'; gateway='192.168.0.4'; dnsMode='manual'; primary='202.96.128.166'; secondary='202.96.134.133' }
    $script:card = [pscustomobject]@{ id='mock'; index=26; metric=256; config=$config; name='Ethernet'; status='Up'; addressState='Preferred'; blocked='' }
    $script:request = $card.PSObject.Copy()
    $request | Add-Member expected $config.PSObject.Copy()
    $request | Add-Member target $config.PSObject.Copy()
    $request.target.gateway = '192.168.0.3'
    $script:routes = @('192.168.0.4')
    $script:writes = @()
    $script:reject = 0
    $script:confirm = $true
    $script:pending = 0
    $script:readFailure = $false
    $script:conflict = $false
}
function Read-Adapters {
    $copy = $script:card.PSObject.Copy()
    $copy.config = $script:card.config.PSObject.Copy()
    $copy.config.gateway = [string]$script:routes[0]
    if ($script:routes.Count -gt 1) { $copy.blocked = 'Multiple routes' }
    if ($script:writes.Count -and $script:readFailure) {
        $script:readFailure = $false
        throw 'Transient CIM read failure'
    }
    if ($script:writes.Count -and $script:pending -gt 0) {
        $script:pending--
        $copy.addressState = 'Tentative'
    }
    $copy
}
function Get-NetRoute($PolicyStore) {
    foreach ($ip in $script:routes) {
        [pscustomobject]@{ InterfaceIndex=26; DestinationPrefix='0.0.0.0/0'; RouteMetric=256; NextHop=$ip }
    }
    if ($script:conflict -and $PolicyStore -eq 'PersistentStore') {
        [pscustomobject]@{ InterfaceIndex=26; DestinationPrefix='0.0.0.0/0'; RouteMetric=42; NextHop='192.168.0.55' }
    }
}
function Start-Sleep($Milliseconds) {}
function Confirm-Network($Card) { return $script:confirm }
function Invoke-IPv4Command($Card, [string[]]$Arguments) {
    $script:writes += ($Arguments -join ' ')
    if ($script:writes.Count -eq $script:reject) { throw 'Windows rejected operation' }
    if ($Arguments[1] -ne 'route') { throw 'Only the gateway should change' }
    $hop = ($Arguments -like 'nexthop=*') -replace '^nexthop=',''
    if ($Arguments[0] -eq 'add') { $script:routes += $hop[0] }
    if ($Arguments[0] -eq 'delete') { $script:routes = @($script:routes | Where-Object { $_ -ne $hop[0] }) }
}
function Assert-Equal($Actual,$Expected) {
    if ($Actual -ne $Expected) { throw "Expected [$Expected], got [$Actual]. Operations: $($script:writes -join ' / ')" }
}

Reset-State
Assert-Equal (Invoke-Change $request) 0
Assert-Equal $writes[0] 'add route prefix=0.0.0.0/0 interface=26 nexthop=192.168.0.3 metric=256 store=persistent'
Assert-Equal $writes[1] 'delete route prefix=0.0.0.0/0 interface=26 nexthop=192.168.0.4'
Assert-Equal ($routes -join ',') '192.168.0.3'

Reset-State
$confirm = $false
Assert-Equal (Invoke-Change $request) 12
Assert-Equal ($routes -join ',') '192.168.0.4'
Assert-Equal $writes.Count 4

Reset-State
$reject = 1
Assert-Equal (Invoke-Change $request) 20
Assert-Equal ($routes -join ',') '192.168.0.4'
Assert-Equal $writes.Count 1

Reset-State
$reject = 2
Assert-Equal (Invoke-Change $request) 21
Assert-Equal ($routes -join ',') '192.168.0.4'
Assert-Equal $writes.Count 3

Reset-State
$conflict = $true
Assert-Equal (Invoke-Change $request) 17
Assert-Equal $writes.Count 0

Reset-State
$pending = 4
$readFailure = $true
Assert-Equal (Invoke-Change $request) 0
Assert-Equal ($routes -join ',') '192.168.0.3'
'Gateway replacement, rollback and slow verification OK'
