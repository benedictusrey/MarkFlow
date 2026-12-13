<#
.SYNOPSIS
  Launches an exe, waits, and reports the summed private working set of its whole process tree
  (including WebView2 children). Exits 1 if above -BudgetMb.
.PARAMETER Open      A document to open (passed on the command line, as Explorer would).
.PARAMETER Preview   Switch the document to Preview (Ctrl+E sent to the window) once it has loaded.
.PARAMETER Minimize  Minimise the main window (Win32 ShowWindow SW_MINIMIZE) after -Seconds, then wait
                     -MinimizedSeconds (default 30, the A2 scenario) before measuring.
.PARAMETER DataDir   Where the run keeps its settings, recent list and recovery (MARKFLOW_DATA_DIR). Defaults to a
                     fresh folder under %TEMP%, so a measurement never touches the user's real recent list or Jump
                     List. The exe must be built with `--features isolated-data` (as `npm run ram` does); a run whose
                     data did not land in that folder is refused.
#>
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [int]$Seconds = 10,
  [int]$BudgetMb = 0,
  [string]$Open = '',
  [switch]$Preview,
  [switch]$Minimize,
  [int]$MinimizedSeconds = 30,
  [string]$DataDir = ''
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

Add-Type -Namespace MarkFlowRam -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr hWnd, int nCmdShow);
[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr hWnd);
'@

function Get-MainWindow($Process) {
  for ($i = 0; $i -lt 50; $i++) {
    $Process.Refresh()
    if ($Process.MainWindowHandle -ne [System.IntPtr]::Zero) { return $Process.MainWindowHandle }
    Start-Sleep -Milliseconds 200
  }
  throw 'The main window did not appear'
}

$ownDataDir = -not $DataDir
if (-not $DataDir) { $DataDir = Join-Path ([System.IO.Path]::GetTempPath()) ("markflow-ram-" + [guid]::NewGuid().ToString('N')) }
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$DataDir = (Resolve-Path -LiteralPath $DataDir).Path
$env:MARKFLOW_DATA_DIR = $DataDir
Write-Host "Data folder: $DataDir"

$startArgs = @{ FilePath = $resolved; PassThru = $true }
if ($Open) { $startArgs.ArgumentList = @('"' + (Resolve-Path -LiteralPath $Open).Path + '"') }
$proc = Start-Process @startArgs
try {
  if ($Preview) {
    # Long enough for the document to load; then Ctrl+E (the Markdown | Preview shortcut) to the app's window.
    Start-Sleep -Seconds 5
    $shell = New-Object -ComObject WScript.Shell
    if (-not $shell.AppActivate($proc.Id)) { throw 'Could not bring the window to the front for Ctrl+E' }
    Start-Sleep -Milliseconds 500
    $shell.SendKeys('^e')
    Write-Host 'Sent Ctrl+E (Preview)'
  }
  Start-Sleep -Seconds $Seconds
  if ($proc.HasExited) { throw "Process exited early with code $($proc.ExitCode)" }
  if ($Minimize) {
    $hwnd = Get-MainWindow $proc
    [void][MarkFlowRam.Win]::ShowWindow($hwnd, 6) # SW_MINIMIZE
    Start-Sleep -Milliseconds 500
    if (-not [MarkFlowRam.Win]::IsIconic($hwnd)) { throw 'The window did not minimise' }
    Write-Host "Minimised; waiting $MinimizedSeconds s"
    Start-Sleep -Seconds $MinimizedSeconds
  }

  $ids = Get-Descendants $proc.Id
  if ($ids.Count -lt 2) {
    # WebView2 reuses a browser process that is still closing from an earlier run; it is then not in this tree.
    throw 'No WebView2 process in the tree (an earlier run''s browser process was reused); wait for it to exit and run again'
  }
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

# An exe built without `isolated-data` ignores MARKFLOW_DATA_DIR and has just used the real profile: say so loudly.
if (-not (Get-ChildItem -LiteralPath (Join-Path $DataDir 'MarkFlow') -Recurse -File -ErrorAction SilentlyContinue)) {
  Write-Host "ERROR: nothing was written under $DataDir; the exe ignores MARKFLOW_DATA_DIR (build it with --features isolated-data)"
  exit 1
}
if ($ownDataDir) { Remove-Item -LiteralPath $DataDir -Recurse -Force -ErrorAction SilentlyContinue }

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
