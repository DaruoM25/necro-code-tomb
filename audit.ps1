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
  if ($name -notmatch '^[A-Za-z0-9._-]+$' -or $name -eq "." -or $name -eq "..") { throw "Nom de depot invalide dans l URL : $Url" }
  return $name
}

function Invoke-Checked([string]$Label, [scriptblock]$Command) {
  & $Command
  if ($LASTEXITCODE -ne 0) { throw "$Label a echoue (code $LASTEXITCODE)." }
}

function Get-Clone([string]$Url) {
  if (-not (Test-GitUrl $Url)) { throw "URL refusee : utilisez https://, ssh:// ou git@ (ex. https://github.com/sindresorhus/chalk.git)." }
  $name = Get-RepoName $Url
  $dir = Join-Path $ReposDir $name
  New-Item -ItemType Directory -Force -Path $ReposDir | Out-Null
  if (Test-Path (Join-Path $dir ".git")) {
    Write-Host "Depot deja clone : mise a jour de $dir"
    Invoke-Checked "git pull" { git -C $dir pull --ff-only }
  } elseif (Test-Path $dir) {
    throw "$dir existe deja et n est pas un depot Git."
  } else {
    # Full history: the Haunt Score needs every commit date.
    Write-Host "Clonage de $Url dans $dir"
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
    Invoke-Checked "La compilation" { npm run build --silent }
    Write-Host ""
    Write-Host "Analyse de $resolved (100 % locale, aucune donnee envoyee)..."
    Invoke-Checked "L analyse" { node dist/cli/index.js scan $resolved --out $report }
  } finally {
    Pop-Location
  }
  Write-Host ""
  Write-Host "Rapport : $report"
  $answer = Read-Host "Voulez-vous charger ce resultat dans la Crypte 3D ? (O/N)"
  if ($null -ne $answer -and $answer.Trim().ToUpperInvariant() -in @("O", "OUI", "Y", "YES")) {
    Publish-Report $report
  } else {
    Write-Host "Pour l explorer plus tard dans la crypte, avec exorcismes sur ce depot (port 3030 libre) :"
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
  Write-Host "Crypte chargee : rafraichissez http://127.0.0.1:5173/ (serveur lance par npm run ui)."
  Write-Host "Retour au cimetiere de necro-code-tomb : git checkout -- public/necro-state.json"
}

function Invoke-Target([string]$Value) {
  if (Test-GitUrl $Value) { Invoke-Audit (Get-Clone $Value) }
  elseif (Test-Path -LiteralPath $Value -PathType Container) { Invoke-Audit $Value }
  else { throw "Ni une URL Git valide ni un dossier existant : $Value" }
}

function Show-Menu {
  while ($true) {
    Write-Host ""
    Write-Host "=== NECRO CODE TOMB - AUDIT AUTOMATIQUE ==="
    Write-Host "[A] Cloner et analyser un depot Git public distant"
    Write-Host "[B] Analyser un repertoire de projet local existant"
    Write-Host "[Q] Quitter"
    $choice = (Read-Host "Votre choix").Trim().ToUpperInvariant()
    try {
      switch ($choice) {
        "A" { Invoke-Audit (Get-Clone (Read-Host "Entrez l URL Git du projet ").Trim()) }
        "B" {
          $path = (Read-Host "Entrez le chemin du projet local ").Trim().Trim('"')
          if (-not (Test-Path -LiteralPath $path -PathType Container)) { throw "Dossier introuvable : $path" }
          Invoke-Audit $path
        }
        "Q" { return }
        default { Write-Host "Choix inconnu : tapez A, B ou Q." }
      }
    } catch {
      Write-Host "Erreur : $($_.Exception.Message)" -ForegroundColor Red
    }
  }
}

if ($Target) {
  try { Invoke-Target $Target } catch { Write-Host "Erreur : $($_.Exception.Message)" -ForegroundColor Red; exit 1 }
} else {
  Show-Menu
}
