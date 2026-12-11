# Plain PowerShell tests for ram-tree.psm1. Exits 1 if any case fails.
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'ram-tree.psm1') -Force

$failed = 0
function Assert-Case([string]$Name, [bool]$Ok, [string]$Detail) {
  if ($Ok) { Write-Host "PASS  $Name" }
  else { Write-Host "FAIL  $Name  ($Detail)"; $script:failed++ }
}

$alive = { param($id) $true }
$dead = { param($id) $false }
$MB = 1MB

# 1. all rows present -> no errors, correct sums
$r = Measure-TreeMemory -Ids @(1, 2) -IsAlive $alive `
  -PerfById @{ 1 = @{ WorkingSetPrivate = 10 * $MB }; 2 = @{ WorkingSetPrivate = 20 * $MB } } `
  -InfoById @{ 1 = @{ Name = 'a'; PrivateMemorySize64 = 30 * $MB }; 2 = @{ Name = 'b'; PrivateMemorySize64 = 40 * $MB } }
Assert-Case 'all rows present: no errors, no warnings' (($r.Errors.Count -eq 0) -and ($r.Warnings.Count -eq 0)) "errors=$($r.Errors.Count) warnings=$($r.Warnings.Count)"
Assert-Case 'all rows present: sums' (($r.WorkingSetMb -eq 30) -and ($r.CommittedMb -eq 70)) "ws=$($r.WorkingSetMb) committed=$($r.CommittedMb)"

# 2. live process with missing row -> 1 error
$r = Measure-TreeMemory -Ids @(1, 2) -IsAlive $alive -PerfById @{ 1 = @{ WorkingSetPrivate = 10 * $MB } }
Assert-Case 'live process, missing row: 1 error' (($r.Errors.Count -eq 1) -and ($r.Warnings.Count -eq 0)) "errors=$($r.Errors.Count) warnings=$($r.Warnings.Count)"

# 3. exited process with missing row -> 1 warning, 0 errors
$r = Measure-TreeMemory -Ids @(1, 2) -IsAlive $dead -PerfById @{ 1 = @{ WorkingSetPrivate = 10 * $MB } }
Assert-Case 'exited process, missing row: 1 warning, 0 errors' (($r.Errors.Count -eq 0) -and ($r.Warnings.Count -eq 1)) "errors=$($r.Errors.Count) warnings=$($r.Warnings.Count)"

# 4. null WorkingSetPrivate on a live process -> 1 error (not counted as 0)
$r = Measure-TreeMemory -Ids @(1) -IsAlive $alive -PerfById @{ 1 = @{ WorkingSetPrivate = $null } }
Assert-Case 'live process, null WorkingSetPrivate: 1 error' (($r.Errors.Count -eq 1) -and ($r.Warnings.Count -eq 0)) "errors=$($r.Errors.Count) warnings=$($r.Warnings.Count)"

# 5. process known to Get-Process-style info missing but alive -> error
$r = Measure-TreeMemory -Ids @(1) -IsAlive $alive -PerfById @{ 1 = @{ WorkingSetPrivate = 5 * $MB } } -InfoById @{}
Assert-Case 'live process, no process info: 1 error' ($r.Errors.Count -eq 1) "errors=$($r.Errors.Count)"

if ($failed -gt 0) { Write-Host "$failed case(s) failed"; exit 1 }
Write-Host 'All cases passed'
exit 0
