<#
.SYNOPSIS
  Launches an exe, waits, and reports the private memory of its whole process tree
  (including WebView2 children). Exits 1 if above -BudgetMb.
#>
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [int]$Seconds = 10,
  [int]$BudgetMb = 0
)

$ErrorActionPreference = 'Stop'
$resolved = (Resolve-Path -LiteralPath $Exe).Path

function Get-Descendants([int]$RootPid) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
  $ids = New-Object System.Collections.Generic.List[int]
  $ids.Add($RootPid)
  $queue = New-Object System.Collections.Generic.Queue[int]
  $queue.Enqueue($RootPid)
  while ($queue.Count -gt 0) {
    $parent = $queue.Dequeue()
    foreach ($p in $all | Where-Object { $_.ParentProcessId -eq $parent }) {
      if (-not $ids.Contains([int]$p.ProcessId)) {
        $ids.Add([int]$p.ProcessId)
        $queue.Enqueue([int]$p.ProcessId)
      }
    }
  }
  return $ids
}

$proc = Start-Process -FilePath $resolved -PassThru
try {
  Start-Sleep -Seconds $Seconds
  if ($proc.HasExited) { throw "Process exited early with code $($proc.ExitCode)" }

  $totalBytes = 0
  $totalWsPrivate = 0
  foreach ($id in Get-Descendants $proc.Id) {
    $p = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($p) {
      $perf = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter "IDProcess = $($p.Id)" -ErrorAction SilentlyContinue
      if ($perf) { $totalWsPrivate += $perf.WorkingSetPrivate }
      $mb = [math]::Round($p.PrivateMemorySize64 / 1MB, 1)
      Write-Host ("  {0,-24} pid {1,-6} {2,8} MB" -f $p.ProcessName, $p.Id, $mb)
      $totalBytes += $p.PrivateMemorySize64
    }
  }
  $totalMb = [math]::Round($totalBytes / 1MB, 1)
  Write-Host "Total private memory: $totalMb MB"
  Write-Host ("(informational) Total private working set: {0} MB" -f [math]::Round($totalWsPrivate / 1MB, 1))
}
finally {
  if ($proc) { & taskkill.exe /PID $proc.Id /T /F | Out-Null }
}

if ($BudgetMb -gt 0 -and $totalMb -gt $BudgetMb) {
  Write-Host "FAIL: $totalMb MB exceeds budget of $BudgetMb MB"
  exit 1
}
if ($BudgetMb -gt 0) { Write-Host "OK: within budget of $BudgetMb MB" }
exit 0
