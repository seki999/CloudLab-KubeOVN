<#
.SYNOPSIS
  One-click installer for the CloudLab-KubeOVN LIVE LAB on Windows 11 (Hyper-V).

.DESCRIPTION
  Creates ONE dedicated Hyper-V VM (Ubuntu cloud image + cloud-init), installs pinned
  containerd / Kubernetes (kubeadm) / Kube-OVN inside it, deploys the CloudLab web
  console and opens it in the browser through a loopback-only SSH tunnel.

  - Every step is recorded in %LOCALAPPDATA%\CloudLab\state.json; re-running resumes
    after an interruption and skips completed steps (idempotent).
  - Steps that need administrator rights or change Windows ask first.
  - Existing Kubernetes clusters, Docker, WSL and other VMs are never touched.
  - Optional components (KubeVirt, ingress, monitoring...) are NOT installed here;
    labs install them on demand (./cloudlab lab start <n>).

.PARAMETER Profile   Lite | Standard (default: 16 GB RAM, 6 vCPU, 150 GB dynamic VHDX) | Full
.PARAMETER VmName    Name of the dedicated VM (default CloudLab-KubeOVN)
.PARAMETER WithKubeVirt  Prepare the VM for KubeVirt (nested virtualization). KubeVirt itself is installed by lesson 28 on demand.
.PARAMETER Port      Local browser port for the console tunnel (default 18080, bound to 127.0.0.1 only)
.PARAMETER Restart   Forget completed steps (does not delete anything) and run every step again.
#>
[CmdletBinding()]
param(
  [ValidateSet('Lite', 'Standard', 'Full')][string]$Profile = 'Standard',
  [ValidatePattern('^[A-Za-z0-9-]{1,40}$')][string]$VmName = 'CloudLab-KubeOVN',
  [switch]$WithKubeVirt,
  [ValidateRange(1024, 65535)][int]$Port = 18080,
  [switch]$Restart
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'Continue'
Import-Module (Join-Path $PSScriptRoot 'scripts\windows\CloudLab.psm1') -Force

$forward = @('-Profile', $Profile, '-VmName', $VmName, '-Port', $Port)
if ($WithKubeVirt) { $forward += '-WithKubeVirt' }
if ($Restart) { $forward += '-Restart' }
if (Request-ClElevation -ScriptPath $PSCommandPath -Arguments $forward -Reason 'Hyper-V features and VM management') { exit 0 }

$log = Start-ClLog 'install'
# Any terminating error is written to the log as well as the console, then stops the install.
trap {
  Write-ClLog ("FAILED: {0}" -f $_.Exception.Message) 'ERROR'
  if ($_.InvocationInfo) { Write-ClLog ($_.InvocationInfo.PositionMessage -replace '\r?\n', ' | ') 'ERROR' }
  if ($_.ScriptStackTrace) { Write-ClLog ($_.ScriptStackTrace -replace '\r?\n', ' | ') 'ERROR' }
  Write-ClLog "Fix the problem and run Install-CloudLab.ps1 again; completed steps are skipped. Log: $log" 'ERROR'
  break
}
$paths = Get-ClPaths
$versions = Get-ClVersions
$state = Get-ClState
if ($Restart) { $state.completedSteps = @() }
if ($state.ContainsKey('vmName') -and $state.vmName -and $state.vmName -ne $VmName -and ($state.completedSteps -contains 'vm')) {
  throw "An existing CloudLab install uses VM '$($state.vmName)'. Use -VmName $($state.vmName) or uninstall it first."
}
if ($state.ContainsKey('profile') -and $state.profile -and $state.profile -ne $Profile -and ($state.completedSteps -contains 'vm')) {
  Write-ClLog "The VM was created with profile $($state.profile); keeping it (change CPU/RAM in Hyper-V Manager if needed)." 'WARN'
  $Profile = $state.profile
}
$prof = Get-ClProfile $Profile
$state.profile = $Profile
$state.vmName = $VmName
$state.port = $Port
$state.withKubeVirt = [bool]$WithKubeVirt
Save-ClState $state
$hostName = $VmName.ToLowerInvariant()
$vhdx = Join-Path $paths.Vm "$VmName.vhdx"
$seedIso = Join-Path $paths.Vm "$VmName-seed.iso"

Write-ClLog ("Profile {0}: {1} GB RAM, {2} vCPU, {3} GB dynamic disk. {4}" -f $Profile, $prof.MemoryGB, $prof.Cpu, $prof.DiskGB, $prof.Note)

# ------------------------------------------------------------------ 1. preflight
Invoke-ClStep $state 'preflight' 'Checking Windows, CPU, memory, disk' -Always {
  $out = & (Join-Path $PSScriptRoot 'Check-Environment.ps1') -Profile $Profile -Json | Out-String
  $report = $out | ConvertFrom-Json
  foreach ($r in $report) { Write-ClLog ("{0,-20} {1,-5} {2}" -f $r.Check, $r.Status, $r.Detail) ($(if ($r.Status -eq 'FAIL') { 'ERROR' } elseif ($r.Status -eq 'WARN') { 'WARN' } else { 'INFO' })) }
  $fails = @($report | Where-Object { $_.Status -eq 'FAIL' -and $_.Check -ne 'CloudLab VM' })
  if ($fails.Count -gt 0) { throw 'Environment check failed. Fix the FAIL items above and run the installer again.' }
  $vmFail = @($report | Where-Object { $_.Status -eq 'FAIL' -and $_.Check -eq 'CloudLab VM' })
  if ($vmFail.Count -gt 0) { throw "A VM named $VmName exists and was not created by CloudLab. It will not be modified. Use -VmName <other-name>." }
}

# ------------------------------------------------------------------ 2. Hyper-V
Invoke-ClStep $state 'hyperv' 'Enabling Hyper-V (Windows feature)' {
  $feature = Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All
  if ($feature.State -eq 'Enabled' -and (Get-Service vmms -ErrorAction SilentlyContinue)) {
    Write-ClLog 'Hyper-V is already enabled.' 'OK'
    return
  }
  if (-not (Confirm-ClAction 'Enable the Windows feature Microsoft-Hyper-V-All?' @('Required to run the dedicated CloudLab VM', 'Windows must be restarted afterwards', 'WSL2 and Docker Desktop keep working with Hyper-V enabled'))) {
    throw 'Hyper-V was not enabled. Nothing else was changed.'
  }
  $r = Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All -All -NoRestart
  if ($r.RestartNeeded) {
    $state.completedSteps = @($state.completedSteps) + 'hyperv'
    Save-ClState $state
    Write-ClLog 'Hyper-V enabled. Restart Windows, then run Install-CloudLab.ps1 again - it continues from the next step.' 'WARN'
    exit 3010
  }
}
if (-not (Get-Command New-VM -ErrorAction SilentlyContinue)) {
  throw 'Hyper-V PowerShell module is not available yet. Restart Windows and run the installer again.'
}

# ------------------------------------------------------------------ 3. Hyper-V Administrators
Invoke-ClStep $state 'hvadmins' 'Allowing Start/Stop without UAC (optional)' {
  $group = (New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-578').Translate([Security.Principal.NTAccount]).Value
  $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $members = @(Get-LocalGroupMember -SID 'S-1-5-32-578' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
  if ($members -contains $me) { Write-ClLog "$me is already in $group." 'OK'; return }
  if (Confirm-ClAction "Add $me to the local group '$group'?" @('Lets Start-CloudLab/Stop-CloudLab manage the VM without a UAC prompt', 'Takes effect after you sign out and in again', 'Uninstall-CloudLab.ps1 offers to remove it')) {
    Add-LocalGroupMember -SID 'S-1-5-32-578' -Member $me
    $state.addedHyperVAdmin = $me
  } else {
    Write-ClLog 'Skipped. Start/Stop scripts will ask for administrator rights.' 'WARN'
  }
}

# ------------------------------------------------------------------ 4. SSH key
Invoke-ClStep $state 'sshkey' 'Creating a dedicated SSH key for the VM' {
  New-Item -ItemType Directory -Force -Path $paths.Ssh | Out-Null
  $key = Join-Path $paths.Ssh 'id_ed25519'
  if (-not (Test-Path -LiteralPath $key)) {
    & ssh-keygen.exe -q -t ed25519 -N '""' -C 'cloudlab-kubeovn' -f $key
    if ($LASTEXITCODE -ne 0) { & ssh-keygen.exe -q -t ed25519 -N '' -C 'cloudlab-kubeovn' -f $key }
    if (-not (Test-Path -LiteralPath $key)) { throw 'ssh-keygen failed.' }
  }
  # Private key readable only by the current user.
  & icacls.exe $key /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
}

# ------------------------------------------------------------------ 5. Ubuntu image
Invoke-ClStep $state 'image' "Downloading and verifying Ubuntu $($versions.UBUNTU_VERSION) cloud image" {
  New-Item -ItemType Directory -Force -Path $paths.Images | Out-Null
  $sums = Join-Path $paths.Images 'SHA256SUMS'
  $img = Join-Path $paths.Images $versions.UBUNTU_IMAGE_FILE
  Invoke-ClDownload "$($versions.UBUNTU_IMAGE_BASE)/SHA256SUMS" $sums
  $line = Get-Content -LiteralPath $sums | Where-Object { $_ -match ("\*?" + [regex]::Escape($versions.UBUNTU_IMAGE_FILE) + '$') } | Select-Object -First 1
  if (-not $line) { throw "SHA256SUMS does not list $($versions.UBUNTU_IMAGE_FILE)" }
  $expected = ($line -split '\s+')[0].ToLowerInvariant()
  if ((Test-Path -LiteralPath $img) -and (Get-ClFileSha256 $img) -eq $expected) {
    Write-ClLog 'Cached image matches the published checksum.' 'OK'
  } else {
    Invoke-ClDownload "$($versions.UBUNTU_IMAGE_BASE)/$($versions.UBUNTU_IMAGE_FILE)" $img
    $actual = Get-ClFileSha256 $img
    if ($actual -ne $expected) { Remove-Item -LiteralPath $img -Force; throw "Checksum mismatch: expected $expected, got $actual. The file was deleted." }
  }
  Write-ClLog "SHA256 verified: $expected" 'OK'
  $state.imageSha256 = $expected
}

# ------------------------------------------------------------------ 6. VHDX
Invoke-ClStep $state 'disk' "Converting the image to a $($prof.DiskGB) GB dynamic VHDX" {
  New-Item -ItemType Directory -Force -Path $paths.Vm | Out-Null
  if (Test-Path -LiteralPath $vhdx) { Write-ClLog "$vhdx already exists; keeping it (existing data is preserved)." 'OK'; return }
  if (-not ('CloudLab.Qcow2ToVhd' -as [type])) {
    Add-Type -Path (Join-Path $PSScriptRoot 'scripts\windows\CloudLabNative.cs') -ReferencedAssemblies 'System.IO.Compression'
  }
  $img = Join-Path $paths.Images $versions.UBUNTU_IMAGE_FILE
  $vhd = Join-Path $paths.Vm "$VmName-base.vhd"
  $cb = [Action[int]] { param($p) Write-Progress -Activity 'Converting qcow2 to VHD' -PercentComplete $p }
  [void][CloudLab.Qcow2ToVhd]::Convert($img, $vhd, $cb)
  Write-Progress -Activity 'Converting qcow2 to VHD' -Completed
  Convert-VHD -Path $vhd -DestinationPath $vhdx -VHDType Dynamic
  Remove-Item -LiteralPath $vhd -Force
  Resize-VHD -Path $vhdx -SizeBytes ([int64]$prof.DiskGB * 1GB)
  Write-ClLog "Created $vhdx" 'OK'
}

# ------------------------------------------------------------------ 7. cloud-init seed
Invoke-ClStep $state 'seed' 'Creating the cloud-init (NoCloud) seed ISO' -Always {
  New-Item -ItemType Directory -Force -Path $paths.Seed | Out-Null
  $pub = (Get-Content -LiteralPath (Join-Path $paths.Ssh 'id_ed25519.pub') -Raw).Trim()
  $userData = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'scripts\windows\cloud-init\user-data.yaml') -Raw).
    Replace('__SSH_PUBLIC_KEY__', $pub).Replace('__HOSTNAME__', $hostName)
  [IO.File]::WriteAllText((Join-Path $paths.Seed 'user-data'), $userData.Replace("`r`n", "`n"), (New-Object Text.UTF8Encoding $false))
  [IO.File]::WriteAllText((Join-Path $paths.Seed 'meta-data'), "instance-id: $hostName-1`nlocal-hostname: $hostName`n", (New-Object Text.UTF8Encoding $false))
  if ((Test-Path -LiteralPath $seedIso) -and ($state.completedSteps -contains 'vm')) { return }
  if (-not ('CloudLab.IsoWriter' -as [type])) {
    Add-Type -Path (Join-Path $PSScriptRoot 'scripts\windows\CloudLabNative.cs') -ReferencedAssemblies 'System.IO.Compression'
  }
  $fsi = New-Object -ComObject IMAPI2FS.MsftFileSystemImage
  $fsi.FileSystemsToCreate = 3   # ISO9660 + Joliet (keeps the names user-data / meta-data)
  $fsi.VolumeName = 'cidata'
  $fsi.Root.AddTree($paths.Seed, $false)
  $res = $fsi.CreateResultImage()
  [CloudLab.IsoWriter]::Write($seedIso, $res.ImageStream, $res.BlockSize, $res.TotalBlocks)
  Write-ClLog "Seed ISO: $seedIso" 'OK'
}

# ------------------------------------------------------------------ 8. VM
Invoke-ClStep $state 'vm' "Creating the dedicated VM '$VmName'" {
  $existing = Get-VM -Name $VmName -ErrorAction SilentlyContinue
  if ($existing) {
    if (-not (Test-ClVmOwned $VmName)) { throw "VM $VmName exists and is not managed by CloudLab. Not modifying it." }
    Write-ClLog 'VM already exists.' 'OK'; return
  }
  $switch = Get-VMSwitch -Name 'Default Switch' -ErrorAction SilentlyContinue
  if (-not $switch) { throw "Hyper-V 'Default Switch' not found. It is created by Windows when Hyper-V is enabled; restart Windows and retry." }
  if (-not (Confirm-ClAction "Create Hyper-V VM '$VmName'?" @("$($prof.Cpu) vCPU, $($prof.MemoryGB) GB RAM (static), disk $vhdx", "Network: Hyper-V 'Default Switch' (NAT, not reachable from your LAN)", 'Secure Boot with the Microsoft UEFI CA template (required for Ubuntu)'))) {
    throw 'VM creation declined.'
  }
  $vm = New-VM -Name $VmName -Generation 2 -MemoryStartupBytes ([int64]$prof.MemoryGB * 1GB) -VHDPath $vhdx -SwitchName 'Default Switch'
  Set-VM -VM $vm -ProcessorCount $prof.Cpu -StaticMemory -AutomaticCheckpointsEnabled $false -AutomaticStopAction ShutDown -AutomaticStartAction Nothing `
    -Notes "cloudlab.io/managed=true; created by Install-CloudLab.ps1 $(Get-Date -Format s)"
  Set-VMFirmware -VM $vm -EnableSecureBoot On -SecureBootTemplate 'MicrosoftUEFICertificateAuthority'
  Add-VMDvdDrive -VM $vm -Path $seedIso
  if ($WithKubeVirt) {
    Set-VMProcessor -VM $vm -ExposeVirtualizationExtensions $true
    Write-ClLog 'Nested virtualization exposed to the VM (KubeVirt is still installed only on demand).' 'OK'
  }
  Enable-VMIntegrationService -VM $vm -Name 'Guest Service Interface' -ErrorAction SilentlyContinue
}

# ------------------------------------------------------------------ 9. boot
Invoke-ClStep $state 'boot' 'Booting the VM and waiting for cloud-init' -Always {
  $vm = Get-VM -Name $VmName
  if ($vm.State -ne 'Running') { Start-VM -VM $vm }
  $ip = Get-ClVmAddress -VmName $VmName -TimeoutSec 900
  Write-ClLog "VM address: $ip" 'OK'
  $state.vmIp = $ip
  Save-ClState $state
  $deadline = (Get-Date).AddMinutes(15)
  while ($true) {
    $out = Invoke-ClSsh -HostName $ip -Command 'cloud-init status --wait >/dev/null 2>&1; cloud-init status' -PassThru
    if ($out -match 'status: done') { break }
    if ($out -match 'status: error') { throw "cloud-init reported an error. Inspect with: ssh cloudlab@$ip 'cloud-init status --long'" }
    if ((Get-Date) -gt $deadline) { throw "cloud-init did not finish: $out" }
    Write-ClLog 'Waiting for SSH / cloud-init...'
    Start-Sleep -Seconds 10
  }
  Write-ClLog 'cloud-init finished.' 'OK'
}

# ------------------------------------------------------------------ 10. copy sources
Invoke-ClStep $state 'sync' 'Copying CloudLab sources into the VM' -Always {
  $ip = $state.vmIp
  $tarball = Join-Path $paths.Data 'cloudlab-src.tar.gz'
  Push-Location $PSScriptRoot
  try {
    & tar.exe -czf $tarball --exclude=node_modules --exclude=dist --exclude=.terraform --exclude=.git --exclude=test-results --exclude=playwright-report `
      apps packages labs scripts infrastructure package.json package-lock.json tsconfig.base.json cloudlab
    if ($LASTEXITCODE -ne 0) { throw 'tar failed' }
  } finally { Pop-Location }
  $scpArgs = @('-i', (Join-Path $paths.Ssh 'id_ed25519'), '-o', "UserKnownHostsFile=$(Join-Path $paths.Ssh 'known_hosts')", '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-o', 'LogLevel=ERROR', $tarball, "cloudlab@${ip}:/tmp/cloudlab-src.tar.gz")
  & scp.exe @scpArgs
  if ($LASTEXITCODE -ne 0) { throw 'scp failed' }
  Invoke-ClSsh -HostName $ip -Command 'sudo mkdir -p /opt/cloudlab/src && sudo tar -xzf /tmp/cloudlab-src.tar.gz -C /opt/cloudlab/src && sudo chown -R cloudlab: /opt/cloudlab && chmod +x /opt/cloudlab/src/cloudlab && find /opt/cloudlab/src/scripts /opt/cloudlab/src/labs -name ''*.sh'' -exec chmod +x {} + && rm -f /tmp/cloudlab-src.tar.gz && sudo ln -sf /opt/cloudlab/src/cloudlab /usr/local/bin/cloudlab'
  Remove-Item -LiteralPath $tarball -Force
}

