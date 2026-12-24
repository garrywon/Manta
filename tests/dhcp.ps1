$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\windows\adapters.ps1"
. "$PSScriptRoot\..\windows\transaction.ps1"

# Exercise the real adapter reader and verification loop without accessing Windows.
$adapter = [pscustomobject]@{
    InterfaceIndex=26; InterfaceGuid='{00000000-0000-0000-0000-000000000026}'
    Name='Ethernet'; Status='Up'; HardwareInterface=$true
}
$address = [pscustomobject]@{
    InterfaceIndex=26; Type='Unicast'; IPAddress='192.168.0.40'; PrefixLength=24
    PrefixOrigin='Dhcp'; AddressState='Preferred'
}
$route = [pscustomobject]@{
    InterfaceIndex=26; DestinationPrefix='0.0.0.0/0'; NextHop='192.168.0.1'; Protocol='NetMgmt'; RouteMetric=0
}
$settings = [pscustomobject]@{ DhcpDefaultGateway=@('192.168.0.1'); DefaultGateway=@(); NameServer='' }
function Get-NetAdapter { $script:adapter }
function Get-NetIPInterface { [pscustomobject]@{ InterfaceIndex=26; Dhcp='Enabled' } }
function Get-NetIPAddress { $script:address }
function Get-NetRoute { $script:route }
function Get-DnsClientServerAddress { [pscustomobject]@{ InterfaceIndex=26; ServerAddresses=@('192.168.0.2') } }
function Test-Path { $true }
function Get-ItemProperty { $script:settings }
function Start-Sleep {}

$request = [pscustomobject]@{ id=$adapter.InterfaceGuid; index=26 }
$target = [pscustomobject]@{ ipMode='auto'; dnsMode='auto' }
if (!(Test-CurrentSettings $request $target)) { throw 'Rejected DHCP gateway reported as NetMgmt' }

$route.NextHop = '192.168.0.3'
if (!(Read-Adapters).blocked) { throw 'Accepted a gateway outside the lease' }
$route.NextHop = '192.168.0.1'
$settings.DefaultGateway = @('192.168.0.1')
if (!(Read-Adapters).blocked) { throw 'Accepted a static gateway matching the lease' }
$settings.DefaultGateway = @()
$address.PrefixOrigin = 'Manual'
if (!(Read-Adapters).blocked) { throw 'Accepted a manual address with DHCP enabled' }
$address.PrefixOrigin = 'Dhcp'
$settings.DhcpDefaultGateway = $null
if (!(Read-Adapters).blocked) { throw 'Accepted NetMgmt without a lease gateway' }
$route.Protocol = 'Dhcp'
if (!(Test-CurrentSettings $request $target)) { throw 'Rejected native DHCP route' }
'DHCP gateway verification and mixed configuration checks OK'
