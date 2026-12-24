. "$PSScriptRoot\adapters.ps1"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
ConvertTo-Json -InputObject @(Read-Adapters) -Compress -Depth 4
