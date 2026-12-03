<#
.SYNOPSIS
  NecroSpec Code Tomb - all-in-one audit: clone a public Git repository (or pick a local
  folder), compute its Haunt Score offline and write its necro-state.json report.
.EXAMPLE
  .\audit.ps1                                            # interactive menu
  .\audit.ps1 https://github.com/sindresorhus/chalk.git  # clone + audit
  .\audit.ps1 C:\code\my-project                         # audit a local folder
#>
param([string]$Target)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
$ReposDir = Join-Path $Root "audited-repos"
$ReportsDir = Join-Path $ReposDir "reports"

function Test-GitUrl([string]$Url) {
  # https / ssh transports only: other transports (ext::, file::) can run commands.
  return $Url -match '^(https://|ssh://|git@)[^\s]+$' -and -not $Url.StartsWith("-")
}

function Get-RepoName([string]$Url) {
  $trimmed = $Url.Trim().TrimEnd("/")
  if ($trimmed.EndsWith(".git")) { $trimmed = $trimmed.Substring(0, $trimmed.Length - 4) }
  $name = ($trimmed -split '[/:]')[-1]
  if ($name -notmatch '^[A-Za-z0-9._-]+$' -or $name -eq "." -or $name -eq "..") { throw "Invalid repository name in URL: $Url" }
  return $name
}

function Invoke-Checked([string]$Label, [scriptblock]$Command) {
  & $Command
  if ($LASTEXITCODE -ne 0) { throw "$Label failed (exit code $LASTEXITCODE)." }
}

function Get-Clone([string]$Url) {
  if (-not (Test-GitUrl $Url)) { throw "URL rejected: use https://, ssh:// or git@ (e.g. https://github.com/sindresorhus/chalk.git)." }
  $name = Get-RepoName $Url
  $dir = Join-Path $ReposDir $name
  New-Item -ItemType Directory -Force -Path $ReposDir | Out-Null
  if (Test-Path (Join-Path $dir ".git")) {
    Write-Host "Repository already cloned: updating $dir"
    Invoke-Checked "git pull" { git -C $dir pull --ff-only }
  } elseif (Test-Path $dir) {
    throw "$dir already exists and is not a Git repository."
  } else {
    # Full history: the Haunt Score needs every commit date.
    Write-Host "Cloning $Url into $dir"
    Invoke-Checked "git clone" { git clone -- $Url $dir }
  }
  return $dir
}

function Invoke-Audit([string]$Dir) {
  $resolved = (Resolve-Path -LiteralPath $Dir).Path
  $name = Split-Path -Leaf $resolved
  New-Item -ItemType Directory -Force -Path $ReportsDir | Out-Null
  $report = Join-Path $ReportsDir "$name.necro-state.json"
  Push-Location $Root
  try {
    if (-not (Test-Path (Join-Path $Root "node_modules"))) { Invoke-Checked "npm ci" { npm ci --silent } }
    Invoke-Checked "The build" { npm run build --silent }
    Write-Host ""
    Write-Host "Auditing $resolved (100% local, no data sent anywhere)..."
    Invoke-Checked "The audit" { node dist/cli/index.js scan $resolved --out $report }
  } finally {
    Pop-Location
  }
  Write-Host ""
  Write-Host "Report: $report"
  $answer = Read-Host "Load this result into the 3D Crypt? (Y/N)"
  if ($null -ne $answer -and $answer.Trim().ToUpperInvariant() -in @("Y", "YES", "O", "OUI")) {
    Publish-Report $report
  } else {
    Write-Host "To explore it later in the Crypt, with exorcisms on this repository (port 3030 free):"
    Write-Host "  node dist/server/index.js --repo `"$resolved`" --state `"$report`""
  }
}

function Publish-Report([string]$Report) {
  # The daemon re-reads public/necro-state.json on every GET /state, and the dashboard falls
  # back to it offline: a browser refresh is enough to show the audited cemetery.
  $dataDir = Join-Path $Root "public\data"
  New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
  Copy-Item -LiteralPath $Report -Destination (Join-Path $Root "public\necro-state.json") -Force
  Copy-Item -LiteralPath $Report -Destination (Join-Path $dataDir "necro-state.json") -Force
  Write-Host "Repository successfully added to the Crypt registry"
  Write-Host "Audit in progress on http://127.0.0.1:5173 (refresh the page; server started by npm run ui)"
  Write-Host "Back to the necro-code-tomb cemetery: git checkout -- public/necro-state.json"
}

function Invoke-Target([string]$Value) {
  if (Test-GitUrl $Value) { Invoke-Audit (Get-Clone $Value) }
  elseif (Test-Path -LiteralPath $Value -PathType Container) { Invoke-Audit $Value }
  else { throw "Neither a valid Git URL nor an existing folder: $Value" }
}

function Show-Menu {
  while ($true) {
    Write-Host ""
    Write-Host "=== NECRO CODE TOMB - AUTOMATED AUDIT ==="
    Write-Host "[A] Clone and audit a remote Git repository"
    Write-Host "[B] Audit a local repository"
    Write-Host "[Q] Quit"
    $choice = (Read-Host "Your choice").Trim().ToUpperInvariant()
    try {
      switch ($choice) {
        # Read-Host appends ": " to its prompt.
        "A" { Invoke-Audit (Get-Clone (Read-Host "Enter Git repository URL").Trim()) }
        "B" {
          $path = (Read-Host "Enter local path").Trim().Trim('"')
          if (-not (Test-Path -LiteralPath $path -PathType Container)) { throw "Folder not found: $path" }
          Invoke-Audit $path
        }
        "Q" { return }
        default { Write-Host "Unknown choice: type A, B or Q." }
      }
    } catch {
      Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red
    }
  }
}

if ($Target) {
  try { Invoke-Target $Target } catch { Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red; exit 1 }
} else {
  Show-Menu
}
