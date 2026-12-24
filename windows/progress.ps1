# Best effort only. A closed client must never interrupt the rollback path.
function Connect-Progress([string]$Name) {
    if ($Name -notmatch '^Manta-[a-f0-9-]{36}$') { return }
    try {
        $pipe = [IO.Pipes.NamedPipeClientStream]::new('.', $Name, [IO.Pipes.PipeDirection]::Out,
            [IO.Pipes.PipeOptions]::None, [Security.Principal.TokenImpersonationLevel]::Anonymous)
        $pipe.Connect(400)
        $script:progressWriter = [IO.StreamWriter]::new($pipe, [Text.Encoding]::ASCII)
        $script:progressWriter.AutoFlush = $true
    } catch {
        if ($pipe) { $pipe.Dispose() }
    }
}

function Send-Stage([string]$Name) {
    if ($script:progressWriter) {
        try { $script:progressWriter.WriteLine($Name) } catch { $script:progressWriter = $null }
    }
}
