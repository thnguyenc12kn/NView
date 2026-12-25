; NView-Setup.exe: bộ cài nhỏ, chứa sẵn ứng dụng, chạy cai-dat.ps1 và hiện tiến trình.
Unicode true
!include MUI2.nsh
!include x64.nsh
!include WinVer.nsh
!include LogicLib.nsh
!include nsDialogs.nsh
!ifndef PS
  !define PS "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
!endif
; FULL: bản đầy đủ, có sẵn mọi thứ, cài không cần mạng
!ifdef FULL
  !define HINT "Bản đầy đủ, không cần mạng. Đợi khoảng một phút."
!else
  !define HINT "Cần có mạng. Lần đầu tải khoảng 240 MB, bạn cứ để cửa sổ này mở."
!endif
Name "NView"
OutFile "${OUT}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
ManifestDPIAware true
BrandingText " "
AutoCloseWindow true
ShowInstDetails nevershow
!define MUI_CUSTOMFUNCTION_ABORT Stay
!define MUI_ICON "${ICON}"
!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"
!insertmacro MUI_PAGE_INSTFILES
Page custom Work
!insertmacro MUI_LANGUAGE "Vietnamese"
Caption "Cài đặt NView"
VIProductVersion "${VER}.0"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "ProductName" "NView"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "FileDescription" "NView Setup"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "FileVersion" "${VER}"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "ProductVersion" "${VER}"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "LegalCopyright" "GPL-3.0-or-later"

Var Bar
Var Line
Var Proc
Var Last

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "NView cần Windows 10 hoặc 11 bản 64-bit."
    Abort
  ${EndIf}
  InitPluginsDir
FunctionEnd

Section
  !insertmacro MUI_HEADER_TEXT "Đang cài NView" "${HINT}"
  SetDetailsPrint none
  SetOutPath "$PLUGINSDIR\nv"
  File /r "${SRC}/*"
  SetOutPath "$TEMP"
SectionEnd

; Chạy cai-dat.ps1 không hiện cửa sổ đen, $Proc = 0 nếu không chạy được
Function Start
  Delete "$PLUGINSDIR\st.ini"
  StrCpy $Proc 0
  StrCpy $Last "Không chạy được PowerShell của Windows."
  ; Bộ cài là 32-bit, phải đi qua Sysnative để gọi PowerShell 64-bit
  StrCpy $3 '"${PS}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\nv\cai-dat.ps1" -StatusFile "$PLUGINSDIR\st.ini"'
  System::Call '*(i 68, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0) p .r1'
  System::Call '*(p 0, p 0, i 0, i 0) p .r2'
  System::Call 'kernel32::CreateProcessW(p 0, w r3, p 0, p 0, i 0, i 0x08000000, p 0, p 0, p r1, p r2) i .r0'
  System::Call '*$2(p .r4, p .r5)'
  System::Free $1
  System::Free $2
  ${If} $0 <> 0
    StrCpy $Proc $4
    StrCpy $Last "Bộ cài dừng giữa chừng."
    System::Call 'kernel32::CloseHandle(p r5)'
  ${EndIf}
FunctionEnd

Function Tick
  StrCpy $6 1
  ${If} $Proc <> 0
    System::Call 'kernel32::WaitForSingleObject(p $Proc, i 0) i .r7'
    ReadINIStr $R4 "$PLUGINSDIR\st.ini" s p
    ReadINIStr $R5 "$PLUGINSDIR\st.ini" s t
    ${If} $R5 != ""
    ${AndIf} $R5 != $Last
      StrCpy $Last $R5
      SendMessage $Bar ${PBM_SETPOS} $R4 0
      ${NSD_SetText} $Line $R5
    ${EndIf}
    ${If} $7 = 258 ; vẫn đang chạy
      Return
    ${EndIf}
    System::Call 'kernel32::GetExitCodeProcess(p $Proc, *i .r6)'
    System::Call 'kernel32::CloseHandle(p $Proc)'
  ${EndIf}
  ${NSD_KillTimer} Tick
  ${If} $6 = 0
    SendMessage $HWNDPARENT 0x408 1 0 ; sang trang sau, tức là đóng
    Return
  ${EndIf}
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Chưa cài được NView.$\r$\n$\r$\n$Last" IDRETRY again
  SetErrorLevel 1
  SendMessage $HWNDPARENT 0x408 1 0
  Return
again:
  Call Start
  ${NSD_CreateTimer} Tick 250
FunctionEnd

Function Work
  !insertmacro MUI_HEADER_TEXT "Đang cài NView" "${HINT}"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 12u 100% 10u "Đang chuẩn bị"
  Pop $Line
  ${NSD_CreateProgressBar} 0 26u 100% 10u ""
  Pop $Bar
  SendMessage $Bar ${PBM_SETRANGE32} 0 100
  ; Không cho đóng giữa chừng
  GetDlgItem $0 $HWNDPARENT 1
  ShowWindow $0 0
  GetDlgItem $0 $HWNDPARENT 2
  ShowWindow $0 0
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 0
  Call Start
  ${NSD_CreateTimer} Tick 250
  nsDialogs::Show
FunctionEnd

Function Stay
  Abort
FunctionEnd
