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
Import-Module (Join-Path $PSScriptRoot 'ram-tree.psm1') -Force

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

  $ids = Get-Descendants $proc.Id
  $perfById = @{}
  foreach ($row in Get-CimInstance Win32_PerfRawData_PerfProc_Process) { $perfById[[int]$row.IDProcess] = $row }
  $infoById = @{}
  foreach ($id in $ids) {
    $p = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($p) { $infoById[[int]$id] = @{ Name = $p.ProcessName; PrivateMemorySize64 = $p.PrivateMemorySize64 } }
  }
  $isAlive = { param($id) [bool](Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue) }
  $m = Measure-TreeMemory -Ids $ids -PerfById $perfById -InfoById $infoById -IsAlive $isAlive
  $m.Lines | ForEach-Object { Write-Host $_ }
  $m.Warnings | ForEach-Object { Write-Host "  WARNING: $_" }
  $m.Errors | ForEach-Object { Write-Host "  MEASUREMENT ERROR: $_" }
  $measureErrors = $m.Errors.Count
  $totalMb = $m.WorkingSetMb
  Write-Host "Total private working set: $totalMb MB"
  Write-Host "(informational) Total private memory (committed, PrivateMemorySize64): $($m.CommittedMb) MB"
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
