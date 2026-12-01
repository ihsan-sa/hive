; The app's start-at-login entry goes with the app. An update runs the old uninstaller too, and keeps it.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "cc.ihsan.hive"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "cc.ihsan.hive"
  ${endIf}
!macroend
