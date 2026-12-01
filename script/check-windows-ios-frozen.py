"""Exercise the unpacked Windows iOS helper against an empty local USB mux."""
import argparse
import json
import os
import plistlib
import socket
import struct
import subprocess
from pathlib import Path


HEADER = struct.Struct("<4I")
TIMEOUT = 15


def reply_to_list_devices(listener):
    connection, _ = listener.accept()
    with connection, connection.makefile("rb") as request:
        connection.settimeout(TIMEOUT)
        length, version, kind, tag = HEADER.unpack(request.read(HEADER.size))
        if not HEADER.size < length <= 65536 or (version, kind) != (1, 8):
            raise ValueError("Invalid usbmux plist header")
        body = request.read(length - HEADER.size)
        if len(body) != length - HEADER.size or plistlib.loads(body).get("MessageType") != "ListDevices":
            raise ValueError("Expected a complete usbmux ListDevices request")
        reply = plistlib.dumps({"DeviceList": []})
        connection.sendall(HEADER.pack(HEADER.size + len(reply), 1, 8, tag) + reply)


def check(executable, environment, listener, op, args, expected_error):
    message = json.dumps({"op": op, "udid": "0123456789abcdef"}).encode() + b"\n"
    with subprocess.Popen(
        [executable, *args], cwd=executable.parent, env=environment,
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    ) as process:
        try:
            process.stdin.write(message)
            process.stdin.flush()
            reply_to_list_devices(listener)
            stdout, stderr = process.communicate(timeout=TIMEOUT)
        finally:
            if process.poll() is None:
                process.kill()
                process.communicate()
    if process.returncode != 1 or json.loads(stdout).get("error") != expected_error:
        raise RuntimeError(f"{op}: exit={process.returncode} stdout={stdout!r} stderr={stderr!r}")
    return {"op": op, "request": "ListDevices", "reply": json.loads(stdout), "exit": process.returncode}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("unpacked", type=Path, help="application directory extracted from the Windows installer")
    args = parser.parse_args()
    if os.name != "nt":
        parser.error("the frozen helper requires Windows")
    executable = (args.unpacked / "resources/ios-provisioning/device/ios-device.exe").resolve(strict=True)
    env = os.environ.copy()
    for name in ("PYTHONHOME", "PYTHONPATH", "VIRTUAL_ENV", "CONDA_PREFIX"):
        env.pop(name, None)
    env["PATH"] = str(Path(os.environ["SystemRoot"]) / "System32")
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        listener.bind(("127.0.0.1", 27015))
        listener.listen()
        listener.settimeout(TIMEOUT)
        cases = [
            check(executable, env, listener, "inspect", [], "device-unavailable"),
            check(executable, env, listener, "apps", ["--workspace"], "disconnected"),
        ]
    print(json.dumps({"fixture": "empty usbmux device list", "cases": cases}, indent=2))


if __name__ == "__main__":
    main()
