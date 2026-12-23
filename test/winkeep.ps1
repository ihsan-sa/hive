# Edge holds Hive-Setup.exe ("isn't commonly downloaded"): find how a person gets past it in Edge's own downloads popup.
# Points at the held row with the real mouse, lists the buttons Edge then offers, and presses the way to Keep one step at
# a time, with a screenshot of each. winkeep.ps1 <shots folder> <name prefix> <download folder>
param($Shots, $Tag, $Down)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public class M { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,UIntPtr e); }'
$A = [Windows.Automation.AutomationElement]; $T = [Windows.Automation.TreeScope]
function Shot($n) { $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save("$Shots\$Tag-$n.png") }
function All {
  foreach ($w in $A::RootElement.FindAll($T::Children, [Windows.Automation.Condition]::TrueCondition)) {
    if ((Get-Process -Id $w.Current.ProcessId -ErrorAction SilentlyContinue).Name -ne 'msedge') { continue }
    foreach ($e in $w.FindAll($T::Descendants, [Windows.Automation.Condition]::TrueCondition)) {
      $c = $e.Current; if ($c.Name -and -not $c.IsOffscreen -and $c.BoundingRectangle.Width -gt 0) { [pscustomobject]@{ Name = $c.Name; Kind = $c.ControlType.ProgrammaticName -replace 'ControlType.',''; R = $c.BoundingRectangle } }
    } }
}
function Point($r) { [void][M]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep 2 }
function Press($r) { Point $r; [M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [M]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Start-Sleep 3 }
$row = All | Where-Object { $_.Name -match "commonly downloaded" } | Select-Object -First 1
if (-not $row) { 'keep: the held row is not on the screen'; Shot 'keep-none'; exit }
"keep: held row: $($row.Name)"
Point $row.R; Shot 'keep-0'
$pressed = @()
for ($n = 1; $n -le 6; $n++) {
  $seen = @(All | Where-Object { $_.Kind -match 'Button|MenuItem|Hyperlink' })
  "keep: step $n offers: " + (($seen | Select-Object -Skip ([Math]::Max(0, [array]::LastIndexOf(@($seen.Name), 'New Tab') + 1)) | ForEach-Object { "$($_.Name) [$($_.Kind)]" } | Select-Object -Unique) -join ' | ')
  $next = $null
  foreach ($want in '^Keep anyway','^Keep','^Show more','^Open menu$','^More (actions|options)') { $next = $seen | Where-Object { $_.Name -match $want -and $pressed -notcontains $_.Name } | Select-Object -Last 1; if ($next) { break } }
  if (-not $next) { break }
  $pressed += $next.Name; Press $next.R; Shot "keep-$n"
  "keep: pressed '$($next.Name)'; folder: " + ((Get-ChildItem $Down | ForEach-Object Name) -join ', ')
  if (Test-Path "$Down\Hive-Setup.exe") { break }
}
"keep: finished: $(Test-Path "$Down\Hive-Setup.exe"); the way: $($pressed -join ' > ')"
