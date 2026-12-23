# Hive-Setup.zip: the finished Hive-Setup.exe in a .zip, beside it.   pwsh build/zip-setup.ps1 [DIR, default dist]
# Edge on Windows holds the bare .exe behind two hidden Keep buttons and lets the .zip through (runs 51300199815, 51301886650).
# Unpacks what it made and fails unless the .zip holds that one file with the same hash.
param([string]$Dir = 'dist')
$ErrorActionPreference = 'Stop'
$exe = Join-Path $Dir 'Hive-Setup.exe'; $zip = Join-Path $Dir 'Hive-Setup.zip'; $out = Join-Path $Dir 'zip-check'
Compress-Archive -LiteralPath $exe -DestinationPath $zip -Force
Expand-Archive -LiteralPath $zip -DestinationPath $out -Force
$in = @(Get-ChildItem $out -Recurse -File)
$a = (Get-FileHash $exe).Hash; $b = if ($in.Count) { (Get-FileHash $in[0].FullName).Hash }
Write-Host "Hive-Setup.exe $((Get-Item $exe).Length) bytes sha256 $a"
Write-Host "Hive-Setup.zip $((Get-Item $zip).Length) bytes, holds: $($in.Name -join ', ') sha256 $b"
Remove-Item -Recurse -Force $out
if ($in.Count -ne 1 -or $in[0].Name -ne 'Hive-Setup.exe' -or $a -ne $b) { Write-Host 'FAILED zip: not the same Hive-Setup.exe'; exit 1 }
Write-Host 'ok zip'
