# 注册「登录时自动后台启动飞书生词本收词桥」的计划任务
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$vbs = Join-Path $root 'start-feishu-bridge-hidden.vbs'
if (-not (Test-Path $vbs)) { throw "找不到 $vbs" }

$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$action = New-ScheduledTaskAction -Execute $wscript -Argument $vbs
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask `
    -TaskName 'FeishuWordbookBridge' `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description 'Manggo 生词本 -> 飞书多维表格收词桥（127.0.0.1:28462）' `
    -Force | Out-Null

Write-Host '已注册计划任务 FeishuWordbookBridge（登录时自动启动）'
