<#
.SYNOPSIS
  Launches an exe, waits, and reports the summed private working set of its whole process tree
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

  $totalCommitted = 0
  $totalWsPrivate = 0
  $measureErrors = 0
  $ids = Get-Descendants $proc.Id
  $perfById = @{}
  foreach ($row in Get-CimInstance Win32_PerfRawData_PerfProc_Process) { $perfById[[int]$row.IDProcess] = $row }
  foreach ($id in $ids) {
    $p = Get-Process -Id $id -ErrorAction SilentlyContinue
    if (-not $p) {
      Write-Host "  WARNING: pid $id exited before it could be read; skipped"
      continue
    }
    $perf = $perfById[[int]$id]
    if (-not $perf) {
      if (-not (Get-Process -Id $id -ErrorAction SilentlyContinue)) {
        Write-Host "  WARNING: pid $id ($($p.ProcessName)) exited before it could be read; skipped"
        continue
      }
      Write-Host "  MEASUREMENT ERROR: cannot read WorkingSetPrivate for pid $id ($($p.ProcessName))"
      $measureErrors++
      continue
    }
    $ws = [double]$perf.WorkingSetPrivate
    $totalWsPrivate += $ws
    $totalCommitted += $p.PrivateMemorySize64
    Write-Host ("  {0,-24} pid {1,-6} {2,8} MB private working set" -f $p.ProcessName, $p.Id, [math]::Round($ws / 1MB, 1))
  }
  $totalMb = [math]::Round($totalWsPrivate / 1MB, 1)
  Write-Host "Total private working set: $totalMb MB"
  Write-Host ("(informational) Total private memory (committed, PrivateMemorySize64): {0} MB" -f [math]::Round($totalCommitted / 1MB, 1))
}
finally {
  if ($proc) { & taskkill.exe /PID $proc.Id /T /F | Out-Null }
}

if ($measureErrors -gt 0) {
  Write-Host "ERROR: measurement incomplete ($measureErrors process(es) unreadable); the total above is not valid"
  exit 1
}
if ($BudgetMb -gt 0 -and $totalMb -gt $BudgetMb) {
  Write-Host "FAIL: $totalMb MB exceeds budget of $BudgetMb MB"
  exit 1
}
if ($BudgetMb -gt 0) { Write-Host "OK: within budget of $BudgetMb MB" }
exit 0
