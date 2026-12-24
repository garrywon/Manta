function Test-AddressMatch($Left, $Right) {
    ($Left.ipMode -eq $Right.ipMode) -and
    ($Left.ipMode -eq 'auto' -or ($Left.ip -eq $Right.ip -and $Left.mask -eq $Right.mask -and $Left.gateway -eq $Right.gateway))
}

. "$PSScriptRoot\progress.ps1"

function Test-DnsMatch($Left, $Right) {
    ($Left.dnsMode -eq $Right.dnsMode) -and
    ($Left.dnsMode -eq 'auto' -or ($Left.primary -eq $Right.primary -and $Left.secondary -eq $Right.secondary))
}

function Get-SelectedAdapter($Request) {
    $found = @(Read-Adapters | Where-Object { $_.id -eq $Request.id -and $_.index -eq $Request.index })
    if ($found.Count -ne 1) { throw 'Adapter unavailable' }
    $found[0]
}

function Invoke-IPv4Command($Card, [string[]]$Arguments) {
    # Recheck the binding before every individual command, including rollback.
    $device = Get-NetAdapter -InterfaceIndex $Card.index
    if ([guid]$device.InterfaceGuid -ne [guid]$Card.id) { throw 'Adapter changed' }
    $binary = Join-Path ([Environment]::SystemDirectory) 'netsh.exe'
    $null = & $binary interface ipv4 @Arguments
    if ($LASTEXITCODE -ne 0) { throw 'Windows rejected configuration' }
}

function Set-Address($Card, $Config) {
    $argsList = @('set', 'address', "name=$($Card.index)")
    if ($Config.ipMode -eq 'auto') {
        $argsList += 'source=dhcp'
    } else {
        $gateway = if ($Config.gateway) { $Config.gateway } else { 'none' }
        $argsList += 'source=static', "address=$($Config.ip)", "mask=$($Config.mask)", "gateway=$gateway"
        if ($Config.gateway -and $Card.config.gateway) { $argsList += "gwmetric=$($Card.metric)" }
    }
    Invoke-IPv4Command $Card $argsList
}

function Set-Servers($Card, $Config) {
    $name = "name=$($Card.index)"
    if ($Config.dnsMode -eq 'auto') {
        Invoke-IPv4Command $Card @('set','dnsservers',$name,'source=dhcp')
    } else {
        Invoke-IPv4Command $Card @('set','dnsservers',$name,'source=static',"address=$($Config.primary)",'validate=no')
        if ($Config.secondary) {
            Invoke-IPv4Command $Card @('add','dnsservers',$name,"address=$($Config.secondary)",'index=2','validate=no')
        }
    }
}

function Get-DefaultRoutes($Card, $Store) {
    Get-NetRoute -PolicyStore $Store -ErrorAction Stop | Where-Object {
        $_.InterfaceIndex -eq $Card.index -and $_.DestinationPrefix -eq '0.0.0.0/0'
    }
}

function Test-Gateway($Card, $Gateway, [switch]$AllowOther) {
    foreach ($store in 'ActiveStore','PersistentStore') {
        $routes = @(Get-DefaultRoutes $Card $store)
        if (!$Gateway) {
            if ($routes.Count) { return $false }
            continue
        }
        if (!$AllowOther -and $routes.Count -ne 1) { return $false }
        $matching = @($routes | Where-Object { $_.NextHop -eq $Gateway -and $_.RouteMetric -eq $Card.metric })
        if ($matching.Count -ne 1) { return $false }
    }
    return $true
}

function Add-Gateway($Card, $Gateway) {
    Invoke-IPv4Command $Card @('add','route','prefix=0.0.0.0/0',"interface=$($Card.index)",
        "nexthop=$Gateway","metric=$($Card.metric)",'store=persistent')
    if (!(Test-Gateway $Card $Gateway -AllowOther)) { throw 'New route not active and persistent' }
}

function Remove-Gateway($Card, $Gateway) {
    # Without a store argument Windows removes this exact route in both stores.
    Invoke-IPv4Command $Card @('delete','route','prefix=0.0.0.0/0',"interface=$($Card.index)","nexthop=$Gateway")
}

