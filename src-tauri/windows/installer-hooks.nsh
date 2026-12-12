!macro NSIS_HOOK_POSTUNINSTALL
  ; The Tauri uninstaller defines this checkbox state on its confirmation page.
  ; Do not remove credentials during updates. Unattended removal is opt-in via /DELETEAPPDATA.
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    ; CRED_TYPE_GENERIC = 1. The target is fixed; no token is passed or logged.
    System::Call 'advapi32::CredDeleteW(w "Daymark.GoogleCalendar.OAuth", i 1, i 0)i.r0'
    ${If} $0 = 0
      System::Call 'kernel32::GetLastError() i.r1'
      ; ERROR_NOT_FOUND means the user already disconnected Google Calendar.
      ${If} $1 != 1168
        SetErrorLevel 1
        IfSilent CredentialCleanupSilentFailure CredentialCleanupShowWarning
CredentialCleanupShowWarning:
        MessageBox MB_OK|MB_ICONEXCLAMATION|MB_SETFOREGROUND "Daymark was removed, but Windows could not remove its saved Google Calendar sign-in. Remove the Daymark Google Calendar entry from Windows Credential Manager."
        Goto CredentialCleanupDone
CredentialCleanupSilentFailure:
CredentialCleanupDone:
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Tauri's passive/silent uninstall skips the checkbox page. Require an explicit
  ; /DELETEAPPDATA switch before enabling the existing app-data removal branch.
  ${GetOptions} $CMDLINE "/DELETEAPPDATA" $R0
  ${IfNot} ${Errors}
    StrCpy $DeleteAppDataCheckboxState 1
  ${EndIf}
!macroend
