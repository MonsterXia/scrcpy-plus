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
    vswhere = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft Visual Studio/Installer/vswhere.exe"
    location = subprocess.check_output([
        str(vswhere), "-latest", "-products", "*", "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-find", r"MSBuild\**\Bin\MSBuild.exe",
        "-utf8",
    ], encoding="utf-8-sig").splitlines()
    if not location:
        raise RuntimeError("Install MSBuild and Visual C++ x86/x64 build tools")
    return location[0]


def build(output):
    archive = HERE / "nsis7z-19.00-source.zip"
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Unexpected Nsis7z source archive")
    compiler = msbuild()
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        with zipfile.ZipFile(archive) as source:
            source.extractall(root)
        subprocess.run(["git", "-c", "core.autocrlf=false", "apply", "--whitespace=nowarn", str(HERE / "nsis7z-local-rebuild.patch")],
                       cwd=root, check=True)
        project = root / "CPP/7zip/Bundles/Nsis7z/Nsis7z.vcxproj"
        # Let the selected Visual Studio installation choose its native VC toolset.
        project.write_bytes(project.read_bytes().replace(b"<PlatformToolset>v141</PlatformToolset>", b""))
        subprocess.run([compiler, str(project), "-nologo", "-verbosity:minimal",
                        "-p:Configuration=Release Unicode", "-p:Platform=Win32",
                        "-p:WindowsTargetPlatformVersion=10.0", "-p:OutDir=rebuilt/"],
                       cwd=project.parent, check=True)
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(project.parent / "rebuilt/nsis7z.dll", output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    build(parser.parse_args().output)
