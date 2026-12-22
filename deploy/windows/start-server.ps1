param(
  [int]$RestartDelaySeconds = 5
)

$ErrorActionPreference = "Stop"
$AppRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $AppRoot

# Load .env variables into current process without printing values
$EnvPath = Join-Path $AppRoot ".env"
if (Test-Path $EnvPath) {
  Get-Content $EnvPath | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
      $parts = $line -split "=", 2
      [System.Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
    }
  }
}

$env:NODE_ENV = "production"
$DataDir = if ($env:REVETEMENT_DATA_DIR) { $env:REVETEMENT_DATA_DIR } else { Join-Path $AppRoot "data" }
$LogsDir = Join-Path $DataDir "logs"
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null
$LogFile = Join-Path $LogsDir "server.log"

$BundlePath = Join-Path $AppRoot "dist\server.mjs"
if (-not (Test-Path $BundlePath)) {
  throw "Bundle manquant ($BundlePath). Lancez npm run build d'abord."
}

# Lightweight continuous restart loop (minimal RAM footprint on Windows 11 4 GB)
while ($true) {
  $ts = (Get-Date).ToString("s")
  Add-Content -Path $LogFile -Value "[$ts] Demarrage REVETEMENT ERP (node dist/server.mjs)"
  & node $BundlePath *>> $LogFile
  $code = $LASTEXITCODE
  $tsEnd = (Get-Date).ToString("s")
  Add-Content -Path $LogFile -Value "[$tsEnd] Arret serveur (code $code). Relance dans ${RestartDelaySeconds}s..."
  Start-Sleep -Seconds $RestartDelaySeconds
}
