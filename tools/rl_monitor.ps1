param([switch]$Once)

$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$dirs = @(
  (Join-Path $root 'logs\RL資料庫\現行基準'),
  (Join-Path $root 'logs\qa_bot')
)

function Render-Status {
  $f = $dirs | Where-Object { Test-Path $_ } | ForEach-Object { Get-ChildItem -Path $_ -Filter 'rl_*.md' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $Once) { Clear-Host }
  Write-Host '==============================================================' -ForegroundColor DarkCyan
  Write-Host '  Gate Tactics Arena - RL Live Monitor (0-Token / 3s refresh)' -ForegroundColor Yellow
  Write-Host '==============================================================' -ForegroundColor DarkCyan
  if (-not $f) {
    Write-Host '  Waiting for RL report in logs\RL資料庫\現行基準 ...' -ForegroundColor Gray
    return
  }
  $txt = Get-Content -Path $f.FullName -Raw -Encoding UTF8
  $mGen = [regex]::Match($txt, 'Gen\s+(\d+)\s*/\s*(\d+)')
  $cur = if ($mGen.Success) { [int]$mGen.Groups[1].Value } else { 0 }
  $tot = if ($mGen.Success) { [int]$mGen.Groups[2].Value } else { 1 }
  $pct = [math]::Round(($cur / [math]::Max(1, $tot)) * 100)
  $fill = [math]::Round(($cur / [math]::Max(1, $tot)) * 24)
  $bar = ('#' * $fill) + ('-' * (24 - $fill))
  $mBest = [regex]::Match($txt, "Gen\s+$cur\s*\|\s*\*\*(-?\d+)\*\*\s*\|\s*(-?\d+)")
  $mErr = [regex]::Match($txt, '\*\*(\d+)\*\*[^\r\n]*NaN')

  Write-Host ("  File : " + $f.Name) -ForegroundColor Cyan
  Write-Host ("  Prog : [" + $bar + "] Gen $cur / $tot ($pct%)") -ForegroundColor Green
  if ($mBest.Success) {
    Write-Host ("  Score: Best " + $mBest.Groups[1].Value + "  |  Avg " + $mBest.Groups[2].Value) -ForegroundColor White
  }
  if ($mErr.Success) {
    Write-Host ("  Errs : " + $mErr.Groups[1].Value + " combat exceptions") -ForegroundColor Gray
  }
  Write-Host ("  Sync : " + $f.LastWriteTime.ToString('HH:mm:ss') + "  (Close window or Ctrl+C to exit)") -ForegroundColor DarkGray
}

if ($Once) {
  Render-Status
  exit 0
}

while ($true) {
  Render-Status
  Start-Sleep -Seconds 3
}
