; SPDX-License-Identifier: MIT
; No install actions. Run with --updated /currentuser /D=C:\Path With Spaces
Unicode true
RequestExecutionLevel user
SilentInstall silent
Name "StdUtils probe"
OutFile "${OUT}"
!addplugindir /x86-unicode "${PLUGIN}"
!include "${HEADER}"
!ifdef HELPERS
  !addincludedir "${HEADERS}"
  !include "LogicLib.nsh"
  !include "Win\COM.nsh"
  !include "${HELPERS}"
!endif

Section
!ifdef HELPERS
  ; Exercise the same silent all-users arguments used by the hosted runner.
  ; Read the flags repeatedly as the assisted installer does. No install actions.
  ${StdUtils.GetAllParameters} $0 "0"
  ${If} $0 == "/S /allusers  /D=C:\Fixture App With Spaces"
    SetErrorLevel 25
    StrCpy $8 0
    ${While} $8 < 20
      ${StdUtils.TestParameter} $R9 "allusers"
      StrCmp $R9 "true" 0 failed
      ${StdUtils.TestParameter} $R9 "updated"
      StrCmp $R9 "false" 0 failed
      ${StdUtils.TestParameter} $R9 "currentuser"
      StrCmp $R9 "false" 0 failed
      ${StdUtils.TestParameter} $R9 "force-run"
      StrCmp $R9 "false" 0 failed
      IntOp $8 $8 + 1
    ${EndWhile}
    SetErrorLevel 0
    Goto failed
  ${EndIf}
  ; Only the parent may request a launch. Its child just records the flag
  ; in the private probe directory and exits, even if arguments are lost.
  ${StdUtils.TestParameter} $0 "probe-child"
  ${If} $0 == "true"
    SetErrorLevel 20
    ${StdUtils.TestParameter} $0 "updated"
    StrCmp $0 "true" 0 failed
    FileOpen $0 "$EXEDIR\child.tmp" w
    FileWrite $0 "updated"
    FileClose $0
    Rename "$EXEDIR\child.tmp" "$EXEDIR\child.ok"
    SetErrorLevel 0
    Goto failed
  ${EndIf}
  ${StdUtils.TestParameter} $0 "probe-launch"
  ${If} $0 == "true"
    SetErrorLevel 23
    StrCpy $1 "--updated --probe-child"
    ${StdUtils.ExecShellAsUser} $0 "$EXEPATH" "open" "$1"
    StrCmp $0 "ok" 0 failed
    SetErrorLevel 0
    Goto failed
  ${EndIf}
  ${StdUtils.TestParameter} $0 "probe-desktop"
  ${If} $0 == "true"
    SetErrorLevel 21
    StrCpy $1 "--updated --probe-child"
    StrCpy $2 "$EXEPATH"
    Call ScrcpyStartFromDesktop
    IfErrors failed
    SetErrorLevel 0
    Goto failed
  ${EndIf}
  ${StdUtils.TestParameter} $0 "probe-edge"
  ${If} $0 == "true"
    SetErrorLevel 22
    Push "stack"
    StrCpy $9 "register"
    ${StdUtils.TestParameter} $0 "updated"
    StrCmp $0 "true" 0 failed
    ${StdUtils.TestParameter} $0 "currentuser"
    StrCmp $0 "true" 0 failed
    ${StdUtils.TestParameter} $0 "allusers"
    StrCmp $0 "false" 0 failed
    ${StdUtils.TestParameter} $0 "delete-app-data"
    StrCmp $0 "false" 0 failed
    StrCmp $9 "register" 0 failed
    Pop $0
    StrCmp $0 "stack" 0 failed
    SetErrorLevel 0
    Goto failed
  ${EndIf}
  ${StdUtils.TestParameter} $R9 "probe-flags"
  ${If} $R9 == "true"
    SetErrorLevel 24
    ${StdUtils.TestParameter} $R9 "allusers"
    StrCmp $R9 "true" 0 failed
    ${StdUtils.TestParameter} $R9 "currentuser"
    StrCmp $R9 "false" 0 failed
    ${StdUtils.TestParameter} $R9 "keep-shortcuts"
    StrCmp $R9 "true" 0 failed
    ${StdUtils.TestParameter} $R9 "no-desktop-shortcut"
    StrCmp $R9 "true" 0 failed
    ${StdUtils.TestParameter} $R9 "delete-app-data"
    StrCmp $R9 "true" 0 failed
    ${StdUtils.TestParameter} $R9 "force-run"
    StrCmp $R9 "true" 0 failed
    SetErrorLevel 0
    Goto failed
  ${EndIf}
!endif
  SetErrorLevel 11
  ${StdUtils.TestParameter} $0 "updated"
  StrCmp $0 "true" 0 failed
  SetErrorLevel 12
  ${StdUtils.TestParameter} $0 "currentuser"
  StrCmp $0 "true" 0 failed
  SetErrorLevel 13
  ${StdUtils.TestParameter} $0 "allusers"
  StrCmp $0 "false" 0 failed
  SetErrorLevel 14
  ${StdUtils.GetAllParameters} $0 "0"
  StrCmp $0 "--updated /currentuser /D=C:\Path With Spaces" 0 failed
  SetErrorLevel 15
  ${StdUtils.GetParentPath} $0 "C:\Path With Spaces\Example.7z"
  StrCmp $0 "C:\Path With Spaces" 0 failed
  SetErrorLevel 16
  ${StdUtils.ExecShellAsUser} $0 "" "open" ""
  StrCmp $0 "einval" 0 failed
  SetErrorLevel 0
  failed:
SectionEnd
