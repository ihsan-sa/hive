# The downloaded .zip is open in File Explorer: double-click Hive-Setup inside it with the real mouse, then press the way
# through each window Windows puts up until Hive Setup shows. Prints every window's words, the buttons it offers and each
# press, with a screenshot of each. winzip.ps1 <shots folder> <name prefix>
param($Shots, $Tag)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public class M { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,UIntPtr e); }'
$A = [Windows.Automation.AutomationElement]; $T = [Windows.Automation.TreeScope]; $Any = [Windows.Automation.Condition]::TrueCondition
function Shot($n) { $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save("$Shots\$Tag-$n.png") }
function Wins { foreach ($w in $A::RootElement.FindAll($T::Children, $Any)) { try { $c = $w.Current; [pscustomobject]@{ El = $w; Id = $c.NativeWindowHandle; Name = $c.Name; Class = $c.ClassName; Proc = (Get-Process -Id $c.ProcessId -ErrorAction SilentlyContinue).Name } } catch { } } }
function Parts($w) { foreach ($e in $w.FindAll($T::Descendants, $Any)) { try { $c = $e.Current; if ($c.Name -and -not $c.IsOffscreen -and $c.BoundingRectangle.Width -gt 0) { [pscustomobject]@{ Name = $c.Name; Kind = $c.ControlType.ProgrammaticName -replace 'ControlType.',''; R = $c.BoundingRectangle } } } catch { } } }
function Click($r, $times) {
  [void][M]::SetCursorPos([int]($r.X + [Math]::Min(60, $r.Width / 2)), [int]($r.Y + $r.Height / 2)); Start-Sleep 1
  for ($k = 0; $k -lt $times; $k++) { [M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [M]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 90 }
}
$zip = Wins | Where-Object { $_.Class -eq 'CabinetWClass' -and $_.Name -match '^Hive-Setup' } | Select-Object -First 1
if (-not $zip) { 'zip: no File Explorer window on the .zip'; Shot 'none'; exit }
$item = Parts $zip.El | Where-Object { $_.Name -match '^Hive-Setup(\.exe)?$' -and $_.Kind -match 'ListItem|DataItem' } | Select-Object -First 1
if (-not $item) { 'zip: Hive-Setup is not listed in the window'; Shot 'none'; exit }
$before = @(Wins | ForEach-Object Id)
$pressed = @("double-click $($item.Name)"); Click $item.R 2
$end = 'nothing more came up in 60 s'; $said = @{}; $quiet = 0
for ($n = 1; $quiet -lt 30 -and $n -le 60; $n++) {
  Start-Sleep 2; $quiet++
  $new = @(Wins | Where-Object { $before -notcontains $_.Id })
  $setup = $new | Where-Object { $_.Name -match '^Hive Setup' } | Select-Object -First 1
  if ($setup) { $end = "Hive Setup is open (window '$($setup.Name)', process $($setup.Proc))"; break }
  foreach ($w in $new) {
    $parts = @(Parts $w.El); $words = (($parts | ForEach-Object { "$($_.Name) [$($_.Kind)]" } | Select-Object -Unique) -join ' | ')
    if ($words -and $said[$w.Id] -ne $words) { $said[$w.Id] = $words; "zip: window '$($w.Name)' ($($w.Proc), $($w.Class)): $words"; Shot "step-$($pressed.Count)" }
    $go = $null
    foreach ($want in '^Run anyway','^More info','^Run$','^Yes$') { $go = $parts | Where-Object { $_.Name -match $want -and $_.Kind -match 'Button|Hyperlink|Text' -and $pressed -notcontains $_.Name } | Select-Object -Last 1; if ($go) { break } }
    if ($go) { $pressed += $go.Name; Click $go.R 1; "zip: pressed '$($go.Name)'"; $quiet = 0; break }
  }
}
Shot 'end'
"zip: $end; presses after the .zip is open: $($pressed.Count) ($($pressed -join ' > '))"
