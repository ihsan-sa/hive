# Can this machine show and remember a toast at all? One minute, no Hive.
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
$src = Get-Content -Raw -Encoding UTF8 cand.ps1
$m = [regex]::Match($src, '(?s)"function Show-Notice \{",.*?\r?\n    "\}",')
$fn = Invoke-Expression ("@(" + $m.Value.TrimEnd(',') + ") -join [char]10")
$fn = $fn -replace '\} catch \{ \}', '} catch { Write-Host "RESULT toast failed: $_" }'
Write-Host $fn
Invoke-Expression $fn
Show-Notice; Start-Sleep 5
$h = @([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($app))
Write-Host "RESULT toast | kept by Windows: $($h.Count)"
$h | ForEach-Object { Write-Host "RESULT toast says | $($_.Content.GetXml())" }
Write-Host "RESULT toast | setting: $([Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Setting | Out-String)"
exit 0
