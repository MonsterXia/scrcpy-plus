"""Build the Scrcpy Plus x86 Unicode extractor from the bundled Nsis7z source."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
SOURCE_SHA256 = "c3f2e0e04568823d7ea869bafee69c66ea8298abd8ca50d39d1f86cf92d28415"


def msbuild():
    executable = shutil.which("MSBuild.exe")
    if executable:
        return executable
    vswhere = shutil.which("vswhere.exe")
    if not vswhere:
        program_files = os.environ.get("ProgramFiles(x86)") or os.environ.get("ProgramFiles")
        if program_files:
            installed = Path(program_files) / "Microsoft Visual Studio/Installer/vswhere.exe"
            if installed.is_file():
                vswhere = str(installed)
    if vswhere:
        location = subprocess.check_output([
            vswhere, "-latest", "-products", "*", "-requires",
            "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-find", r"MSBuild\**\Bin\MSBuild.exe",
            "-utf8",
        ], encoding="utf-8-sig").splitlines()
        if location:
            return location[0]
    raise RuntimeError("Install Visual Studio Build Tools with MSBuild, C++ x86/x64 tools and a Windows SDK, "
                       "or run from a configured Developer Command Prompt")


def platform_toolset(compiler):
    version = subprocess.check_output([compiler, "-nologo", "-version"], encoding="utf-8-sig").strip()
    major = version.split(".", 1)[0]
    toolset = {"15": "v141", "16": "v142", "17": "v143", "18": "v145"}.get(major)
    if not toolset:
        raise RuntimeError(f"Unsupported MSBuild version for Nsis7z: {version}")
    return toolset


def build(output):
    archive = HERE / "nsis7z-19.00-source.zip"
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Unexpected Nsis7z source archive")
    compiler = msbuild()
    toolset = platform_toolset(compiler)
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        with zipfile.ZipFile(archive) as source:
            source.extractall(root)
        subprocess.run(["git", "-c", "core.autocrlf=false", "apply", "--whitespace=nowarn", str(HERE / "nsis7z-local-rebuild.patch")],
                       cwd=root, check=True)
        project = root / "CPP/7zip/Bundles/Nsis7z/Nsis7z.vcxproj"
        # MSBuild can default this legacy project to v100 when no toolset is specified.
        subprocess.run([compiler, str(project), "-nologo", "-verbosity:minimal",
                        "-p:Configuration=Release Unicode", "-p:Platform=Win32",
                        f"-p:PlatformToolset={toolset}",
                        "-p:WindowsTargetPlatformVersion=10.0", "-p:OutDir=rebuilt/"],
                       cwd=project.parent, check=True)
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(project.parent / "rebuilt/nsis7z.dll", output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    try:
        build(parser.parse_args().output)
    except RuntimeError as error:
        parser.exit(1, f"{error}\n")
