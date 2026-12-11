<#
.SYNOPSIS
  Updates CloudLab: optionally pulls the latest sources (git pull --ff-only), copies them
  into the VM and re-runs the idempotent provisioning and health checks.
  Component versions change only when infrastructure/versions.env changes.
#>
[CmdletBinding()]
param([switch]$SkipGitPull)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'scripts\windows\CloudLab.psm1') -Force
$null = Start-ClLog 'update'
$state = Get-ClState
if (-not ($state.completedSteps -contains 'provision')) { throw 'CloudLab is not fully installed. Run Install-CloudLab.ps1.' }

if (-not $SkipGitPull -and (Test-Path (Join-Path $PSScriptRoot '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
  $dirty = & git -C $PSScriptRoot status --porcelain
  if ($dirty) { Write-ClLog 'Local changes present; skipping git pull (your changes are kept).' 'WARN' }
  elseif (Confirm-ClAction 'Fetch the latest CloudLab sources with git pull --ff-only?' @('Only fast-forward updates; local commits are never overwritten')) {
    & git -C $PSScriptRoot pull --ff-only
    if ($LASTEXITCODE -ne 0) { throw 'git pull failed.' }
  }
}
# Re-run the source sync, provisioning and verification steps (all idempotent).
& (Join-Path $PSScriptRoot 'Install-CloudLab.ps1') -Profile $state.profile -VmName $state.vmName -Port $state.port