function Restore-Gateway($Card, $NewGateway) {
    $original = $Card.config.gateway
    if ($original -and !(Test-Gateway $Card $original -AllowOther)) {
        Add-Gateway $Card $original
    }
    if ($NewGateway) {
        $entries = @(Get-DefaultRoutes $Card 'ActiveStore') + @(Get-DefaultRoutes $Card 'PersistentStore')
        if ($entries.NextHop -contains $NewGateway) { Remove-Gateway $Card $NewGateway }
    }
}

function Test-CurrentSettings($Request, $Config, $RouteCard) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    for ($attempt = 0; $attempt -lt 18 -and $watch.Elapsed.TotalSeconds -lt 15; $attempt++) {
        Start-Sleep -Milliseconds 650
        try {
            $actual = Get-SelectedAdapter $Request
            if ($actual.blocked -or ($Config.ipMode -eq 'manual' -and $actual.addressState -eq 'Tentative')) { continue }
            if (!(Test-AddressMatch $actual.config $Config) -or !(Test-DnsMatch $actual.config $Config)) { continue }
            if ($RouteCard -and !(Test-Gateway $RouteCard $Config.gateway)) { continue }
            return $true
        } catch {
            # CIM can be temporarily unavailable while the adapter reconnects.
            continue
        }
    }
    return $false
}

function Invoke-Change($Request) {
    Send-Stage 'checking'
    $card = Get-SelectedAdapter $Request
    $old = $card.config
    $target = $Request.target
    if ($card.blocked -or $card.metric -ne $Request.metric -or $card.status -ne $Request.status -or $card.name -ne $Request.name) { return 11 }
    # Require the live values shown at preview, even for DHCP leases.
    foreach ($key in 'ipMode','ip','mask','gateway','dnsMode','primary','secondary') {
        if ($old.$key -ne $Request.expected.$key) { return 11 }
    }
    $changeIP = !(Test-AddressMatch $old $target)
    $changeDNS = !(Test-DnsMatch $old $target)
    if (!$changeIP -and !$changeDNS) { return 11 }
    $routeCard = $null
    if ($changeIP -and $old.ipMode -eq 'manual' -and $target.ipMode -eq 'manual' -and
        $old.ip -eq $target.ip -and $old.mask -eq $target.mask) {
        if (!(Test-Gateway $card $old.gateway)) { return 17 }
        $routeCard = $card.PSObject.Copy()
        if (!$old.gateway) { $routeCard.metric = 256 }
    }
    $ipStarted = $dnsStarted = $kept = $restored = $false
    $failure = 0
    try {
        if ($routeCard) {
            if ($target.gateway) {
                $stage = 20
                Send-Stage 'route-add'
                Add-Gateway $routeCard $target.gateway
            }
            if ($old.gateway) {
                $stage = 21
                Send-Stage 'route-remove'
                Remove-Gateway $routeCard $old.gateway
            }
        } elseif ($changeIP) {
            $stage = 22
            Send-Stage 'address'
            $ipStarted = $true
            Set-Address $card $target
        }
        if ($changeDNS) {
            $stage = 23
            Send-Stage 'dns'
            $dnsStarted = $true
            Set-Servers $card $target
        }
        $stage = 24
        Send-Stage 'verifying'
        if (!(Test-CurrentSettings $Request $target $routeCard)) { throw 'Verification failed' }
        $stage = 25
        Send-Stage 'confirming'
        $kept = Confirm-Network $card
    } catch {
        $failure = $stage
    } finally {
        if (!$kept) {
            Send-Stage 'restoring'
            # A failed command can still have partially changed the interface.
            if ($routeCard) { try { Restore-Gateway $routeCard $target.gateway } catch {} }
            if ($ipStarted) { try { Set-Address $card $old } catch {} }
            if ($dnsStarted) { try { Set-Servers $card $old } catch {} }
            Send-Stage 'checking-restore'
            try { $restored = Test-CurrentSettings $Request $old $routeCard } catch { $restored = $false }
        }
    }
    if ($kept) { return 0 }
    if (!$restored) { return 14 }
    if ($failure) { return $failure }
    return 12
}
