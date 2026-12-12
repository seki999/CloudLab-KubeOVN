# CloudLab-KubeOVN - shared helpers for the Windows scripts (Windows PowerShell 5.1+).
# Everything CloudLab creates on Windows lives under $env:LOCALAPPDATA\CloudLab and in
# one Hyper-V VM named by $script:ClConfig.VmName. Nothing else is modified.

Set-StrictMode -Version 3.0

$script:RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script:DataRoot = Join-Path $env:LOCALAPPDATA 'CloudLab'
$script:StatePath = Join-Path $script:DataRoot 'state.json'
$script:LogDir = Join-Path $script:DataRoot 'logs'
$script:LogFile = $null

$script:Profiles = @{
  Lite     = @{ MemoryGB = 8;  Cpu = 4; DiskGB = 80;  Note = 'Browser labs + core Kube-OVN labs; no KubeVirt' }
  Standard = @{ MemoryGB = 16; Cpu = 6; DiskGB = 150; Note = 'Default. All core labs and most optional components' }
  Full     = @{ MemoryGB = 24; Cpu = 8; DiskGB = 200; Note = 'All labs; KubeVirt possible if nested virtualization works' }
}

function Get-ClPaths {
  [pscustomobject]@{
    Repo   = $script:RepoRoot
    Data   = $script:DataRoot
    State  = $script:StatePath
    Logs   = $script:LogDir
    Images = Join-Path $script:DataRoot 'images'
    Vm     = Join-Path $script:DataRoot 'vm'
    Ssh    = Join-Path $script:DataRoot 'ssh'
    Seed   = Join-Path $script:DataRoot 'seed'
  }
}

function Get-ClProfile([string]$Name) {
  if (-not $script:Profiles.ContainsKey($Name)) { throw "Unknown profile '$Name'. Use Lite, Standard or Full." }
  $script:Profiles[$Name]
}

function Get-ClVersions {
  $file = Join-Path $script:RepoRoot 'infrastructure\versions.env'
  $map = @{}
  foreach ($line in Get-Content -LiteralPath $file) {
    if ($line -match '^\s*([A-Z0-9_]+)=(.*)$') { $map[$Matches[1]] = $Matches[2].Trim() }
  }
  $map
}

# A single click in a console window with QuickEdit enabled starts a text selection and
# freezes the script at its next output line until Esc is pressed. CloudLab scripts run for
# many minutes, so QuickEdit is turned off for this console window only (not the default).
function Disable-ClQuickEdit {
  try {
    if (-not ('CloudLab.ConsoleMode' -as [type])) {
      Add-Type -Namespace CloudLab -Name ConsoleMode -MemberDefinition @'
[DllImport("kernel32.dll", SetLastError = true)] public static extern System.IntPtr GetStdHandle(int nStdHandle);
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetConsoleMode(System.IntPtr h, out uint mode);
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetConsoleMode(System.IntPtr h, uint mode);
'@
    }
    $h = [CloudLab.ConsoleMode]::GetStdHandle(-10)   # STD_INPUT_HANDLE
    $mode = [uint32]0
    if ([CloudLab.ConsoleMode]::GetConsoleMode($h, [ref]$mode)) {
      # clear ENABLE_QUICK_EDIT_MODE (0x40), keep ENABLE_EXTENDED_FLAGS (0x80) so it applies
      $null = [CloudLab.ConsoleMode]::SetConsoleMode($h, (($mode -band (-bnot [uint32]0x40)) -bor [uint32]0x80))
    }
  } catch { }  # not a console (ISE, redirected): nothing to do
}

function Start-ClLog([string]$Name) {
  Disable-ClQuickEdit
  New-Item -ItemType Directory -Force -Path $script:LogDir | Out-Null
  $script:LogFile = Join-Path $script:LogDir ("{0}-{1}.log" -f $Name, (Get-Date -Format 'yyyyMMdd-HHmmss'))
  Write-ClLog "Log file: $script:LogFile"
  $script:LogFile
}

