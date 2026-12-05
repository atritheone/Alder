"""Local Native Messaging connector. This file also runs as a standalone script."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
from struct import pack, unpack
import sys
import urllib.error
import urllib.request

HOST = "org.alder.reader"
MAX_REQUEST = 96 * 1024
MAX_RESPONSE = 768 * 1024
DIRECTORY = Path(__file__).resolve().parent


def identity(directory):
    manifest = json.loads((directory / "extension" / "manifest.json").read_text("utf-8"))
    key = base64.b64decode(manifest["key"], validate=True)
    return hashlib.sha256(key).hexdigest()[:32].translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))


def registration(platform, home, env, name=HOST):
    if platform == "win32":
        return fr"Software\Google\Chrome\NativeMessagingHosts\{name}"
    if platform == "darwin":
        directory = home / "Library" / "Application Support" / "Google" / "Chrome"
    elif platform.startswith("linux"):
        directory = Path(env.get("CHROME_CONFIG_HOME") or env.get("XDG_CONFIG_HOME") or home / ".config") / "google-chrome"
    else:
        raise ValueError("Alder Chrome Reader supports Windows, macOS and Linux.")
    directory = Path(env.get("CHROME_USER_DATA_DIR") or directory)
    return directory / "NativeMessagingHosts" / (name + ".json")


def registration_for_host(name):
    if not re.fullmatch(r"org\.alder\.reader(?:\.test[a-f0-9]+)?", name):
        raise ValueError("Invalid Alder reader host name.")
    return registration(sys.platform, Path.home(), os.environ, name)


def configure(directory, name=HOST, register=True):
    destination = registration_for_host(name)
    descriptor = directory / "host-manifest.json"
    python = str(Path(sys.executable).absolute())
    script = str(directory / "host.py")
    if sys.platform == "win32":
        launcher = directory / "reader.cmd"
        python, script = (value.replace("%", "%%") for value in (python, script))
        launcher.write_bytes(f'@echo off\r\nchcp 65001 >nul\r\nsetlocal DisableDelayedExpansion\r\n"{python}" -I -B "{script}" "%~1"\r\n'.encode("utf-8"))
    else:
        launcher = directory / "reader"
        launcher.write_text(f'#!/bin/sh\nexec {shlex.quote(python)} -I -B {shlex.quote(script)} "$@"\n', encoding="utf-8")
        launcher.chmod(0o700)
    content = json.dumps({
        "name": name, "description": "Alder local web reader", "path": str(launcher),
        "type": "stdio", "allowed_origins": [f"chrome-extension://{identity(directory)}/"],
    }, indent=2)
    descriptor.write_text(content, encoding="utf-8")
    if register:
        if sys.platform == "win32":
            import winreg
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, destination) as key:
                winreg.SetValueEx(key, "", 0, winreg.REG_SZ, str(descriptor))
        else:
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_text(content, encoding="utf-8")
    (directory / "enabled").touch()


def disable(directory, name=HOST, register=True):
    destination = registration_for_host(name)
    (directory / "enabled").unlink(missing_ok=True)
    if not register:
        return
    try:
        if sys.platform == "win32":
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, destination) as key:
                value, _ = winreg.QueryValueEx(key, "")
            if Path(value) == directory / "host-manifest.json":
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, destination)
        else:
            content = json.loads(destination.read_text("utf-8"))
            if content.get("path") == str(directory / "reader"):
                destination.unlink(missing_ok=True)
    except FileNotFoundError:
        pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def forward(directory, client, data, opener):
    details = json.loads((directory / "connection.json").read_text("utf-8"))
    port, token = details["port"], details["token"]
    if type(port) is not int or not 1 <= port <= 65535 or not re.fullmatch(r"[a-f0-9]{64}", token):
        raise ValueError("Invalid desktop connection.")
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/reader",
        data=json.dumps({"client": client, "data": data}, ensure_ascii=False).encode("utf-8"),
        headers={"Authorization": token, "Content-Type": "application/json"},
    )
    with opener.open(request, timeout=12) as response:
        body = response.read(MAX_RESPONSE + 1)
    if len(body) > MAX_RESPONSE:
        raise ValueError("Alder sent an oversized response.")
    return body


def serve(directory, origin, stdin, stdout):
    if origin != f"chrome-extension://{identity(directory)}/":
        return
    client = secrets.token_hex(16)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        while prefix := stdin.read(4):
            if len(prefix) != 4:
                return
            (length,) = unpack("=I", prefix)
            if not 1 <= length <= MAX_REQUEST:
                return
            payload = stdin.read(length)
            if len(payload) != length:
                return
            relay_id = None
            try:
                message = json.loads(payload)
                relay_id = message["id"]
                if type(relay_id) is not int or not 1 <= relay_id <= 2**53 - 1:
                    return
                body = forward(directory, client, message["data"], opener)
                reply = {"id": relay_id, **json.loads(body)}
            except (OSError, KeyError, ValueError, TypeError):
                reply = {"id": relay_id, "error": "Open Alder with Chrome Reader enabled and try again."}
            encoded = json.dumps(reply, ensure_ascii=False).encode("utf-8")
            stdout.write(pack("=I", len(encoded)) + encoded)
            stdout.flush()
    except BrokenPipeError:
        pass
    finally:
        try:
            forward(directory, client, {"op": "stop"}, opener)
        except (OSError, ValueError, KeyError):
            pass


if __name__ == "__main__":
    if sys.argv[1:2] in (["--configure"], ["--disable"]):
        parser = argparse.ArgumentParser()
        action = parser.add_mutually_exclusive_group(required=True)
        action.add_argument("--configure", action="store_true")
        action.add_argument("--disable", action="store_true")
        parser.add_argument("--name", default=HOST)
        parser.add_argument("--manifest-only", action="store_true")
        args = parser.parse_args()
        if args.configure:
            configure(DIRECTORY, args.name, not args.manifest_only)
        else:
            disable(DIRECTORY, args.name, not args.manifest_only)
    elif len(sys.argv) > 1:
        serve(DIRECTORY, sys.argv[1], sys.stdin.buffer, sys.stdout.buffer)
