<#
.SYNOPSIS
  Starts the CloudLab VM, waits for the console to be healthy and opens it in the browser
  through an SSH tunnel bound to 127.0.0.1 only (nothing is exposed to the network).
#>
[CmdletBinding()]
param(
  [ValidateRange(1024, 65535)][int]$Port = 0,
  [switch]$NoBrowser
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'scripts\windows\CloudLab.psm1') -Force
$null = Start-ClLog 'start'
$state = Get-ClState
if (-not ($state.completedSteps -contains 'vm')) { throw 'CloudLab is not installed yet. Run Install-CloudLab.ps1 first.' }
$vmName = $state.vmName
if ($Port -eq 0) { $Port = if ($state.ContainsKey('port') -and $state.port) { [int]$state.port } else { 18080 } }
$paths = Get-ClPaths

if (-not (Get-Command Get-VM -ErrorAction SilentlyContinue)) { throw 'Hyper-V PowerShell module not available.' }
try { $vm = Get-VM -Name $vmName -ErrorAction Stop }
catch {
  if (Request-ClElevation -ScriptPath $PSCommandPath -Arguments @('-Port', $Port) -Reason 'managing the CloudLab Hyper-V VM (you are not in the Hyper-V Administrators group)') { exit 0 }
  throw
}
if (-not (Test-ClVmOwned $vmName)) { throw "VM $vmName is not managed by CloudLab." }
if ($vm.State -ne 'Running') { Write-ClLog "Starting VM $vmName" 'STEP'; Start-VM -VM $vm }

$ip = Get-ClVmAddress -VmName $vmName -TimeoutSec 600
$state.vmIp = $ip; Save-ClState $state
Write-ClLog "VM address: $ip"

Write-ClLog 'Waiting for the cluster and the console (up to 10 minutes after a cold boot)' 'STEP'
$deadline = (Get-Date).AddMinutes(10)
while ($true) {
  $out = Invoke-ClSsh -HostName $ip -Command 'cloudlab status --brief' -PassThru
  if ($LASTEXITCODE -eq 0) { Write-ClLog ($out -join ' ') 'OK'; break }
  if ((Get-Date) -gt $deadline) { throw "CloudLab did not become healthy: $($out -join ' ')" }
  Start-Sleep -Seconds 10
}

# Tunnel: 127.0.0.1:<Port> on Windows -> console NodePort on the VM's stable address.
if ($state.ContainsKey('tunnelPid') -and $state.tunnelPid) {
  $old = Get-Process -Id $state.tunnelPid -ErrorAction SilentlyContinue
  if ($old -and $old.ProcessName -eq 'ssh') { Stop-Process -Id $old.Id -Force }
}
$busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($busy) {
  $owner = Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue
  throw "Port $Port is already in use by $($owner.ProcessName) (PID $($busy.OwningProcess)). Close it or run Start-CloudLab.ps1 -Port <other>."
}
$sshArgs = @('-N', '-L', "127.0.0.1:${Port}:192.168.254.10:30080", '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30') + (Get-ClSshArgs $ip)
$proc = Start-Process -FilePath 'ssh.exe' -ArgumentList $sshArgs -WindowStyle Hidden -PassThru
$state.tunnelPid = $proc.Id; Save-ClState $state

$url = "http://127.0.0.1:$Port/"
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch { }
  Start-Sleep -Seconds 1
}
if ($proc.HasExited) { throw "The SSH tunnel exited (code $($proc.ExitCode)). Check the log: $((Get-ClPaths).Logs)" }
if (-not $ok) { throw "Console tunnel did not respond at $url. Check the log: $((Get-ClPaths).Logs)" }
Write-ClLog "CloudLab console: $url (loopback only)" 'OK'
# explorer.exe hands the URL to the user's normal (non-elevated) desktop session, so the browser
# never runs as administrator even when this script was elevated.
if (-not $NoBrowser) { Start-Process -FilePath 'explorer.exe' -ArgumentList $url }
