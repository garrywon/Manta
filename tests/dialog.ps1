$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
# Only load the confirmation form, without any adapter, write or elevation code.
$path = Join-Path $PSScriptRoot '..\windows\apply.ps1'
$tree = [Management.Automation.Language.Parser]::ParseFile($path,[ref]$null,[ref]$null)
$dialog = $tree.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Confirm-Network'}, $true)
$source = $dialog.Extent.Text.Replace('$form.TopMost = $true', '$form.Opacity = 0; $form.ShowInTaskbar = $false; $form.StartPosition = "Manual"; $form.Location = [Drawing.Point]::new(-4000,-4000)')
. ([scriptblock]::Create($source))
$elapsed = [Diagnostics.Stopwatch]::StartNew()
$answer = Confirm-Network ([pscustomobject]@{name='Mock adapter'})
if ($answer -ne $false -or $elapsed.Elapsed.TotalSeconds -lt 60) { throw 'Timeout did not reject configuration' }
'Dialog timed out after {0:N1} s without confirmation' -f $elapsed.Elapsed.TotalSeconds
