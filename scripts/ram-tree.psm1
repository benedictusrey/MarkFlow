# Pure summation of per-process memory for a process tree, used by measure-ram.ps1.

function Measure-TreeMemory {
  <#
  .SYNOPSIS
    Sums private working set (gated) and committed memory (informational) over process ids.
  .PARAMETER Ids          Process ids in the tree.
  .PARAMETER PerfById     Hashtable: int pid -> object with WorkingSetPrivate (bytes).
  .PARAMETER IsAlive      Scriptblock taking a pid, returns $true if the process still exists.
  .PARAMETER InfoById     Optional hashtable: int pid -> object with Name and PrivateMemorySize64.
                          When supplied, a pid without an entry counts as unreadable.
  A process that cannot be read and no longer exists is a warning (skipped). One that cannot be
  read and still exists is an error: the total is then not valid.
  #>
  param(
    [Parameter(Mandatory = $true)][int[]]$Ids,
    [Parameter(Mandatory = $true)][hashtable]$PerfById,
    [Parameter(Mandatory = $true)][scriptblock]$IsAlive,
    [hashtable]$InfoById
  )

  $ws = 0.0
  $committed = 0.0
  $errors = @()
  $warnings = @()
  $lines = @()

  foreach ($id in $Ids) {
    $perf = $PerfById[[int]$id]
    $info = if ($InfoById) { $InfoById[[int]$id] } else { $null }
    $name = if ($info -and $info.Name) { $info.Name } else { '?' }

    $unreadable = (-not $perf) -or ($null -eq $perf.WorkingSetPrivate) -or ($InfoById -and -not $info)
    if ($unreadable) {
      if (& $IsAlive $id) {
        $errors += "cannot read WorkingSetPrivate for pid $id ($name)"
      }
      else {
        $warnings += "pid $id ($name) exited before it could be read; skipped"
      }
      continue
    }

    $ws += [double]$perf.WorkingSetPrivate
    if ($info -and $null -ne $info.PrivateMemorySize64) { $committed += [double]$info.PrivateMemorySize64 }
    $lines += ("  {0,-24} pid {1,-6} {2,8} MB private working set" -f $name, $id, [math]::Round([double]$perf.WorkingSetPrivate / 1MB, 1))
  }

  return @{
    WorkingSetMb = [math]::Round($ws / 1MB, 1)
    CommittedMb  = [math]::Round($committed / 1MB, 1)
    Errors       = $errors
    Warnings     = $warnings
    Lines        = $lines
  }
}

Export-ModuleMember -Function Measure-TreeMemory
