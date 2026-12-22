; Remove "Start when I log in" on a real uninstall, but keep it through updates.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "RestYourEyes"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "RestYourEyes"
  ${endIf}
!macroend