function Write-ClLog {
  param([Parameter(Mandatory)][string]$Message, [ValidateSet('INFO', 'OK', 'WARN', 'ERROR', 'STEP')][string]$Level = 'INFO')
  $line = '{0} [{1}] {2}' -f (Get-Date -Format 'HH:mm:ss'), $Level, $Message
  $color = @{ INFO = 'Gray'; OK = 'Green'; WARN = 'Yellow'; ERROR = 'Red'; STEP = 'Cyan' }[$Level]
  Write-Host $line -ForegroundColor $color
  if ($script:LogFile) {
    # The log is a side channel: a reader (editor, tail, antivirus) holding the file briefly
    # must never abort an install. Open with shared read/write, retry, then give up quietly.
    for ($try = 1; $try -le 5; $try++) {
      try {
        $fs = [IO.File]::Open($script:LogFile, [IO.FileMode]::Append, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
        try {
          $bytes = [Text.Encoding]::UTF8.GetBytes($line + "`r`n")
          $fs.Write($bytes, 0, $bytes.Length)
        } finally { $fs.Dispose() }
        break
      } catch {
        if ($try -eq 5) { Write-Host '  (could not write this line to the log file; continuing)' -ForegroundColor DarkGray }
        else { Start-Sleep -Milliseconds (100 * $try) }
      }
    }
  }
}

function Get-ClState {
  if (Test-Path -LiteralPath $script:StatePath) {
    $raw = Get-Content -LiteralPath $script:StatePath -Raw | ConvertFrom-Json
    $state = @{}
    foreach ($p in $raw.PSObject.Properties) { $state[$p.Name] = $p.Value }
    if (-not $state.ContainsKey('completedSteps') -or $null -eq $state.completedSteps) { $state.completedSteps = @() }
    $state.completedSteps = @($state.completedSteps)
    return $state
  }
  @{ schema = 'cloudlab.install/v1'; completedSteps = @() }
}

function Save-ClState([hashtable]$State) {
  New-Item -ItemType Directory -Force -Path $script:DataRoot | Out-Null
  $State.updatedAt = (Get-Date).ToString('o')
  ($State | ConvertTo-Json -Depth 6) | Set-Content -LiteralPath $script:StatePath -Encoding UTF8
}

# Runs a named step once. Completed steps are recorded so an interrupted install resumes.
function Invoke-ClStep {
  param([hashtable]$State, [string]$Name, [string]$Title, [scriptblock]$Action, [switch]$Always)
  if (-not $Always -and ($State.completedSteps -contains $Name)) {
    Write-ClLog "[$Name] $Title - already done, skipping" 'OK'
    return
  }
  Write-ClLog "[$Name] $Title" 'STEP'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  & $Action
  if ($State.completedSteps -notcontains $Name) { $State.completedSteps = @($State.completedSteps) + $Name }
  Save-ClState $State
  Write-ClLog ("[{0}] done in {1:n0}s" -f $Name, $sw.Elapsed.TotalSeconds) 'OK'
}

function Confirm-ClAction {
  param([Parameter(Mandatory)][string]$Message, [string[]]$Details = @())
  Write-Host ''
  Write-Host "  $Message" -ForegroundColor Yellow
  foreach ($d in $Details) { Write-Host "    - $d" -ForegroundColor Yellow }
  $answer = Read-Host '  Proceed? Type y to confirm [y/N]'
  $ok = $answer -match '^(y|yes)$'
  if ($script:LogFile) { Add-Content -LiteralPath $script:LogFile -Value ("CONFIRM '{0}' -> {1}" -f $Message, $ok) -Encoding UTF8 }
  $ok
}

function Test-ClAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  (New-Object Security.Principal.WindowsPrincipal $id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Re-launches the calling script elevated after the user agrees. Returns $true if relaunched.
function Request-ClElevation {
  param([string]$ScriptPath, [string[]]$Arguments, [string]$Reason)
  if (Test-ClAdmin) { return $false }
  if (-not (Confirm-ClAction "Administrator rights are required: $Reason" @('Windows will show a UAC prompt', 'The script continues in a new elevated window'))) {
    throw 'Administrator rights were declined. Nothing was changed.'
  }
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', "`"$ScriptPath`"") + $Arguments
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argList | Out-Null
  $true
}

function Get-ClFileSha256([string]$Path) {
  (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Invoke-ClDownload {
  param([string]$Url, [string]$Destination)
  if ($Url -notmatch '^https://') { throw "Refusing non-HTTPS download: $Url" }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $tmp = "$Destination.partial"
  Write-ClLog "Downloading $Url"
  # BITS shows real progress and resumes after interruptions; fall back to WebClient.
  $bits = Get-Command Start-BitsTransfer -ErrorAction SilentlyContinue
  if ($bits) {
    Start-BitsTransfer -Source $Url -Destination $tmp -DisplayName 'CloudLab download' -Description $Url
  } else {
    (New-Object Net.WebClient).DownloadFile($Url, $tmp)
  }
  Move-Item -LiteralPath $tmp -Destination $Destination -Force
}

function Get-ClSshArgs([string]$HostName) {
  $p = Get-ClPaths
  $key = Join-Path $p.Ssh 'id_ed25519'
  $known = Join-Path $p.Ssh 'known_hosts'
  @('-i', $key, '-o', "UserKnownHostsFile=$known", '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=10', '-o', 'BatchMode=yes', '-o', 'LogLevel=ERROR', "cloudlab@$HostName")
}

function Invoke-ClSsh {
  param([string]$HostName, [string]$Command, [switch]$PassThru)
  $sshArgs = (Get-ClSshArgs $HostName) + @($Command)
  # Windows PowerShell 5.1 turns every stderr line of a native command redirected with 2>&1
  # into an ErrorRecord, which is terminating under ErrorActionPreference=Stop. ssh writes
  # harmless notices to stderr, so run it with Continue and judge success by the exit code.
  $eap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if ($PassThru) {
      $lines = @(& ssh.exe @sshArgs 2>&1 | ForEach-Object { "$_" })
    } else {
      # Stream: long provisioning runs show real progress line by line.
      & ssh.exe @sshArgs 2>&1 | ForEach-Object { Write-ClLog ("  vm> {0}" -f "$_") }
    }
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $eap }
  if ($PassThru) { return $lines }
  if ($code -ne 0) { throw "Remote command failed (exit $code): $Command" }
}

function Test-ClTcpPort {
  param([string]$Address, [int]$Port, [int]$TimeoutMs = 1500)
  $client = New-Object Net.Sockets.TcpClient
  try {
    $task = $client.ConnectAsync($Address, $Port)
    return ($task.Wait($TimeoutMs) -and $client.Connected)
  } catch { return $false } finally { $client.Dispose() }
}

# Finds the VM's IPv4 address (Hyper-V KVP data first, then Default Switch DNS name).
function Get-ClVmAddress {
  param([string]$VmName, [int]$TimeoutSec = 600)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    # Right after a cold start Hyper-V KVP data can still report the address from the previous
    # boot (the Default Switch hands out a new one), so only an address where SSH answers counts.
    $candidates = @(Get-VMNetworkAdapter -VMName $VmName -ErrorAction SilentlyContinue | ForEach-Object { $_.IPAddresses } |
      Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' -and $_ -notlike '169.254.*' })
    try {
      $dns = Resolve-DnsName -Name "$($VmName.ToLowerInvariant()).mshome.net" -Type A -DnsOnly -ErrorAction Stop
      $candidates += @($dns | Where-Object { $_.IPAddress } | ForEach-Object { $_.IPAddress })
    } catch { }
    foreach ($ip in ($candidates | Select-Object -Unique)) {
      if (Test-ClTcpPort -Address $ip -Port 22) { return $ip }
    }
    Start-Sleep -Seconds 5
  }
  throw "Could not determine the IP address of VM '$VmName' within $TimeoutSec s."
}

function Test-ClVmOwned([string]$VmName) {
  $vm = Get-VM -Name $VmName -ErrorAction SilentlyContinue
  if (-not $vm) { return $false }
  # CloudLab writes this marker into the VM notes; any other VM with the same name is not ours.
  ($vm.Notes -like '*cloudlab.io/managed=true*')
}

Export-ModuleMember -Function * -Variable RepoRoot, DataRoot
