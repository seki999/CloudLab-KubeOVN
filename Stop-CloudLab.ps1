<#
.SYNOPSIS
  Closes the console tunnel and shuts down the CloudLab VM gracefully. Data is kept.
#>
[CmdletBinding()]
param([switch]$TurnOff)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'scripts\windows\CloudLab.psm1') -Force
$null = Start-ClLog 'stop'
$state = Get-ClState
if ($state.ContainsKey('tunnelPid') -and $state.tunnelPid) {
  $p = Get-Process -Id $state.tunnelPid -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -eq 'ssh') { Stop-Process -Id $p.Id -Force; Write-ClLog 'Console tunnel closed.' 'OK' }
  $state.tunnelPid = $null; Save-ClState $state
}
if (-not $state.vmName) { Write-ClLog 'CloudLab VM is not installed.'; exit 0 }
try { $vm = Get-VM -Name $state.vmName -ErrorAction Stop }
catch {
  $fwd = @(); if ($TurnOff) { $fwd += '-TurnOff' }
  if (Request-ClElevation -ScriptPath $PSCommandPath -Arguments $fwd -Reason 'stopping the CloudLab Hyper-V VM') { exit 0 }
  throw
}
if (-not (Test-ClVmOwned $state.vmName)) { throw "VM $($state.vmName) is not managed by CloudLab." }
if ($vm.State -eq 'Off') { Write-ClLog 'VM is already off.' 'OK'; exit 0 }
if ($TurnOff) { Stop-VM -VM $vm -TurnOff -Force } else { Stop-VM -VM $vm -Force }
Write-ClLog "VM $($state.vmName) stopped. Lab data on the VM disk is preserved." 'OK'
