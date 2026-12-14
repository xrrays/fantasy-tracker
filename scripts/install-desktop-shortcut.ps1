$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
if (-not $desktop -or -not (Test-Path -LiteralPath $desktop -PathType Container)) {
    throw 'Windows did not report an accessible Desktop folder.'
}
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source
$path = Join-Path $desktop 'RAY FANTASY LOCAL.lnk'
$legacyPath = Join-Path $desktop 'RAY Fantasy Hockey.lnk'
$icon = Join-Path $PSScriptRoot 'ray-fantasy.ico'
$shell = New-Object -ComObject WScript.Shell
if ((Test-Path -LiteralPath $legacyPath) -and -not (Test-Path -LiteralPath $path)) {
    $legacy = $shell.CreateShortcut($legacyPath)
    if ($legacy.WorkingDirectory -eq $frontend -and $legacy.Arguments -like '*run dev -- --open*') {
        Move-Item -LiteralPath $legacyPath -Destination $path
    }
}
$shortcut = $shell.CreateShortcut($path)
$shortcut.TargetPath = $env:ComSpec
$shortcut.Arguments = '/d /s /c ""' + $npm + '" run dev -- --open || pause"'
$shortcut.WorkingDirectory = $frontend
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Start the local RAY fantasy hockey dashboard and open it in your browser'
$shortcut.WindowStyle = 7
$shortcut.Save()
Write-Output $path
