@echo off
setlocal
rem Run from an x64 Native Tools Command Prompt. No registration or installation.
if /i not "%VSCMD_ARG_TGT_ARCH%"=="x64" exit /b 2
if "%~1"=="" exit /b 2
if not exist "%~f1" mkdir "%~f1" || exit /b 1
pushd "%~f1" || exit /b 1
set "flags=/nologo /std:c++17 /EHsc /W4 /WX /MT /O2 /guard:cf"
set "libs=mfplat.lib mfuuid.lib mfsensorgroup.lib ole32.lib /guard:cf"
cl %flags% /LD "%~dp0source.cpp" /link %libs% /out:CameraSource.dll || goto failed
cl %flags% "%~dp0host.cpp" /link %libs% advapi32.lib /out:CameraHost.exe || goto failed
cl %flags% "%~dp0source-test.cpp" /link %libs% /out:source-test.exe || goto failed
cl %flags% "%~dp0host-test.cpp" /link %libs% /out:host-test.exe || goto failed
host-test.exe || goto failed
source-test.exe "%CD%\CameraSource.dll" || goto failed
popd
exit /b 0
:failed
popd
exit /b 1
