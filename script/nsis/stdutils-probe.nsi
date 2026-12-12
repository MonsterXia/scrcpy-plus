; SPDX-License-Identifier: MIT
; No install actions. Run with --updated /currentuser /D=C:\Path With Spaces
Unicode true
RequestExecutionLevel user
SilentInstall silent
Name "StdUtils probe"
OutFile "${OUT}"
!addplugindir /x86-unicode "${PLUGIN}"
!include "${HEADER}"

Section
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
