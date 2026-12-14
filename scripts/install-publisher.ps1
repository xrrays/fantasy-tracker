# Install for the signed-in Windows user only. No stored Windows password.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = (Resolve-Path (Join-Path $root '.venv/Scripts/pythonw.exe')).Path
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$action = New-ScheduledTaskAction -Execute $python -Argument '-m backend.publish --refresh --upload' -WorkingDirectory $root
$daily = @((New-ScheduledTaskTrigger -Daily -At '08:00'),(New-ScheduledTaskTrigger -Daily -At '23:00'))
Register-ScheduledTask -TaskName 'RAY Fantasy Publish' -Action $action -Trigger $daily -Principal $principal -Settings $settings
$edition = New-ScheduledTaskAction -Execute $python -Argument '-m backend.publish --upload' -WorkingDirectory $root
Register-ScheduledTask -TaskName 'RAY Fantasy Monday Edition' -Action $edition -Trigger (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At '10:00') -Principal $principal -Settings $settings
