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
# Emoji built from code points: the file stays pure ASCII, which Windows PowerShell 5.1
# reads correctly without a BOM. The console must print UTF-8.
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Coffin = [char]::ConvertFromUtf32(0x26B0) + [char]0xFE0F
$Pumpkin = [char]::ConvertFromUtf32(0x1F383)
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

# Curse classification, same bands as the engine and the Crypt (0-34 / 35-75 / 76-100).
function Get-Curse([int]$Score) {
  if ($Score -ge 76) { return "Cursed" }
  if ($Score -ge 35) { return "Senescent" }
  return "Restful"
}

function Invoke-Checked([string]$Label, [scriptblock]$Command) {
  # Out-Host: tool output is shown, never mixed into the function's return value.
  & $Command | Out-Host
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
    Write-Host "Exhuming repository from the digital grave... ($Url -> $dir)"
    Invoke-Checked "git clone" { git clone -- $Url $dir }
  }
  return $dir
}

# Scans $Dir, shows the verdict and optionally inters it in the Crypt. Returns "done", "menu" (another repository) or "exit".
function Invoke-Audit([string]$Dir, [string]$Name) {
  $resolved = (Resolve-Path -LiteralPath $Dir).Path
  $name = Split-Path -Leaf $resolved
  New-Item -ItemType Directory -Force -Path $ReportsDir | Out-Null
  $report = Join-Path $ReportsDir "$name.necro-state.json"
  Push-Location $Root
  try {
    if (-not (Test-Path (Join-Path $Root "node_modules"))) { Invoke-Checked "npm ci" { npm ci --silent } }
    Invoke-Checked "The build" { npm run build --silent }
    Write-Host ""
    Write-Host "Casting AST inspection spells & measuring Git decay... (100% local, no data sent anywhere)"
    $scan = node dist/cli/index.js scan $resolved --out $report
    if ($LASTEXITCODE -ne 0) { throw "The inspection failed (exit code $LASTEXITCODE)." }
  } finally {
    Pop-Location
  }
  $state = Get-Content -LiteralPath $report -Raw -Encoding UTF8 | ConvertFrom-Json
  Write-Host ""
  Write-Host "Haunt Score computed: $($state.totalScore)/100 - $(Get-Curse $state.totalScore) ($($state.summary.fileCount) files, $($state.summary.untestedCount) without mirror test)"
  Write-Host "Most haunted graves:"
  $scan | Where-Object { $_ -match '^\s+\d+\s' } | ForEach-Object { Write-Host $_ }
  Write-Host "Report: $report"
  if ((Read-Answer "Inter this project in the 3D Crypt? (Y/N)") -notin @("Y", "YES", "O", "OUI")) {
    Write-Host "To explore it later in the Crypt, with exorcisms on this repository (port 3030 free):"
    Write-Host "  node dist/server/index.js --repo `"$resolved`" --state `"$report`""
    return "done"
  }
  Push-Location $Root
  try {
    # Writes public/data/projects/<name>.necro-state.json, public/data/necro-state.json and public/data/projects.json.
    node dist/cli/index.js inter $report --name $Name --path $resolved | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "The interment failed (exit code $LASTEXITCODE)." }
  } finally {
    Pop-Location
  }
  Write-Host ""
  Write-Host "The project has been successfully interred in the Crypt!"
  Write-Host "Inspect the tombstones on http://127.0.0.1:5173 (pick it in the project selector)"
  $next = Read-Answer "[C] Continue with another repository | [Q] Exit to the Crypt"
  if ($next -eq "C") { return "menu" }
  return "exit"
}

# Upper-case trimmed answer; end of input counts as Q (never loops on a closed stdin).
function Read-Answer([string]$Prompt) {
  $answer = Read-Host $Prompt
  if ($null -eq $answer) { return "Q" }
  return $answer.Trim().ToUpperInvariant()
}

function Write-Failure([string]$Message) {
  Write-Host "Dark magic failed: $($Message.TrimEnd('.')). The cemetery remains intact." -ForegroundColor Red
}

function Invoke-Target([string]$Value) {
  if (Test-GitUrl $Value) { return Invoke-Audit (Get-Clone $Value) (Get-RepoName $Value) }
  if (Test-Path -LiteralPath $Value -PathType Container) { return Invoke-Audit $Value (Split-Path -Leaf (Resolve-Path -LiteralPath $Value).Path) }
  throw "neither a valid Git URL nor an existing folder: $Value"
}

function Show-Menu {
  while ($true) {
    Write-Host ""
    Write-Host "=== $Coffin NECRO CODE TOMB - CRYPT EXHUMATION PROTOCOL $Pumpkin ==="
    Write-Host "[A] Clone and audit a remote Git repository"
    Write-Host "[B] Audit a local repository"
    Write-Host "[Q] Quit"
    $choice = Read-Answer "Your choice"
    try {
      # Read-Host appends ": " to its prompt.
      $outcome = switch ($choice) {
        "A" {
          $url = Read-Host "Enter Git repository URL"
          if ($null -eq $url) { "exit" } else { Invoke-Audit (Get-Clone $url.Trim()) (Get-RepoName $url.Trim()) }
        }
        "B" {
          $path = Read-Host "Enter local path"
          if ($null -eq $path) { "exit" }
          else {
            $path = $path.Trim().Trim('"')
            if (-not (Test-Path -LiteralPath $path -PathType Container)) { throw "folder not found: $path" }
            Invoke-Target $path
          }
        }
        "Q" { "exit" }
        default { Write-Host "Unknown choice: type A, B or Q."; "menu" }
      }
      if (@($outcome)[-1] -eq "exit") { return }
    } catch {
      Write-Failure $_.Exception.Message
    }
  }
}

if ($Target) {
  try {
    if (@(Invoke-Target $Target)[-1] -eq "menu") { Show-Menu }
  } catch {
    Write-Failure $_.Exception.Message
    exit 1
  }
} else {
  Show-Menu
}
exit 0
