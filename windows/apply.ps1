param([Parameter(Mandatory)][string]$Payload)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\adapters.ps1"
. "$PSScriptRoot\transaction.ps1"

# The elevated dialog owns the timeout independently of the Electron window.
function Confirm-Network($Card) {
    $form = New-Object Windows.Forms.Form
    $timer = New-Object Windows.Forms.Timer
    try {
        $form.Text = if ($request.english) { 'Manta · Confirm connection' } else { 'Manta · 确认连接' }
        # A missing icon must never prevent the user from confirming or rolling back.
        try {
            $icon = [Drawing.Icon]::new((Join-Path $PSScriptRoot '..\electron\assets\manta.ico'))
            $form.Icon = $icon
        } catch { $form.ShowIcon = $false }
        $form.Font = New-Object Drawing.Font('Microsoft YaHei UI', 10)
        $form.ClientSize = New-Object Drawing.Size(460, 202)
        $form.FormBorderStyle = 'FixedDialog'
        $form.StartPosition = 'CenterScreen'
        $form.TopMost = $true
        $form.MinimizeBox = $form.MaximizeBox = $false
        $label = New-Object Windows.Forms.Label
        $label.SetBounds(22,18,420,68)
        $label.Text = if ($request.english) {
            "Updated $($Card.name). Check your network and proxy, then choose Keep settings to save these changes."
        } else {
            "已更新「$($Card.name)」的配置。请检查网络和代理是否正常。只有点击「保留设置」才会保存本次更改。"
        }
        $count = New-Object Windows.Forms.Label
        $count.SetBounds(22,90,418,30)
        $count.ForeColor = [Drawing.Color]::DarkOrange
        $undo = New-Object Windows.Forms.Button
        $undo.Text = if ($request.english) { 'Revert now' } else { '立即恢复' }
        $undo.DialogResult = 'Cancel'
        $undo.SetBounds(200,143,112,38)
        $keep = New-Object Windows.Forms.Button
        $keep.Text = if ($request.english) { 'Keep settings' } else { '保留设置' }
        $keep.DialogResult = 'OK'
        $keep.SetBounds(324,143,112,38)
        $form.CancelButton = $undo
        $form.Controls.AddRange(@($label,$count,$undo,$keep))
        if ($request.dark) {
            $form.BackColor = [Drawing.Color]::FromArgb(35,35,35)
            $form.ForeColor = [Drawing.Color]::WhiteSmoke
            $count.ForeColor = [Drawing.Color]::SandyBrown
            foreach ($button in $undo,$keep) {
                $button.FlatStyle = 'Flat'
                $button.BackColor = [Drawing.Color]::FromArgb(56,56,56)
            }
        }
        $form.ActiveControl = $undo
        $watch = [Diagnostics.Stopwatch]::StartNew()
        $timer.Interval = 250
        $timer.Add_Tick({
            $seconds = 60 - [Math]::Floor($watch.Elapsed.TotalSeconds)
            $count.Text = if ($request.english) { "Reverting in $seconds seconds" } else { "$seconds 秒后自动恢复原配置" }
            if ($seconds -le 0) { $form.Close() }
        })
        $timer.Start()
        return ($form.ShowDialog() -eq 'OK' -and $watch.Elapsed.TotalSeconds -lt 60)
    } finally {
        $timer.Dispose()
        $form.Dispose()
        if ($icon) { $icon.Dispose() }
    }
}

try {
    $request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Payload)) | ConvertFrom-Json
    if ($request.target.ipMode -notin 'auto','manual' -or $request.target.dnsMode -notin 'auto','manual') { exit 11 }
    foreach ($key in 'ip','mask','gateway','primary','secondary') {
        $v = $request.target.$key
        if ($v -and ($v -notmatch '^\d{1,3}(\.\d{1,3}){3}$' -or ![ipaddress]::TryParse($v,[ref]$null))) { exit 11 }
    }
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    # Share the lock with older clients so two versions cannot write at once.
    $lock = [Threading.Mutex]::new($false, 'Local\NetSwitchIPv4Settings')
    if (!$lock.WaitOne(0)) { exit 16 }
    try {
        Connect-Progress $request.progress
        $code = Invoke-Change $request
    } finally {
        $lock.ReleaseMutex()
        $lock.Dispose()
        if ($script:progressWriter) { try { $script:progressWriter.Dispose() } catch {} }
    }
    exit $code
} catch { exit 15 }
