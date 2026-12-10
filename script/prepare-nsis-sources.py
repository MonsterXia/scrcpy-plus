"""Recreate the two installed source ZIPs from the pinned upstream downloads."""
import argparse
import csv
import hashlib
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


NOTICES = Path(__file__).resolve().parents[1] / "vendor/nsis"


def source_zip(path, members):
    with tempfile.TemporaryDirectory(dir=path.parent) as temporary:
        staged = Path(temporary) / path.name
        with ZipFile(staged, "w") as archive:
            for name, data in sorted(members.items()):
                entry = ZipInfo(name)
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
        staged.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("downloads", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with (NOTICES / "sources.tsv").open() as stream:
        hashes = {r["archive"]: r["sha256"] for r in csv.DictReader(stream, delimiter="\t")}

    def checked(name):
        path = args.downloads / name
        if hashlib.sha256(path.read_bytes()).hexdigest() != hashes[name]:
            raise ValueError(f"Upstream SHA-256 mismatch for {name}")
        return path

    args.output.mkdir(exist_ok=True, parents=True)
    std = {}
    with tarfile.open(checked("StdUtils.2018-10-27.sources.tbz2")) as source:
        for entry in source:
            if entry.isfile() and (entry.name.startswith(("Contrib/StdUtils/", "Include/"))
                                   or entry.name in {"LGPL.txt", "LGPL_CLARIFICATION.txt", "ReadMe.txt"}):
                # Date.exe and Zip.exe package upstream releases. MSBuild only
                # needs the project, resources, source, headers and link inputs.
                if entry.name.endswith(".lib") and not entry.name.endswith("/nsis_pluginapi_unicode.lib"):
                    continue
                if "/utils/" not in entry.name and not entry.name.endswith((".aps", ".user")):
                    std[entry.name] = source.extractfile(entry).read()
    # StdUtils links the Unicode NSIS plug-in API as a prebuilt .lib.
    with ZipFile(checked("nsis-2.46-Unicode-src.zip")) as api:
        for name in ("Contrib/ExDLL/pluginapi.c", "Contrib/ExDLL/pluginapi.h",
                     "Contrib/ExDLL/nsis_tchar.h", "Contrib/ExDLL/SConscript",
                     "Source/exehead/api.h", "Unicode/COPYING"):
            std["Unicode-NSIS-2.46/" + name] = api.read(name)
    source_zip(args.output / "StdUtils-1.14-source.zip", std)

    seven_zip = shutil.which("7zz") or shutil.which("7z")
    if not seven_zip:
        raise RuntimeError("7-Zip is required for the upstream SDK")
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        subprocess.run([seven_zip, "x", str(checked("Nsis7z_19.00.7z")), f"-o{root}",
                        "Contrib/nsis7z"], check=True, stdout=subprocess.DEVNULL)
        project = root / "Contrib/nsis7z"
        subprocess.run([seven_zip, "x", str(checked("lzma1900.7z")), f"-o{project}",
                        "C", "CPP"], check=True, stdout=subprocess.DEVNULL)
        source_zip(args.output / "nsis7z-19.00-source.zip",
                   {p.relative_to(project).as_posix(): p.read_bytes()
                    for p in project.rglob("*") if p.is_file()})


if __name__ == "__main__":
    main()
