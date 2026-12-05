"""Speech-only session for Chrome's local native messaging host."""

import base64
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
import tempfile

from .speech_pipeline import SpeechPipeline

_VOICE_ID = re.compile(r"[A-Za-z0-9_.:-]{1,180}")
_CHUNK_ID = re.compile(r"[a-z0-9-]{1,128}")
_AUDIO_PART = 512 * 1024  # Leaves room for base64 and framing below Chrome's 1 MB limit.


class ChromeReader:
    def __init__(self, project_root, data_directory):
        self.project_root = project_root
        self.voice_dir = data_directory / "speech" / "voices"
        self.scratch = None
        self.speech = None
        self.reading = None
        self.warmer = ThreadPoolExecutor(1, thread_name_prefix="alder-reader-warmup")
        self.warm = None

    def service(self):
        if self.speech is None:
            scratch = tempfile.TemporaryDirectory(prefix="alder-chrome-speech-")
            try:
                self.speech = SpeechPipeline(Path(scratch.name), self.project_root, voice_dir=self.voice_dir)
            except BaseException:
                scratch.cleanup()
                raise
            self.scratch = scratch
        return self.speech

    def stop(self):
        if self.reading is not None:
            _, identity = self.reading
            self.reading = None
            self.speech.close_browser_reading(identity)

    def dispatch(self, client, data):
        op = data.get("op")
        if op == "stop":
            if self.reading and self.reading[0] == client and data.get("reading") in (None, self.reading[1]):
                self.stop()
            return {}
        if op == "voices":
            service = self.service()
            runtime = service.runtime
            chatterbox = all(runtime.get(key) for key in ("pythonPresent", "sourcePresent", "modelPresent"))
            return [{key: voice[key] for key in ("id", "name", "kind", "system", "culture") if key in voice}
                    for voice in service.voices() if voice.get("available") is not False and (voice.get("system") or chatterbox)]
        if op in ("prepare", "start"):
            voice = data.get("voiceId")
            if not isinstance(voice, str) or not _VOICE_ID.fullmatch(voice):
                raise ValueError("Choose an Alder voice.")
            service = self.service()
            if op == "prepare":
                if self.reading is None and (self.warm is None or self.warm.done()):
                    self.warm = self.warmer.submit(service.prepare, voice)
                return {}
            text = data.get("text")
            if not isinstance(text, str) or not text.strip() or len(text) > 16000:
                raise ValueError("Choose a passage of up to 16,000 characters.")
            self.stop()
            job = service.submit({"id": "browser-reader", "revision": 0}, {
                "text": text, "voiceId": voice, "scope": "selection", "format": "wav",
                "interactive": True, "_browserReader": True,
            })
            self.reading = client, job["id"]
            return {"reading": job["id"]}
        if op not in ("status", "audio"):
            raise ValueError("Invalid reader message.")
        identity = data.get("reading")
        if self.reading is None or self.reading != (client, identity):
            raise ValueError("This reading ended. Choose a passage to start again.")
        if op == "audio":
            chunk, offset = data.get("chunk"), data.get("offset")
            if (not isinstance(chunk, str) or not _CHUNK_ID.fullmatch(chunk)
                    or type(offset) is not int or not 0 <= offset <= 32 * 1024 * 1024):
                raise ValueError("Invalid audio section.")
            path = self.speech.audio_path(identity, chunk)
            with path.open("rb") as audio:
                total = os.fstat(audio.fileno()).st_size
                if offset >= total:
                    raise ValueError("This audio section is unavailable.")
                audio.seek(offset)
                part = audio.read(_AUDIO_PART)
            end = offset + len(part)
            return {"audio": base64.b64encode(part).decode("ascii"), "next": end if end < total else None}
        index, playing = data.get("index"), data.get("playingIndex")
        speed, mode = data.get("speed"), data.get("mode")
        if (type(index) is not int or type(playing) is not int or min(index, playing) < 0
                or type(speed) not in (int, float) or not .25 <= speed <= 3
                or mode not in ("playing", "paused", "buffering")):
            raise ValueError("Invalid playback state.")
        return self.speech.browser_status(identity, index, playing, speed, mode)

    def close(self):
        self.warmer.shutdown(wait=False, cancel_futures=True)
        try:
            if self.speech is not None:
                self.stop()
                self.speech.shutdown()
        finally:
            self.warmer.shutdown(wait=True)
            if self.scratch is not None:
                self.scratch.cleanup()
