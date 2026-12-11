<#
.SYNOPSIS
  Removes only what CloudLab created. Asks before deleting the VM and before deleting
  local data. Hyper-V itself, WSL, Docker and other VMs are never touched.
#>
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'scripts\windows\CloudLab.psm1') -Force
if (Request-ClElevation -ScriptPath $PSCommandPath -Arguments @() -Reason 'removing the CloudLab Hyper-V VM') { exit 0 }
$null = Start-ClLog 'uninstall'
$state = Get-ClState
$paths = Get-ClPaths

if ($state.ContainsKey('tunnelPid') -and $state.tunnelPid) {
  $p = Get-Process -Id $state.tunnelPid -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -eq 'ssh') { Stop-Process -Id $p.Id -Force }
}

$vmName = if ($state.ContainsKey('vmName') -and $state.vmName) { $state.vmName } else { 'CloudLab-KubeOVN' }
$vm = Get-VM -Name $vmName -ErrorAction SilentlyContinue
if ($vm) {
  if (-not (Test-ClVmOwned $vmName)) {
    Write-ClLog "VM $vmName was not created by CloudLab; leaving it untouched." 'WARN'
  } elseif (Confirm-ClAction "Delete the VM '$vmName' and its disk?" @('Removes the lab cluster and everything created inside it', "Disk: $(Join-Path $paths.Vm "$vmName.vhdx")", 'This cannot be undone')) {
    if ($vm.State -ne 'Off') { Stop-VM -VM $vm -TurnOff -Force }
    $disks = @(Get-VMHardDiskDrive -VM $vm | ForEach-Object { $_.Path }) + @(Get-VMDvdDrive -VM $vm | ForEach-Object { $_.Path })
    Remove-VM -VM $vm -Force
    foreach ($d in $disks) {
      if ($d -and $d.StartsWith($paths.Data, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $d)) { Remove-Item -LiteralPath $d -Force }
    }
    $state.completedSteps = @($state.completedSteps | Where-Object { $_ -notin @('disk', 'vm', 'boot', 'sync', 'provision', 'verify') })
    Save-ClState $state
    Write-ClLog "VM $vmName removed." 'OK'
  } else { Write-ClLog 'VM kept.' }
}

if ($state.ContainsKey('shortcut') -and $state.shortcut -and (Test-Path -LiteralPath $state.shortcut)) {
  Remove-Item -LiteralPath $state.shortcut -Force
  Write-ClLog 'Desktop shortcut removed.' 'OK'
}

if ($state.ContainsKey('addedHyperVAdmin') -and $state.addedHyperVAdmin) {
  if (Confirm-ClAction "Remove $($state.addedHyperVAdmin) from the Hyper-V Administrators group (added by CloudLab)?") {
    Remove-LocalGroupMember -SID 'S-1-5-32-578' -Member $state.addedHyperVAdmin -ErrorAction SilentlyContinue
    $state.addedHyperVAdmin = $null; Save-ClState $state
  }
}

Write-Host ''
Write-Host '  Learning progress lives in your browser (IndexedDB for http://127.0.0.1:<port>).' -ForegroundColor Cyan
Write-Host '  Export it first via Settings > Export learning record if you want to keep it.' -ForegroundColor Cyan
if ((Test-Path -LiteralPath $paths.Data) -and (Confirm-ClAction "Delete CloudLab local data in $($paths.Data)?" @('Image cache, SSH key, logs and install state', 'This cannot be undone'))) {
  Set-Location $env:TEMP
  Remove-Item -LiteralPath $paths.Data -Recurse -Force
  Write-Host 'CloudLab local data removed.' -ForegroundColor Green
} else {
  Write-ClLog "Local data kept in $($paths.Data)."
}
Write-Host 'Hyper-V was left enabled (other software may use it). Disable it in Windows Features if you no longer need it.' -ForegroundColor Cyan
