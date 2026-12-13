; SPDX-License-Identifier: MIT
; This include lives in the private electron-builder template copy.
!cd "${__FILEDIR__}"
!addplugindir /x86-unicode "${__FILEDIR__}/plugins"
!include LogicLib.nsh
!include Win\COM.nsh
!include Win\Propkey.nsh
!include "installer-helpers.nsh"

; SHGetPropertyStoreFromParsingName opens the existing .lnk for an in-place
; metadata edit. The Shell retains its path, arguments, icon and description.
!macro ScrcpySetLnkAUMI link appID
  System::Store S
  System::Call 'shell32::SHGetPropertyStoreFromParsingName(w "${link}", p 0, i 2, g "${IID_IPropertyStore}", *p .r0)i.r1'
  ${If} $1 = 0
    System::Call '*${SYSSTRUCT_PROPERTYKEY}(${PKEY_AppUserModel_ID})p.r2'
    System::Call '*(&w${NSIS_MAX_STRLEN} "${appID}")p.r3'
    System::Call '*(&i2 ${VT_LPWSTR}, &i6 0, p r3, i 0)p.r4'
    ${IPropertyStore::SetValue} $0 '($2,$4).r1'
    ${If} $1 = 0
      ${IPropertyStore::Commit} $0 '().r1'
    ${EndIf}
    System::Free $4
    System::Free $3
    System::Free $2
    ${IUnknown::Release} $0 ""
  ${EndIf}
  System::Store L
!macroend

!macro ScrcpyUninstShortcut link
  System::Store S
  System::Call 'shell32::SHCreateItemFromParsingName(w "${link}", p 0, g "${IID_IShellItem}", *p .r0)i.r1'
  ${If} $1 = 0
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_StartMenuPin} ${IID_IStartMenuPinnedList} r2 .r1
    ${If} $1 = 0
      ${IStartMenuPinnedList::RemoveFromList} $2 '($0)'
      ${IUnknown::Release} $2 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  System::Store L
!macroend

; COM interfaces introduced with the Windows 7 Jump List API.
!define ScrcpyCLSID_ApplicationDestinations {86c14003-4d6b-4ef3-a7b4-0506663b2e68}
!define ScrcpyIID_IApplicationDestinations {12337d35-94c6-48a0-bce7-6a9c69d4d600}
!define ScrcpyCLSID_DestinationList {77f10cf0-3db5-4966-b520-b7c54fd35ed6}
!define ScrcpyIID_ICustomDestinationList {6332debf-87b5-4670-90c0-5e57b408a49e}
${NSISCOMIFACEDECL}IApplicationDestinations SetAppID 3 (w)i
${NSISCOMIFACEDECL}IApplicationDestinations RemoveAllDestinations 5 ()i
${NSISCOMIFACEDECL}ICustomDestinationList DeleteList 10 (w)i

!macro ScrcpyUninstAppUserModelId appID
  System::Store S
  !insertmacro ComHlpr_CreateInProcInstance ${ScrcpyCLSID_ApplicationDestinations} ${ScrcpyIID_IApplicationDestinations} r0 .r1
  ${If} $1 = 0
    ${IApplicationDestinations::SetAppID} $0 '("${appID}").r1'
    ${If} $1 = 0
      ${IApplicationDestinations::RemoveAllDestinations} $0 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  !insertmacro ComHlpr_CreateInProcInstance ${ScrcpyCLSID_DestinationList} ${ScrcpyIID_ICustomDestinationList} r0 .r1
  ${If} $1 = 0
    ${ICustomDestinationList::DeleteList} $0 '("${appID}")'
    ${IUnknown::Release} $0 ""
  ${EndIf}
  System::Store L
!macroend
