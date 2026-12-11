<#
.SYNOPSIS
  Read-only environment check for CloudLab-KubeOVN. Changes nothing.
.PARAMETER Profile
  Lite, Standard (default) or Full - the resource profile to check against.
.PARAMETER Json
  Print machine-readable JSON instead of a table.
#>
[CmdletBinding()]
param(
  [ValidateSet('Lite', 'Standard', 'Full')][string]$Profile = 'Standard',
  [switch]$Json
)
$ErrorActionPreference = 'Stop'
# Do not re-import (-Force) when the installer already loaded the module: that would reset the
# module state of the running installer (log file, data paths).
if (-not (Get-Module -Name CloudLab)) { Import-Module (Join-Path $PSScriptRoot 'scripts\windows\CloudLab.psm1') }

function Get-ClEnvironmentReport {
  param([string]$ProfileName)
  $prof = Get-ClProfile $ProfileName
  $results = New-Object System.Collections.Generic.List[object]
  function Add-Result($Name, $Status, $Detail) { $results.Add([pscustomobject]@{ Check = $Name; Status = $Status; Detail = $Detail }) }

  $os = Get-CimInstance Win32_OperatingSystem
  $build = [int]$os.BuildNumber
  if ($build -ge 22000) { Add-Result 'Windows version' 'OK' "$($os.Caption) build $build" }
  else { Add-Result 'Windows version' 'FAIL' "$($os.Caption) build $build - Windows 11 (build 22000+) is required" }
  if ($os.Caption -match 'Home') { Add-Result 'Windows edition' 'FAIL' 'Hyper-V is not available on Home editions. Use the browser mode, or upgrade to Pro/Enterprise/Education.' }
  else { Add-Result 'Windows edition' 'OK' $os.Caption }

  $cs = Get-CimInstance Win32_ComputerSystem
  $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
  if ($cs.HypervisorPresent) { Add-Result 'CPU virtualization' 'OK' 'A hypervisor is already running (virtualization enabled)' }
  elseif ($cpu.VirtualizationFirmwareEnabled) { Add-Result 'CPU virtualization' 'OK' "$($cpu.Name.Trim()) - enabled in firmware" }
  else { Add-Result 'CPU virtualization' 'FAIL' 'VT-x/AMD-V is disabled in BIOS/UEFI. Enable it in firmware settings.' }
  $logical = [int]$cs.NumberOfLogicalProcessors
  if ($logical -ge $prof.Cpu + 2) { Add-Result 'CPU cores' 'OK' "$logical logical processors (profile uses $($prof.Cpu))" }
  elseif ($logical -ge $prof.Cpu) { Add-Result 'CPU cores' 'WARN' "$logical logical processors; profile uses $($prof.Cpu), leaving little for Windows" }
  else { Add-Result 'CPU cores' 'FAIL' "$logical logical processors; profile $ProfileName needs $($prof.Cpu)" }

  $ramGB = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
  $needGB = $prof.MemoryGB + 4
  if ($ramGB -ge $needGB) { Add-Result 'Memory' 'OK' "$ramGB GB (VM gets $($prof.MemoryGB) GB, 4 GB kept for Windows)" }
  elseif ($ramGB -ge $prof.MemoryGB) { Add-Result 'Memory' 'WARN' "$ramGB GB - VM needs $($prof.MemoryGB) GB; Windows may become slow. Consider a smaller profile." }
  else { Add-Result 'Memory' 'FAIL' "$ramGB GB - profile $ProfileName needs at least $needGB GB" }

  $drive = (Split-Path -Qualifier $env:LOCALAPPDATA).TrimEnd(':')
  $vol = Get-Volume -DriveLetter $drive
  $freeGB = [math]::Round($vol.SizeRemaining / 1GB, 0)
  # Dynamic VHDX grows on demand; require the image cache + a realistic working set.
  $diskNeed = [math]::Min($prof.DiskGB, 60) + 10
  if ($freeGB -ge $prof.DiskGB) { Add-Result 'Disk space' 'OK' "$freeGB GB free on ${drive}: (dynamic VHDX up to $($prof.DiskGB) GB)" }
  elseif ($freeGB -ge $diskNeed) { Add-Result 'Disk space' 'WARN' "$freeGB GB free on ${drive}: - enough to start, the dynamic VHDX can grow to $($prof.DiskGB) GB" }
  else { Add-Result 'Disk space' 'FAIL' "$freeGB GB free on ${drive}: - need at least $diskNeed GB" }

  $hv = $null
  if (Test-ClAdmin) {
    try { $hv = (Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All).State } catch { $hv = $null }
  }
  $vmms = Get-Service -Name vmms -ErrorAction SilentlyContinue
  if ($vmms -and $vmms.Status -eq 'Running') { Add-Result 'Hyper-V' 'OK' 'Hyper-V Virtual Machine Management service is running' }
  elseif ($hv -eq 'Enabled') { Add-Result 'Hyper-V' 'WARN' 'Enabled but the vmms service is not running - a reboot may be pending' }
  else { Add-Result 'Hyper-V' 'WARN' 'Not enabled. Install-CloudLab.ps1 will ask before enabling it (requires admin + reboot).' }

  if (Get-Module -ListAvailable -Name Hyper-V) { Add-Result 'Hyper-V PowerShell' 'OK' 'Hyper-V module available' }
  else { Add-Result 'Hyper-V PowerShell' 'WARN' 'Hyper-V PowerShell module not installed yet (installed together with Hyper-V)' }

  $ssh = Get-Command ssh.exe -ErrorAction SilentlyContinue
  $keygen = Get-Command ssh-keygen.exe -ErrorAction SilentlyContinue
  if ($ssh -and $keygen) { Add-Result 'OpenSSH client' 'OK' $ssh.Source }
  else { Add-Result 'OpenSSH client' 'FAIL' 'ssh.exe / ssh-keygen.exe not found. Enable the Windows optional feature "OpenSSH Client".' }

  $vmName = 'CloudLab-KubeOVN'
  if (Get-Command Get-VM -ErrorAction SilentlyContinue) {
    $vm = Get-VM -Name $vmName -ErrorAction SilentlyContinue
    if ($vm) {
      if (Test-ClVmOwned $vmName) { Add-Result 'CloudLab VM' 'OK' "Exists ($($vm.State))" }
      else { Add-Result 'CloudLab VM' 'FAIL' "A VM named $vmName exists but was not created by CloudLab; it will not be touched. Rename it or use -VmName." }
    } else { Add-Result 'CloudLab VM' 'INFO' 'Not created yet' }
  }
  $state = Get-ClState
  Add-Result 'Install state' 'INFO' ("{0} step(s) completed: {1}" -f @($state.completedSteps).Count, (@($state.completedSteps) -join ', '))
  $results
}

$report = Get-ClEnvironmentReport -ProfileName $Profile
if ($Json) { $report | ConvertTo-Json -Depth 3 }
else {
  Write-Host "CloudLab-KubeOVN environment check (profile: $Profile) - read only, nothing is changed" -ForegroundColor Cyan
  $report | Format-Table -AutoSize -Wrap
}
$failed = @($report | Where-Object Status -eq 'FAIL').Count
if ($failed -gt 0) { Write-Host "$failed check(s) failed." -ForegroundColor Red; exit 1 }
exit 0
