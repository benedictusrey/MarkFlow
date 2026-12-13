; MarkFlow installer hooks (Tauri NSIS). Plain text stays with the app the user already has: `.txt` is not
; associated. MarkFlow is only offered in its "Open with" list, so choosing it there (once, or "Always") is the
; user's opt-in. The uninstaller takes the offer back.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\.txt\OpenWithProgids" "MarkFlow.Markdown" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\Classes\.txt\OpenWithProgids" "MarkFlow.Markdown"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
