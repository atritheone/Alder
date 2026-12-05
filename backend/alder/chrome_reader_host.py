"""Local Native Messaging connector. This file also runs as a standalone script."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
from struct import pack, unpack
import sys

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


def browser_reader(directory):
    try:
        config = json.loads((directory / "runtime.json").read_text("utf-8"))
        backend = Path(config["backend"])
        if not backend.is_absolute() or not (backend / "alder" / "chrome_reader.py").is_file():
            raise ValueError("Alder backend is missing.")
        os.environ.update(config.get("environment", {}))
        os.environ["ALDER_RESOURCES_DIR"] = config["resources"]
        # Leave room for Chrome and the concurrent recognition worker on CPU.
        threads = str(min(6, os.cpu_count() or 1))
        os.environ.setdefault("OMP_NUM_THREADS", threads)
        os.environ.setdefault("MKL_NUM_THREADS", threads)
        sys.path.insert(0, str(backend))
        from alder.chrome_reader import ChromeReader
        return ChromeReader(Path(config["projectRoot"]), directory.parent)
    except (ImportError, OSError, KeyError, ValueError, TypeError) as error:
        raise RuntimeError("Alder’s speech backend is unavailable. Run File → Set up Chrome Reader in the current Alder build.") from error


def write_reply(stdout, reply):
    encoded = json.dumps(reply, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_RESPONSE:
        encoded = json.dumps({"id": reply["id"], "error": "Alder sent an oversized response."}).encode("utf-8")
    stdout.write(pack("=I", len(encoded)) + encoded)
    stdout.flush()


def serve(directory, origin, stdin, stdout):
    if origin != f"chrome-extension://{identity(directory)}/":
        return
    reader = None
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
            try:
                message = json.loads(payload)
                relay_id = message["id"]
                if type(relay_id) is not int or not 1 <= relay_id <= 2**53 - 1:
                    return
                data = message["data"]
                if not isinstance(data, dict):
                    return
            except (KeyError, ValueError, TypeError):
                return
            if data.get("op") == "shutdown":
                return
            if not (directory / "enabled").is_file():
                write_reply(stdout, {"id": relay_id, "error": "Chrome Reader is disabled in Alder."})
                return
            try:
                if data.get("op") == "hello":
                    result = {"protocol": 2, "platform": sys.platform}
                else:
                    client = message.get("client")
                    if not isinstance(client, str) or not re.fullmatch(r"[a-f0-9]{32}", client):
                        raise ValueError("Invalid reader session.")
                    if reader is None:
                        reader = browser_reader(directory)
                    result = reader.dispatch(client, data)
                reply = {"id": relay_id, "result": result}
            except (RuntimeError, ValueError) as error:
                reply = {"id": relay_id, "error": str(error)}
            except (OSError, KeyError):
                reply = {"id": relay_id, "error": "Alder could not load this speech section."}
            write_reply(stdout, reply)
    except BrokenPipeError:
        pass
    finally:
        if reader is not None:
            reader.close()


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
        output = sys.stdout.buffer
        # Reserve Chrome's stdout pipe for framed replies.
        sys.stdout = sys.stderr
        serve(DIRECTORY, sys.argv[1], sys.stdin.buffer, output)
