; SPDX-License-Identifier: MIT
; app-builder-lib includes StdUtils.nsh before our private include. Redirect
; only the four operations used by its offline, assisted, Unicode installer.
!include "FileFunc.nsh"
!include "UAC.nsh"
!undef StdUtils.TestParameter
!undef StdUtils.GetAllParameters
!undef StdUtils.GetParentPath
!undef StdUtils.ExecShellAsUser
!define StdUtils.TestParameter "!insertmacro ScrcpyHasFlag"
!define StdUtils.GetAllParameters "!insertmacro ScrcpyRawArguments"
!define StdUtils.GetParentPath "!insertmacro ScrcpyParent"
!define StdUtils.ExecShellAsUser "!insertmacro ScrcpyStart"

; Builder uses this macro inside LogicLib conditions. Keep nested LogicLib
; expressions in the function, outside the condition being expanded.
!ifdef BUILD_UNINSTALLER
  !define ScrcpyFlagFunction un.ScrcpyHasFlag
!else
  !define ScrcpyFlagFunction ScrcpyHasFlag
!endif
!macro ScrcpyHasFlag out name
  Push "${name}"
  Call ${ScrcpyFlagFunction}
  Pop ${out}
!macroend

; Compare whole argv entries with / or -- prefixes (and optional =value).
; NSIS StrCmp is case insensitive.
Function ${ScrcpyFlagFunction}
  System::Store S
  Pop $9
  StrCpy $0 "false"
  System::Call 'kernel32::GetCommandLineW()p.r1'
  System::Call 'shell32::CommandLineToArgvW(p r1, *i .r2)p.r3'
  ${If} $3 P<> 0
    StrCpy $4 $3
    StrLen $5 "$9="
    ${While} $2 > 1
      IntOp $2 $2 - 1
      IntOp $4 $4 + ${NSIS_PTR_SIZE}
      ; argv entries point to NUL-terminated strings, not fixed-size arrays.
      ; Use the bounded string copy from the locked multiUser.nsh template.
      System::Call '*$4(p .r6)'
      System::Call 'kernel32::lstrcpynW(w .r7, p r6, i ${NSIS_MAX_STRLEN})p.r8'
      ${If} $8 P= 0
        ${Break}
      ${EndIf}
      ; Both installer and uninstaller directory arguments consume the tail.
      StrCpy $8 $7 3
      ${If} $8 == "/D="
      ${OrIf} $8 == "_?="
        ${Break}
      ${EndIf}
      StrCpy $8 $7 2
      ${If} $8 == "--"
        StrCpy $7 $7 "" 2
      ${Else}
        StrCpy $8 $7 1
        ${If} $8 != "/"
          ${Continue}
        ${EndIf}
        StrCpy $7 $7 "" 1
      ${EndIf}
      StrCpy $8 $7 $5
      ${If} $7 == $9
      ${OrIf} $8 == "$9="
        StrCpy $0 "true"
        ${Break}
      ${EndIf}
    ${EndWhile}
    System::Call 'kernel32::LocalFree(p r3)'
  ${EndIf}
  Push $0
  System::Store L
FunctionEnd

; NSIS removes /D= from its parsed parameters. The upstream directory
; selection macro needs the full tail, including unquoted spaces.
!macro ScrcpyRawArguments out offset
  !if "${offset}" != "0"
    !error "Review unexpected parameter offset"
  !endif
  System::Call 'kernel32::GetCommandLineW()p.s'
  System::Call 'shlwapi::PathGetArgsW(p s)w.s'
  Pop ${out}
!macroend

!macro ScrcpyParent out file
  ${GetParent} "${file}" ${out}
!macroend