# ------------------------------------------------------------------ 11. provision
Invoke-ClStep $state 'provision' 'Installing containerd, Kubernetes, Kube-OVN and the CloudLab console (10-30 min)' -Always {
  Invoke-ClSsh -HostName $state.vmIp -Command "sudo bash /opt/cloudlab/src/scripts/linux/provision.sh --profile $($Profile.ToLowerInvariant())"
}

# ------------------------------------------------------------------ 12. verify
Invoke-ClStep $state 'verify' 'Health checks' -Always {
  Invoke-ClSsh -HostName $state.vmIp -Command 'cloudlab doctor'
}

# ------------------------------------------------------------------ 13. shortcut
Invoke-ClStep $state 'shortcut' 'Creating the desktop shortcut' {
  $desktop = [Environment]::GetFolderPath('Desktop')
  $lnk = Join-Path $desktop 'CloudLab-KubeOVN.lnk'
  $shell = New-Object -ComObject WScript.Shell
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = Join-Path $PSScriptRoot 'Start-CloudLab.bat'
  $s.WorkingDirectory = $PSScriptRoot
  $s.Description = 'Start the CloudLab-KubeOVN lab VM and open the console'
  $s.Save()
  $state.shortcut = $lnk
}

Write-ClLog 'Installation complete. Starting CloudLab...' 'OK'
& (Join-Path $PSScriptRoot 'Start-CloudLab.ps1') -Port $Port
