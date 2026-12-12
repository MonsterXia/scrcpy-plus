"""Build a research copy of StdUtils 1.14 with the local MSVC CRT. Never used by pack."""
import argparse
from pathlib import Path
import runpy
import subprocess
from zipfile import ZipFile


SCRIPT = Path(__file__).resolve().parents[1]
AUDIT = runpy.run_path(str(SCRIPT / "check-nsis-stdutils.py"))
VENDOR = AUDIT["VENDOR"]
CHANGE = "Modified by Scrcpy Plus, 2026-12-13, for the Unicode MSVC runtime trial (LGPL-2.1-or-later)."


def prepare(directory):
    archive = AUDIT["checked"](VENDOR / AUDIT["KIT"], AUDIT["KIT_HASH"])
    directory.mkdir(parents=True, exist_ok=False)
    with ZipFile(archive) as kit:
        kit.extractall(directory)
    project = directory / "Contrib/StdUtils"

    # Keep the original notices and the exact archive separately. Materialize
    # the modified source tree alongside its DLL and link map for inspection.
    def edit(name, transform, encoding="utf-8"):
        path = project / name
        text = path.read_text(encoding=encoding)
        changed = transform(text)
        if changed == text:
            raise ValueError(f"Review project input {name}")
        if name.endswith(".vcxproj"):
            changed = changed.replace("<Project DefaultTargets", f"<!-- {CHANGE} -->\n<Project DefaultTargets")
        else:
            changed = f"// {CHANGE}\n" + changed
        path.write_text(changed, encoding=encoding, newline="\r\n")

    def settings(text):
        return (text.replace("msvcrt_vc6.lib;", "")
                .replace("<IgnoreAllDefaultLibraries>true", "<IgnoreAllDefaultLibraries>false")
                .replace("<EntryPointSymbol>DllMain</EntryPointSymbol>", "<GenerateMapFile>true</GenerateMapFile>")
                .replace("<BufferSecurityCheck>false", "<BufferSecurityCheck>true")
                .replace("<MinimumRequiredVersion>5.0", "<MinimumRequiredVersion>6.0"))

    edit("StdUtils.vcxproj", settings, "utf-8-sig")
    edit("StdUtils.rc", lambda text: text.replace("afxres.h", "winres.h"), "utf-16")
    edit("include/common/msvc_utils.h", lambda text: text[:text.index("#ifdef __cplusplus")] + """\
#include <stdlib.h>
#include <time.h>
#include <limits.h>
#include <stdio.h>
#include <locale.h>
#include <process.h>
#endif
""")
    for name in ("CleanUp", "HashUtils"):
        edit(f"src/{name}.cpp", lambda text: text.replace(
            'extern "C" __declspec(dllimport) void __cdecl abort(void);', '#include <stdlib.h>'))

    # The old CRT's private argument parser is unavailable. The shell returns
    # one contiguous buffer, so the upstream per-argument free loop must go.
    def parameters(text):
        return text[:text.index("//Stdlib")] + """\
#include <shellapi.h>

static int s_argc = 0;
static TCHAR **s_argv = NULL;
static volatile bool s_initialized = false;

static void free_mainargs(void)
{
    MutexLocker locker(&g_pStdUtilsMutex);
    LocalFree(s_argv);
    s_argv = NULL;
    s_argc = 0;
    s_initialized = false;
}

static bool init_mainargs(void)
{
    MutexLocker locker(&g_pStdUtilsMutex);
    if (!s_initialized)
    {
        s_argv = CommandLineToArgvW(GetCommandLineW(), &s_argc);
        if (!s_argv) return false;
        cleanup_register_task(free_mainargs);
        s_initialized = true;
    }
    return true;
}

""" + text[text.index("static bool valid_argname"):]

    edit("src/ParameterParser.cpp", parameters)
    return project


def build(directory):
    tools = runpy.run_path(str(VENDOR / "rebuild-nsis7z.py"))
    compiler = tools["msbuild"]()
    toolset = tools["platform_toolset"](compiler)
    project = prepare(directory.resolve())
    subprocess.run([compiler, "StdUtils.vcxproj", "-nologo", "-verbosity:minimal",
                    "-p:Configuration=Release_Unicode", "-p:Platform=Win32",
                    f"-p:PlatformToolset={toolset}", "-p:WindowsTargetPlatformVersion=10.0",
                    "-p:OutDir=trial/"], cwd=project, check=True)
    result = project / "trial/StdUtils.dll"
    link_map = result.with_suffix(".map").read_bytes().lower()
    if b"msvcrt_vc6" in link_map or b"libcmt:" not in link_map or not result.is_file():
        raise ValueError("Unexpected MSVC CRT trial output")
    print(f"Experimental {toolset} DLL and map: {result.parent}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="new directory for source, build output and map")
    build(parser.parse_args().output)