!macro ScrcpyStart out file verb args
  !if "${verb}" != "open"
    !error "Review new launch verb"
  !endif
  System::Store S
  StrCpy $1 "${args}"
  StrCpy $2 "${file}"
  StrCpy $0 "einval"
  ${If} $2 != ""
    ClearErrors
    ${If} ${UAC_IsInnerInstance}
      ; The outer installer owns the user's shell. The UAC helper synchronizes
      ; ordinary registers, not the builder's named $launchLink variable.
      !insertmacro UAC_AsUser_ExecShell "open" "$2" "$1" "" SW_SHOWNORMAL
    ${ElseIf} ${UAC_IsAdmin}
      Call ScrcpyStartFromDesktop
    ${Else}
      ExecShell "open" "$2" "$1"
    ${EndIf}
    ${If} ${Errors}
      StrCpy $0 "error"
    ${Else}
      StrCpy $0 "ok"
    ${EndIf}
  ${EndIf}
  Push $0
  System::Store L
  Pop ${out}
!macroend

!ifndef BUILD_UNINSTALLER
; A setup started as administrator has no outer user instance. Ask the
; desktop Shell to open the selected link. Do not fall back to elevated
; execution if the interactive desktop is unavailable. See the Windows SDK
; IShellWindows, IShellBrowser, IShellView and IShellDispatch2 interfaces.
; Input $2 = shortcut or executable, $1 = empty or --updated.
Function ScrcpyStartFromDesktop
  System::Call 'ole32::CoCreateInstance(g "{9BA05972-F6A8-11CF-A442-00A0C90A8F39}",p 0,i 4,g "{85CB6900-4D95-11CF-960C-0080C7F4EE85}",*p .r3)i.r0'
  StrCmp $0 0 0 failed
  ; IShellWindows::FindWindowSW(CSIDL_DESKTOP, SWC_DESKTOP, SWFO_NEEDDISPATCH)
  System::Call '*(i 3,i 0,l 0)p.r4'
  System::Call '*(l 0,l 0)p.r5'
  System::Call '$3->15(p r4,p r5,i 8,*i .r6,i 1,*p .r7)i.r0'
  System::Free $5
  System::Free $4
  ${IUnknown::Release} $3 ""
  StrCmp $0 0 0 failed
  ${IUnknown::QueryInterface} $7 '("{6D5140C1-7436-11CE-8034-00AA006009FA}",.r3).r0'
  ${IUnknown::Release} $7 ""
  StrCmp $0 0 0 failed
  ; IServiceProvider::QueryService(SID_STopLevelBrowser, IID_IShellBrowser)
  System::Call '$3->3(g "{4C96BE40-915C-11CF-99D3-00AA004AE837}",g "{000214E2-0000-0000-C000-000000000046}",*p .r4)i.r0'
  ${IUnknown::Release} $3 ""
  StrCmp $0 0 0 failed
  ; QueryActiveShellView, GetItemObject(SVGIO_BACKGROUND), get_Application.
  System::Call '$4->15(*p .r3)i.r0'
  ${IUnknown::Release} $4 ""
  StrCmp $0 0 0 failed
  System::Call '$3->15(i 0,g "{00020400-0000-0000-C000-000000000046}",*p .r7)i.r0'
  ${IUnknown::Release} $3 ""
  StrCmp $0 0 0 failed
  ${IUnknown::QueryInterface} $7 '("{E7A1AF80-4D96-11CF-960C-0080C7F4EE85}",.r4).r0'
  ${IUnknown::Release} $7 ""
  StrCmp $0 0 0 failed
  System::Call '$4->7(*p .r3)i.r0'
  ${IUnknown::Release} $4 ""
  StrCmp $0 0 0 failed
  ${IUnknown::QueryInterface} $3 '("{A4C6892C-3BA9-11D2-9DEA-00C04FB16162}",.r4).r0'
  ${IUnknown::Release} $3 ""
  StrCmp $0 0 0 failed
  ; ShellExecute takes a BSTR and four by-value VARIANTs on x86.
  System::Call 'oleaut32::SysAllocString(w r2)p.r5'
  System::Call 'oleaut32::SysAllocString(w r1)p.r6'
  System::Call '$4->31(p r5,i 8,i 0,p r6,i 0,l 0,l 0,l 0,l 0,l 0,l 0)i.r0'
  System::Call 'oleaut32::SysFreeString(p r6)'
  System::Call 'oleaut32::SysFreeString(p r5)'
  ${IUnknown::Release} $4 ""
  StrCmp $0 0 0 failed
  ClearErrors
  Return
  failed:
  SetErrors
FunctionEnd
!endif
