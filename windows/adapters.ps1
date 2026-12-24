$ErrorActionPreference = 'Stop'

function ConvertTo-SubnetMask([int]$Prefix) {
    $bits = '1' * $Prefix + '0' * (32 - $Prefix)
    (0,8,16,24 | ForEach-Object { [Convert]::ToInt32($bits.Substring($_,8),2) }) -join '.'
}

function Read-Adapters {
    $cards = @(Get-NetAdapter)
    $interfaces = @(Get-NetIPInterface -AddressFamily IPv4)
    $addresses = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object Type -eq 'Unicast')
    $routes = @(Get-NetRoute -AddressFamily IPv4 | Where-Object DestinationPrefix -eq '0.0.0.0/0')
    $servers = @(Get-DnsClientServerAddress -AddressFamily IPv4)
    foreach ($card in $cards) {
        $idx = [int]$card.InterfaceIndex
        $guid = ([guid]$card.InterfaceGuid).ToString('B')
        $iface = $interfaces | Where-Object InterfaceIndex -eq $idx
        $ips = @($addresses | Where-Object InterfaceIndex -eq $idx)
        $gateways = @($routes | Where-Object InterfaceIndex -eq $idx)
        $dns = $servers | Where-Object InterfaceIndex -eq $idx
        $path = "HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\$guid"
        $registry = if (Test-Path -LiteralPath $path) { Get-ItemProperty -LiteralPath $path }
        $configured = @(([string]$registry.NameServer -split '[,;\s]+') | Where-Object { $_ -and ($_ -notmatch ':') })
        $manualDns = $configured.Count -gt 0
        $dnsAddresses = @(
            if ($manualDns) { $configured } else { $dns.ServerAddresses }
        )
        $auto = $iface.Dhcp -eq 'Enabled'
        # Windows can label a DHCP default route as NetMgmt. Require a matching
        # lease gateway and no configured static gateway before accepting it.
        $leaseGateway = $ips[0].PrefixOrigin -eq 'Dhcp' -and
                        !($registry.DefaultGateway -join '') -and
                        $gateways[0].NextHop -eq ($registry.DhcpDefaultGateway -join ',')
        $reason = ''
        if (!$iface -or !$registry -or !$dns -or $card.Status -eq 'Disabled') {
            $reason = '此网卡已禁用或 IPv4 配置不可用。'
        } elseif ($ips.Count -gt 1 -or $gateways.Count -gt 1 -or $configured.Count -gt 2 -or
                  @($registry.IPAddress).Count -gt 1 -or @($registry.DefaultGateway).Count -gt 1) {
            $reason = '检测到多个地址、网关或超过两个手动 DNS，当前仅供查看。'
        } elseif (!$auto -and (!$ips.Count -or $ips[0].PrefixOrigin -ne 'Manual' -or $ips[0].SkipAsSource -or
                   $ips[0].AddressState -in 'Duplicate','Invalid')) {
            $reason = '无法安全还原此网卡的原 IPv4 地址，当前仅供查看。'
        } elseif (($auto -and ($ips[0].PrefixOrigin -eq 'Manual' -or ($gateways[0].Protocol -eq 'NetMgmt' -and !$leaseGateway))) -or
                  (!$auto -and ($registry.DefaultGateway -join '') -and !$gateways.Count) -or
                  ($gateways.Count -and $gateways[0].NextHop -eq '0.0.0.0')) {
            $reason = '此网卡存在特殊路由或混合配置，当前仅供查看。'
        }
        $kind = if ($card.Name -match '蓝牙|Bluetooth' -or $card.InterfaceDescription -match 'Bluetooth') { 'bluetooth' }
                elseif ($card.InterfaceType -eq 71 -or $card.Name -match 'WLAN|Wi-Fi') { 'wifi' }
                elseif (!$card.HardwareInterface) { 'virtual' } else { 'ethernet' }
        [pscustomobject]@{
            id = $guid
            index = $idx
            name = [string]$card.Name
            description = [string]$card.InterfaceDescription
            type = $kind
            status = [string]$card.Status
            defaultRoute = [bool]$gateways.Count
            metric = [int]$gateways[0].RouteMetric
            addressState = [string]$ips[0].AddressState
            blocked = $reason
            config = [pscustomobject]@{
                ipMode = if ($auto) { 'auto' } else { 'manual' }
                ip = [string]$ips[0].IPAddress
                mask = if ($ips.Count) { ConvertTo-SubnetMask $ips[0].PrefixLength } else { '' }
                gateway = [string]$gateways[0].NextHop
                dnsMode = if ($manualDns) { 'manual' } else { 'auto' }
                primary = [string]$dnsAddresses[0]
                secondary = [string]$dnsAddresses[1]
            }
        }
    }
}
