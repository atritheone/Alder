"""Bounded synthesis/QA pipeline with durable acceptance and event delivery."""
from __future__ import annotations
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import copy
import hashlib
import json
import os
from pathlib import Path
import queue
import shutil
import tempfile
import threading
from concurrent.futures import Future
import time
import wave

from .speech import SpeechService, _hash, _now, _atomic_json, _replace, _wav_info, compare_transcript
from .speech_metrics import SpeechMetrics
from .pronunciation import compare_pronounced
from .system_voices import TIMING_VERSION as NATIVE_TIMING_VERSION, native_timings
from . import system_voices
from .speech_quality import QUALITY_VERSION, inspect_pcm, projected_sections, valid_timings, speech_projection
from .reading import word_timings, TIMING_VERSION
from .speech_comparison import VERSION as COMPARISON_VERSION, recognition_hint
from .bounded_cache import ByteCache

STOPPED = {"cancelling", "ready", "failed", "cancelled", "interrupted", "needs_review"}


class SpeechPipeline(SpeechService):
    staged_narration = True

    def __init__(self, data_dir, project_root, *, policy=None, voice_dir=None):
        self.policy=policy
        self._preparations={}
        self._queued = set()
        self._inflight = set()
        self._assembling = set()
        self._demand = {}
        self._events = {}
        self._signatures = {}
        self._orders = {}
        self._integrity = ByteCache(8*1024*1024,32768)
        self._access = {}
        self._event_condition = threading.Condition()
        self._serial = threading.RLock()
        # The native engines have their own workers. Loading a neural voice in
        # another panel must not hold SAPI/AVSpeech/eSpeak behind that model.
        self._system_serial = threading.RLock()
        self._qa_serial = threading.RLock()
        self._check_locks = [threading.RLock() for _ in range(32)]
        self._pool = ThreadPoolExecutor(2, thread_name_prefix="alder-speech-pipeline")
        self._exports = ThreadPoolExecutor(1, thread_name_prefix="alder-speech-export")
        self._prepared = ThreadPoolExecutor(2, thread_name_prefix="alder-speech-prepare")
        self._last_work = time.monotonic()
        self._maintenance_at = time.monotonic()
        self._browser_scratch = tempfile.TemporaryDirectory(prefix="alder-browser-audio-")
        super().__init__(data_dir, project_root, voice_dir=voice_dir)
        self._event_condition = threading.Condition(self._lock)
        self.metrics = SpeechMetrics(self.root)

    def _metric(self, event, job=None, chunk=None, **fields):
        metrics = getattr(self, "metrics", None)
        if metrics and not (job or {}).get("_browserReader"):
            metrics.emit(event, jobId=job and job["id"], sectionId=chunk and chunk["id"], **fields)

    def capabilities(self):
        result = super().capabilities()
        result["controls"] = [name for name in result["controls"] if name != "verify"]
        result["controls"].append("strictVerification")
        result["verification"].update(required=False, strictDefault=False, maximumRetries=1, maximumSectionAttempts=6,
                                      secondaryAvailable=bool(self.runtime.get("qaSecondaryModel")), maximumInteractiveSectionAttempts=12)
        return result

    def submit(self, project, request):
        if "verify" in request and not isinstance(request["verify"], bool):
            raise ValueError("verify must be true or false.")
        strict = request.get("strictVerification", project.get("settings", {}).get("speechOptions", {}).get("strictVerification", False))
        if not isinstance(strict, bool):
            raise ValueError("strictVerification must be true or false.")
        sources = self._sources(project, request)
        if strict and any(not system_voices.is_system(s["voiceId"]) for s in sources) and not self.capabilities()["verification"]["available"]:
            raise ValueError("Speech checking is unavailable. Repair Alder's speech resources before reading.")
        result = super().submit(project, {**request, "verify": False, "strictVerification": strict})
        if not request.get("_browserReader"):
            self._metric("submitted", result, sections=len(result["chunks"]), inputHash=_hash(result["text"]))
        return result

    def _initialize_job(self, job, project, request):
        # Freeze acceptance policy before the first save/enqueue. Avoid writing
        # and copying the entire manuscript twice before generation can start.
        job.update(schemaVersion=2, verify=True, strictVerification=request["strictVerification"], follow=True, verificationModelRevision=self.runtime.get("qaModelRevision"),
                   interactive=bool(request.get("interactive", False)), _pronunciation=copy.deepcopy([r for r in project.get("pronunciation", []) if (r.get("dictionary") or "My Rules") not in project.get("settings", {}).get("disabledPronunciationDictionaries", [])]), _budgets={})
        for c in job["chunks"]:
            c["verificationStatus"] = "pending"
            c["playbackEligible"] = False
        self._demand[job["id"]] = {"index": 0, "speed": 1., "mode": "playing", "at": time.monotonic()}
        if request.get("_browserReader"):
            job["_browserReader"] = True
            self._job_directory(job).mkdir(mode=0o700)

    def _job_directory(self, job):
        if job.get("_browserReader"):
            return Path(self._browser_scratch.name) / job["id"]
        return super()._job_directory(job)

    def _cache_directory(self, job):
        return self._job_directory(job) if job.get("_browserReader") else self.root / "cache"

    def close_browser_reading(self, identity):
        with self._lock:
            job = self._jobs.get(identity)
            if not job or not job.get("_browserReader"):
                return
            job["_browserClosed"] = True
            self.cancel(identity)
            self._discard_browser_reading(job)

    def browser_status(self, identity, index, playing_index, speed, mode):
        """Read just the requested playable section and refresh its scheduling demand."""
        with self._lock:
            job = self._jobs.get(identity)
            if not job or not job.get("_browserReader") or job.get("_browserClosed"):
                raise ValueError("This reading ended. Choose a passage to start again.")
            complete = job["status"] == "ready"
            if not complete and job["status"] in STOPPED:
                raise RuntimeError(job.get("error") or job.get("message") or "Alder could not read this passage.")
            chunks = job["chunks"]
            if not complete and playing_index < len(chunks):
                previous = self._demand.get(identity, {})
                if (previous.get("index"), previous.get("speed"), previous.get("mode")) != (playing_index, speed, mode) or time.monotonic() - previous.get("at", 0) >= 5:
                    self.demand(identity, {"index": playing_index, "speed": speed, "mode": mode})
            chunk = chunks[index] if index < len(chunks) else None
            return {
                "done": complete and chunk is None, "pause": job["settings"]["pauseSeconds"],
                "chunk": {"id": chunk["id"], "sourceStart": chunk["sourceStart"],
                          "timings": chunk.get("wordTimings", [])} if chunk and self._eligible(job, chunk) else None,
            }

    def _discard_browser_reading(self, job):
        if not job.get("_browserClosed"):
            return
        identity = job["id"]
        if any(job_id == identity for job_id, _ in self._inflight):
            return
        try:
            shutil.rmtree(self._job_directory(job))
        except FileNotFoundError:
            pass
        except OSError:
            return  # A concurrent media response may still have the file open.
        for entries in (self._jobs, self._access, self._demand):
            entries.pop(identity, None)

    @staticmethod
    def _advisory(job, check):
        # Recognition uncertainty cannot invalidate healthy audio in normal reading.
        # Legacy jobs retain their original strict acceptance policy.
        return not job.get("strictVerification", True) and check.get("acoustic", {}).get("accepted") is True

    def _eligible(self, job, chunk):
        return bool(job.get("schemaVersion") == 2 and chunk["status"] == "ready" and
                    (chunk.get("verificationStatus") == "accepted" or
                     chunk.get("verificationStatus") == "warning" and self._advisory(job, chunk.get("qa", {})) or
                     self._review_applies(job, chunk)) and self._intact(job, chunk))

    def _intact(self, job, chunk):
        expected = (chunk.get("manualReview") or {}).get("audioHash") if self._review_applies(job, chunk) else (chunk.get("qa") or {}).get("audioHash")
        if not expected:
            return False
        path = self._chunk_path(job, chunk)
        try:
            stat = path.stat()
            key = (str(path), stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)
            actual = self._integrity.get(key)
            if actual is None:
                actual = hashlib.sha256(path.read_bytes()).hexdigest()
                self._integrity[key] = actual
            else:self._integrity.move_to_end(key)
            return actual == expected
        except OSError:
            return False

    def _public(self, job):
        # Upgrade cached timing maps from saved recognition evidence; keep audio.
        for chunk in job.get("chunks", []):
            if chunk.get("seconds") and chunk.get("timingVersion") != TIMING_VERSION:
                chunk["wordTimings"] = valid_timings(word_timings(
                    chunk["text"], chunk.get("spokenText", chunk["text"]),
                    chunk.get("qa", {}).get("words", []), chunk.get("pronunciationMap", []),
                    seconds=chunk["seconds"]), chunk["text"], chunk["seconds"])
                chunk["timingVersion"] = TIMING_VERSION
        result = super()._public(job)
        for key in list(result):
            if key.startswith("_"):
                result.pop(key)
        for c in result["chunks"]:
            c["playbackEligible"] = self._eligible(job, c)
            if not c["playbackEligible"]:
                c.pop("audioUrl", None)
        if job.get("hasMoreText") or not all(c["playbackEligible"] for c in result["chunks"]):
            result.pop("audioUrl", None)
            if result["status"] == "ready":
                result["status"] = "interrupted"
                result["message"] = "This saved recording needs checking. Resume to recover or verify its audio."
        return result

    def _job(self, identity):
        job=super()._job(identity)
        self._access[identity]=time.monotonic()
        return job

    def _persist(self, job, dirty_ids=None):
        # All writers, including export completion, serialize manifests/events.
        with self._lock:
            job["eventSequence"] = job.get("eventSequence", 0) + 1
            if job.get("_browserReader"):
                return
            super()._persist(job)
            signatures = self._signatures.setdefault(job["id"], {})
            # Hints apply only to an already published, unchanged chunk order.
            # Structural edits, split/append, recovery and legacy callers retain
            # the complete comparison. Durable manifests are always complete.
            order = [c['id'] for c in job['chunks']]
            selective = dirty_ids is not None and self._orders.get(job['id']) == order
            changed = []
            for c in job["chunks"]:
                if selective and c['id'] not in dirty_ids: continue
                signature = _hash(c)
                if signatures.get(c["id"]) != signature:
                    item = copy.deepcopy(c)
                    item.pop("cacheKey", None)
                    item.pop("qaAttempts", None)
                    item["playbackEligible"] = self._eligible(job, c)
                    if not item["playbackEligible"]:
                        item.pop("audioUrl", None)
                    changed.append(item)
                    signatures[c["id"]] = signature
            header = {k: copy.deepcopy(v) for k, v in job.items() if k in {
                "status", "progress", "message", "error", "seconds", "eventSequence", "reviewStatus", "updatedAt", "hasMoreText"}}
            header["error"] = job.get("error")
            header["audioUrl"] = job.get("audioUrl") if not job.get("hasMoreText") and all(self._eligible(job, c) for c in job["chunks"]) else None
            events = self._events.setdefault(job["id"], deque(maxlen=128))
            event = {"sequence": job["eventSequence"], "header": header, "chunks": changed}
            if self._orders.get(job["id"]) != order:
                event["order"] = order
                self._orders[job["id"]] = order
                for retired in set(signatures) - set(order):
                    signatures.pop(retired, None)
            events.append(event)
            # Retain a short reconnect history for recent/live jobs only. Older
            # recordings remain on disk and reconnect through a fresh snapshot.
            if len(self._events) > 32:
                for old_id in list(self._events):
                    if len(self._events) <= 32:
                        break
                    if old_id != job["id"] and self._jobs.get(old_id, {}).get("status") in STOPPED and time.monotonic() - self._demand.get(old_id, {}).get("at", 0) > 15:
                        self._events.pop(old_id, None)
                        self._signatures.pop(old_id, None)
                        self._orders.pop(old_id, None)
            with self._event_condition:
                self._event_condition.notify_all()

    def events(self, job_id, after=0, wait=20):
        deadline = time.monotonic() + min(max(wait, 0), 20)
        while True:
            with self._lock:
                job = self._job(job_id)
                events = self._events.get(job_id, ())
                if not after or not events and after != job.get("eventSequence", 0) or after > job.get("eventSequence", 0) or events and after < events[0]["sequence"] - 1:
                    return {"sequence": job.get("eventSequence", 0), "snapshot": self._public(job), "reset": True}
                pending = [e for e in events if e["sequence"] > after]
                if pending:
                    return {"sequence": pending[-1]["sequence"], "events": copy.deepcopy(pending)}
                if time.monotonic() >= deadline or self._stopping.is_set():
                    return {"sequence": after, "events": []}
                self._event_condition.wait(max(0, deadline - time.monotonic()))

    def demand(self, job_id, request):
        index, speed, mode = request.get("index", 0), request.get("speed", 1.), request.get("mode", "playing")
        if not isinstance(index, int) or isinstance(index, bool) or not isinstance(speed, (float, int)) or not .25 <= speed <= 3 or mode not in {"playing", "paused", "stopped", "export", "buffering"}:
            raise ValueError("Invalid playback demand.")
        with self._lock:
            job = self._job(job_id)
            if not 0 <= index < len(job["chunks"]) + bool(job.get("hasMoreText")):
                raise ValueError("Unknown reading section.")
            self._demand[job_id] = {"index": index, "speed": float(speed), "mode": mode, "at": time.monotonic()}
            if mode == "export":
                job["interactive"] = False
            if job["status"] == "buffered":
                job["status"] = "queued"
            self._enqueue(job)
            return {"ok": True}

    def prepare(self, voice_id):
        voice = self._voice(voice_id)
        key=(voice_id,voice.get('hash','default'),self.runtime.get('modelRevision'),self.runtime.get('sourceRevision'),self.runtime.get('qaModelRevision'))
        with self._lock:
            pending=self._preparations.get(key)
            owner=pending is None
            if owner:
                if len(self._preparations)>=2:raise ValueError('Finish the current voice preparation before preparing another voice.')
                pending=Future();self._preparations[key]=pending
        if not owner:return copy.deepcopy(pending.result())
        try:
            if self.policy:self.policy.checkpoint()
            result=self._prepare_voice(voice_id,voice)
            pending.set_result(result)
            return result
        except BaseException as error:
            pending.set_exception(error)
            raise
        finally:
            with self._lock:self._preparations.pop(key,None)

    def _prepare_voice(self, voice_id, voice):
        self._last_work = time.monotonic()
        if system_voices.is_system(voice_id):
            with self._system_serial:
                return system_voices.prepare(voice_id)
        if not self.capabilities()["verification"]["available"]:
            raise ValueError("Speech checking resources are missing.")
        checked_future = self._prepared.submit(self._prepare_checker)
        with self._serial:
            result = self._invoke_worker({"operation": "prepare", "voiceHash": voice.get("hash", "default"),
                                          "referencePath": str(self.voice_dir / voice_id / "reference.wav") if voice_id != "default" else None}, timeout=90)
        if not result.get("ok"):
            raise RuntimeError(result.get("error", "Voice preparation failed."))
        checked = checked_future.result()
        if not checked.get("ok"):
            raise RuntimeError(checked.get("error", "Checker preparation failed."))
        self._metric("prepared", device=(result.get("health") or {}).get("device"))
        return {"ready": True, "engine": "chatterbox-turbo", "worker": result.get("health")}

    def _prepare_checker(self):
        with self._qa_serial:
            return self._invoke_qa_worker({"operation": "prepare"}, timeout=45)

    def _enqueue(self, job):
        if job["id"] in self._queued or job["status"] in STOPPED:
            return
        self._sequence += 1
        self._queued.add(job["id"])
        demand = self._demand.get(job["id"], {})
        priority = 0 if job.get("interactive") and demand.get("mode", "playing") == "playing" else 10
        self._queue.put((priority, self._sequence, job["id"]))

    def _wanted(self, job, index):
        if not job.get("interactive"):
            return True
        d = self._demand.get(job["id"], {})
        if d.get("mode") == "stopped" or time.monotonic() - d.get("at", 0) > 15:
            return False
        current = d.get("index", 0)
        if job.get("_browserReader") and d.get("mode") == "paused":
            return index <= current + 1
        if index < current:
            return True
        recent = job["chunks"][max(0, current - 4):current + 8]
        recovery = max((c.get("processingSeconds", 0) for c in recent), default=0)
        chatterbox = not system_voices.is_system(job["chunks"][min(current, len(job["chunks"]) - 1)]["voiceId"])
        reserve = min(90, max(45, recovery * 3)) if chatterbox else min(45, max(12, recovery * 1.5))
        budget = (4 if d.get("mode") == "paused" else reserve) * d.get("speed", 1)
        ahead = sum(c.get("seconds", max(.3, len(c["spokenText"].split()) / 2.5)) + job["settings"]["pauseSeconds"] for c in job["chunks"][current:index])
        return (chatterbox or index - current < 8) and ahead < budget

    def _run(self):
        while not self._stopping.is_set():
            try:
                _, _, job_id = self._queue.get(timeout=.1)
            except queue.Empty:
                self._maintenance()
                continue
            try:
                with self._lock:
                    self._queued.discard(job_id)
                    job = self._jobs.get(job_id)
                    if not job or job["status"] in STOPPED or job_id in self._assembling:
                        continue
                    if len(self._inflight) >= 2:
                        self._enqueue(job)
                        defer = True
                    else:
                        defer = False
                        chunk = next((c for c in job["chunks"] if c["status"] == "queued"), None)
                        while chunk is None and job.get("hasMoreText"):
                            self._append_narration(job)
                            self._persist(job)
                            chunk = next((c for c in job["chunks"] if c["status"] == "queued"), None)
                        if chunk is None:
                            if not any(j == job_id for j, _ in self._inflight):
                                if all(self._eligible(job, c) for c in job["chunks"]):
                                    if job.get("_browserReader"):
                                        job["status"] = "ready"
                                        self._persist(job)
                                    else:
                                        self._assembling.add(job_id)
                                        self._exports.submit(self._finish_export, job)
                                else:
                                    self._hold_unresolved(job)
                                    self._persist(job)
                            continue
                        if not self._wanted(job, job["chunks"].index(chunk)):
                            if job["status"] != "buffered":
                                job["status"] = "buffered"
                                self._persist(job)
                            continue
                        chunk["status"] = "generating"
                        job["status"] = "generating"
                        self._inflight.add((job_id, chunk["id"]))
                        self._persist(job, {chunk['id']})
                        self._pool.submit(self._process_section, job, chunk)
                        self._enqueue(job)
                if defer:
                    self._stopping.wait(.015)
            except Exception as exc:
                with self._lock:
                    job = self._jobs.get(job_id)
                    if job:
                        job.update(status="failed", error=f"Speech could not be saved: {exc}")
                        try:
                            self._persist(job)
                        except OSError:
                            pass  # Keep the failure available in the next snapshot.
                self._metric("scheduler_failure", job, errorType=type(exc).__name__)
            finally:
                self._queue.task_done()

    def _cancelled(self, job):
        return self._stopping.is_set() or job["status"] in {"cancelling", "cancelled", "interrupted", "failed"}

    def _copy_audio(self, source, destination):
        temporary = destination.with_suffix(".tmp.wav")
        temporary.unlink(missing_ok=True)
        try:
            os.link(source, temporary)
        except OSError:
            shutil.copyfile(source, temporary)
        _replace(temporary, destination)

    def _take(self, job, chunk, seed):
        cache = self._cache_directory(job) / (_hash({"synthesis": chunk["cacheKey"], "seed": seed, **({"nativeTimings": NATIVE_TIMING_VERSION} if system_voices.is_system(chunk["voiceId"]) else {})}) + ".wav")
        try:
            _wav_info(cache)
            if system_voices.is_system(chunk["voiceId"]):
                json.loads(cache.with_suffix(".native.json").read_text("utf-8"))["words"]
            if self._cancelled(job):
                raise InterruptedError("Reading stopped.")
            os.utime(cache, None)
            return cache, True
        except (OSError, ValueError, KeyError, wave.Error, EOFError):
            pass
        with self._system_serial if system_voices.is_system(chunk["voiceId"]) else self._serial:
            if self._cancelled(job):
                raise InterruptedError("Reading stopped.")
            try:
                _wav_info(cache)
                if system_voices.is_system(chunk["voiceId"]):
                    json.loads(cache.with_suffix(".native.json").read_text("utf-8"))["words"]
                cached = True
            except (OSError, ValueError, KeyError, wave.Error, EOFError):
                cached = False
            if not cached:
                self._last_work = time.monotonic()
                started = time.monotonic()
                if system_voices.is_system(chunk["voiceId"]):
                    from .system_voices import render
                    response = render(chunk["voiceId"], chunk["spokenText"], cache, job["settings"].get("sapiRate", 0), job["settings"].get("sapiVolume", 100), job["settings"].get("sapiPitch", 0), ffmpeg=self.runtime.get("ffmpeg"), cancel=self._job_directory(job) / "cancel.flag", expected_hash=chunk.get("voiceHash"))
                    native = response.get("words", [])
                    seconds = _wav_info(cache)["seconds"]
                    words = native_timings(native, seconds)
                    _atomic_json(cache.with_suffix(".native.json"), {"words": words, "timingSource": response.get("timingSource", "sapi-events")})
                else:
                    response = self._invoke_worker({"operation": "generate", "text": chunk["spokenText"], "seed": seed,
                        "settings": job["settings"], "voiceHash": chunk["voiceHash"], "output": str(cache),
                        "cancelPath": str(self._job_directory(job) / "cancel.flag"),
                        "referencePath": str(self.voice_dir / chunk["voiceId"] / "reference.wav") if chunk["voiceId"] != "default" else None}, timeout=90)
                    if not response.get("ok"):
                        if response.get("cancelled"):
                            raise InterruptedError("Reading stopped.")
                        raise RuntimeError(response.get("error", "Speech generation failed."))
                self._metric("synthesized", job, chunk, seconds=time.monotonic() - started, seed=seed,
                             device=(response.get("health") or {}).get("device"))
            os.utime(cache, None)
        return cache, cached

    def _check(self, job, chunk, cache):
        # Bounded striped locks deduplicate identical concurrent checks/publication.
        with self._check_locks[int(_hash(str(cache))[:8], 16) % len(self._check_locks)]:
            return self._check_locked(job, chunk, cache)

    def _check_locked(self, job, chunk, cache):
        audio_hash = hashlib.sha256(cache.read_bytes()).hexdigest()
        identity = _hash({"audio": audio_hash, "text": chunk["spokenText"], "pronunciation": chunk.get("pronunciationMap", []), "pronunciationComparison": 1, "spellingRecovery": 1, "strictVerification": job.get("strictVerification", True), "version": QUALITY_VERSION,
                          "model": self.runtime.get("qaModelRevision"), "secondary": self.runtime.get("qaSecondaryRevision"), "voice": chunk["voiceId"], "culture": chunk.get("culture", "en"), "comparison": COMPARISON_VERSION, **({"nativeTimings": NATIVE_TIMING_VERSION} if system_voices.is_system(chunk["voiceId"]) else {})})
        path = self._cache_directory(job) / (identity + ".check.json")
        try:
            check = json.loads(path.read_text("utf-8"))
            if (check.get("audioHash") == audio_hash and check.get("status") in {"matched", "needs_review"}
                and check.get("acoustic", {}).get("version") == QUALITY_VERSION
                and isinstance(check.get("words"), list)
                and check.get("matched") is compare_pronounced(chunk, check.get("transcript", ""))["matched"]):
                os.utime(path, None)
                return check, True
        except (OSError, ValueError):
            pass
        try:
            acoustic = inspect_pcm(cache, chunk["spokenText"], chunk.get("culture", "en"))
        except (OSError, ValueError, wave.Error, EOFError) as exc:
            return {"status": "needs_review", "matched": False, "audioHash": audio_hash,
                    "error": str(exc)}, False
        if not acoustic["accepted"]:
            return {"status": "needs_review", "matched": False, "acoustic": acoustic, "audioHash": audio_hash,
                    "error": ", ".join(acoustic["reasons"])}, False
        def unavailable(message):
            return {"status": "error", "matched": False, "error": message, "audioHash": audio_hash,
                    "acoustic": acoustic, "words": [], "checkedAt": _now()}, False
        if not system_voices.is_system(chunk["voiceId"]) and not self.capabilities()["verification"]["available"]:
            if not job.get("strictVerification", True):
                return unavailable("Speech recognition is unavailable; the audio passed its integrity checks.")
        with self._lock:
            chunk["status"] = "checking"
            chunk["verificationStatus"] = "checking"
            self._persist(job, {chunk['id']})
        started = time.monotonic()
        native = json.loads(cache.with_suffix(".native.json").read_text("utf-8")) if system_voices.is_system(chunk["voiceId"]) else None
        if native and native.get("words"):
            response = native
            transcript = " ".join(w["text"] for w in response["words"])
            model = response.get("timingSource", "sapi-events")
        else:
            if native is not None and (not chunk.get("culture", "en").lower().startswith("en") or not self.capabilities()["verification"]["available"]):
                message = "This voice did not supply word timings; recognition for its language is unavailable. Passage highlighting is available."
                if job.get("strictVerification", True):
                    raise RuntimeError(message + " Turn off strict checking or choose a voice with timings.")
                return unavailable(message)
            response = None
            for attempt in range(2 if job.get("strictVerification", True) else 1):
                if self._cancelled(job):
                    raise InterruptedError("Reading stopped.")
                try:
                    with self._qa_serial:
                        response = self._invoke_qa_worker({"operation": "transcribe", "path": str(cache)}, timeout=45)
                except (RuntimeError, OSError) as exc:
                    response = {"ok": False, "error": str(exc)}
                if response.get("ok"):
                    break
            if not response or not response.get("ok"):
                message = (response or {}).get("error", "The speech checker could not finish.")
                if not job.get("strictVerification", True):
                    return unavailable(message)
                raise RuntimeError(message)
            transcript = response["transcript"]
            model = "faster-whisper-base.en"
        check = compare_pronounced(chunk, transcript)
        if job.get("strictVerification", True) and not check["matched"] and not system_voices.is_system(chunk["voiceId"]) and self.runtime.get("qaSecondaryModel"):
            if self._cancelled(job):
                raise InterruptedError("Reading stopped.")
            try:
                with self._qa_serial:
                    alternative = self._invoke_qa_worker({"operation": "transcribe", "path": str(cache), "secondaryModel": self.runtime["qaSecondaryModel"]}, timeout=20)
                if alternative.get("ok"):
                    second_check = compare_pronounced(chunk, alternative["transcript"])
                    if second_check["matched"]:
                        second_check["primaryCheck"] = check
                        check, response, model = second_check, alternative, "faster-whisper-small.en"
                    else:
                        check["secondaryCheck"] = second_check
            except (RuntimeError, OSError) as exc:
                check["secondaryError"] = str(exc)
        # A vocabulary hint is limited to one similar long-word substitution.
        # Never supply the sentence or use this to recover omissions/additions.
        hint = recognition_hint(check) if job.get("strictVerification", True) and not system_voices.is_system(chunk["voiceId"]) else None
        if hint and self.runtime.get("qaSecondaryModel"):
            try:
                if self._cancelled(job):
                    raise InterruptedError("Reading stopped.")
                with self._qa_serial:
                    hinted = self._invoke_qa_worker({"operation": "transcribe", "path": str(cache),
                        "secondaryModel": self.runtime["qaSecondaryModel"], "hotwords": hint}, timeout=20)
                if hinted.get("ok"):
                    recovered = compare_pronounced(chunk, hinted["transcript"])
                    if recovered["matched"] and hinted.get("words"):
                        recovered.update(primaryCheck=check, spellingHint=hint)
                        check, response, model = recovered, hinted, "faster-whisper-small.en"
            except (RuntimeError, OSError) as exc:
                check["secondaryError"] = str(exc)
        check.update(audioHash=audio_hash, words=response.get("words", []), acoustic=acoustic,
                     model=model, modelRevision=self.runtime.get("qaSecondaryRevision") if model == "faster-whisper-small.en" else self.runtime.get("qaModelRevision"), checkedAt=_now(),
                     recognitionSeconds=time.monotonic() - started)
        if native is not None and native.get("words"):
            check.update(evidence="synthesis-events", modelRevision=chunk.get("voiceHash"), note="Native events describe synthesized source spans, not an independent transcription or listening review.")
        self._metric("checked", job, chunk, seconds=check["recognitionSeconds"], matched=check["matched"])
        # A wording mismatch is reusable; playback depends on the job acceptance policy.
        # Worker errors and incomplete checks never reach this publication point.
        if not check.get("secondaryError"):
            _atomic_json(path, check)
        return check, False

    def _process_section(self, job, chunk):
        started = time.monotonic()
        try:
            root = chunk.get("budgetRoot", chunk["id"])
            with self._lock:
                attempts = chunk.setdefault("qaAttempts", [])
                budget = job.setdefault("_budgets", {}).setdefault(root, {"attempts": 0, "seconds": 0})
            selected = None
            # A short passage cannot use split recovery. Use the same fresh-take
            # sequence that an explicit Play retry used to require, automatically.
            leaf = chunk.get("splitDepth") or (len(chunk["spokenText"]) <= 125 and len(chunk["spokenText"].split()) <= 22)
            attempts_allowed = 6 if job.get("interactive") and leaf else 1 + min(1, job.get("verificationRetries", 1))
            if system_voices.is_system(chunk["voiceId"]):
                attempts_allowed = 1  # Changing a random seed cannot repair deterministic native speech.
            for index in range(attempts_allowed):
                if self._cancelled(job):
                    raise InterruptedError("Reading stopped.")
                with self._lock:
                    if budget["attempts"] >= (12 if job.get("interactive") else 6) or budget["seconds"] + time.monotonic() - started > 180:
                        break
                    budget["attempts"] += 1
                seed = (chunk["seed"] + 200003 * (index // 2) + 99991 * (index % 2)) % 2**32
                try:
                    cache, cached = self._take(job, chunk, seed)
                except InterruptedError:
                    raise
                except (RuntimeError, ValueError, OSError) as exc:
                    self._metric("generation_retry", job, chunk, errorType=type(exc).__name__)
                    with self._lock:
                        chunk.setdefault("generationFailures", []).append({"error": str(exc), "seed": seed})
                    continue
                check, check_cached = self._check(job, chunk, cache)
                take_path = self._chunk_path(job, chunk).with_name(chunk["id"] + f".take-{len(attempts)+1}.wav")
                self._copy_audio(cache, take_path)
                take = {"index": len(attempts), "seed": seed, "file": take_path.name,
                        "seconds": _wav_info(cache)["seconds"], "qa": check, "createdAt": _now()}
                # Manifest writers and public snapshots iterate this shared state.
                # Publish metadata under their lock, keeping audio I/O outside it.
                with self._lock:
                    attempts.append(take)
                    if check["matched"]:
                        chunk.update(cached=cached, checkCached=check_cached)
                    else:
                        chunk["verificationStatus"] = "retrying"
                if selected is None or check.get("wordErrorRate", 999) < selected["qa"].get("wordErrorRate", 999):
                    selected = take
                if check["matched"] or self._advisory(job, check):
                    selected = take
                    break
                self._metric("rejected", job, chunk, attempt=index)
            if selected is None:
                with self._lock:
                    if self._split_section(job, chunk, root):
                        job["status"] = "queued"
                        return
                raise RuntimeError("Could not read this passage. Press Play to retry." if job.get("interactive") else "Speech retry budget exhausted. Review the passage before retrying.")
            destination = self._chunk_path(job, chunk)
            self._copy_audio(destination.parent / selected["file"], destination)
            info = _wav_info(destination)
            check = selected["qa"]
            timings = word_timings(chunk["text"], chunk["spokenText"], check.get("words", []), chunk.get("pronunciationMap", []), seconds=info["seconds"])
            with self._lock:
                chunk.update(status="ready", qa=check, qaComplete=True, selectedAttempt=selected["index"], selectedSeed=selected["seed"],
                             timingSource=check.get("model", "unavailable"), timingEvidence=check.get("evidence", "recognition" if check.get("model", "").startswith("faster-whisper") else "unavailable"),
                             seconds=info["seconds"], sampleRate=info["sampleRate"], processingSeconds=time.monotonic() - started,
                             verificationStatus="accepted" if check["matched"] else "warning" if self._advisory(job, check) else "needs_review",
                             wordTimings=valid_timings(timings, chunk["text"], info["seconds"]), timingVersion=TIMING_VERSION,
                             audioUrl=f"/api/speech/jobs/{job['id']}/chunks/{chunk['id']}")
                if not check["matched"] and not self._advisory(job, check):
                    self._split_section(job, chunk, root)
                job["progress"] = (sum(c["sourceEnd"] - c["sourceStart"] for c in job["chunks"] if self._eligible(job, c)) / max(1, len(job["text"]))
                                   if "segmentVersion" in job else sum(self._eligible(job, c) for c in job["chunks"]) / len(job["chunks"]))
                if not self._cancelled(job):
                    if any(c.get("verificationStatus") == "check_failed" for c in job["chunks"]):
                        job["status"] = "failed"
                    elif any(c.get("verificationStatus") == "needs_review" for c in job["chunks"]):
                        self._hold_unresolved(job)
                    else:
                        job["status"] = "queued"
                self._metric("section_ready", job, chunk, seconds=time.monotonic() - started, accepted=check["matched"])
        except InterruptedError:
            with self._lock:
                chunk["status"] = "queued"
                chunk["verificationStatus"] = "pending"
        except Exception as exc:
            with self._lock:
                chunk["status"] = "queued"
                chunk["verificationStatus"] = "check_failed"
                chunk["error"] = str(exc)
                if not self._cancelled(job):
                    job["status"] = "failed"
                    job["error"] = str(exc)
                self._metric("failure", job, chunk, errorType=type(exc).__name__)
        finally:
            with self._lock:
                if 'budget' in locals():
                    budget["seconds"] += time.monotonic() - started
                self._inflight.discard((job["id"], chunk["id"]))
                if job["status"] == "cancelling" and not any(j == job["id"] for j, _ in self._inflight):
                    job["status"] = "cancelled"
                try:
                    self._persist(job)
                    self._enqueue(job)
                    self._discard_browser_reading(job)
                except OSError as exc:
                    job.update(status="failed", error=f"Speech could not be saved: {exc}")

    def _hold_unresolved(self, job):
        job["status"] = "failed" if job.get("interactive") else "needs_review"
        if job.get("interactive"):
            unresolved = next((c for c in job["chunks"] if c.get("verificationStatus") == "needs_review"), None)
            differences = (unresolved or {}).get("qa", {}).get("differences", [])
            wording = next((d.get("expected") for d in differences if d.get("expected")), None)
            job["error"] = (f'The speech checker could not confirm "{wording[:100]}". Press Play to retry.'
                            if wording else "Could not read this passage. Press Play to retry.")

    def _split_section(self, job, chunk, root):
        if chunk.get("splitDepth") or self._cancelled(job):
            return False
        children = projected_sections(chunk["text"], job.get("_pronunciation", []), chunk["voiceId"], 125, 22)
        if len(children) <= 1:
            return False
        parts = []
        for n, part in enumerate(children):
            key = _hash({"parent": chunk["cacheKey"], "text": part["spokenText"], "splitVersion": 1})
            parts.append({**part, "id": chunk["id"] + f"-split-{n}", "cacheKey": key,
                "sourceStart": chunk["sourceStart"] + part["sourceStart"], "sourceEnd": chunk["sourceStart"] + part["sourceEnd"],
                "voiceId": chunk["voiceId"], "voiceHash": chunk["voiceHash"], "seed": chunk["seed"],
                "provider": chunk.get("provider", system_voices.provider_id(chunk["voiceId"])),
                "culture": chunk.get("culture", "en"), "buffering": chunk.get("buffering", "reserve"),
                "status": "queued", "verificationStatus": "pending", "splitDepth": 1, "budgetRoot": root})
        at = job["chunks"].index(chunk)
        job["chunks"][at:at+1] = parts
        job.setdefault("_retired", []).append(chunk)
        self._metric("split", job, chunk, children=len(parts))
        return True

    def _finish_export(self, job):
        try:
            if not job.get("hasMoreText") and all(self._eligible(job, c) for c in job["chunks"]):
                super()._assemble(job)
        except Exception as exc:
            with self._lock:
                if not self._cancelled(job):
                    job.update(status="failed", error=str(exc))
                self._persist(job)
        finally:
            with self._lock:
                self._assembling.discard(job["id"])
                if job["status"] == "ready" and not all(self._eligible(job, c) for c in job["chunks"]):
                    job.update(status="needs_review", message="Review the unresolved passage before exporting.")
                    job.pop("audioUrl", None)
                    self._persist(job)

    def cancel(self, job_id):
        with self._lock:
            job = self._job(job_id)
            self._demand[job_id] = {"mode": "stopped", "at": time.monotonic()}
            (self._job_directory(job) / "cancel.flag").touch()
            if job["status"] != "ready":
                job["status"] = "cancelling" if any(j == job_id for j, _ in self._inflight) else "cancelled"
                self._persist(job)
            self._metric("stop", job)
            return self._public(job)

    def resume(self, job_id):
        with self._lock:
            job = self._job(job_id)
            if any(j == job_id for j, _ in self._inflight) and job["status"] == "cancelling":
                return self._public(job)
            if job.get("modelRevision") != self.runtime["modelRevision"] or job.get("sourceFingerprint") != self.runtime["sourceRevision"]:
                raise ValueError("The speech engine changed. Start a new reading to retain consistent audio.")
            if (job["status"] == "needs_review" and not job.get("interactive")) or job["status"] == "ready" and not job.get("hasMoreText") and all(self._eligible(job, c) for c in job["chunks"]) or any(j == job_id for j, _ in self._inflight):
                return self._public(job)
            job.update(schemaVersion=2, verify=True, follow=True, verificationModelRevision=self.runtime.get("qaModelRevision"))
            (self.root / "jobs" / job_id / "cancel.flag").unlink(missing_ok=True)
            for c in job["chunks"]:
                try:
                    # Eligibility verifies the hash of the already checked PCM.
                    # Decoding every retained section again blocks Resume and
                    # all event/media requests behind this job lock.
                    valid = self._eligible(job, c)
                except (OSError, ValueError, wave.Error, EOFError):
                    valid = False
                if not valid:
                    spoken, mapping = speech_projection(c["text"], job.get("_pronunciation", []), c["voiceId"])
                    if spoken != c["spokenText"]:
                        c["cacheKey"] = _hash({"previous": c["cacheKey"], "spoken": spoken, "speechTextVersion": 1})
                        c["spokenText"] = spoken
                        c["pronunciationMap"] = mapping
                    if c.get("verificationStatus") == "needs_review":
                        # Retry wording failures with fresh speech, preserving checked neighbours.
                        rounds = max(1, (len(c.get("qaAttempts", [])) + 1) // 2)
                        c["seed"] = (c["seed"] + 200003 * rounds) % 2**32
                    c.update(status="queued", verificationStatus="pending")
                    c.pop("error", None)
                    c.pop("manualReview", None)
                    c.pop("audioUrl", None)
            job["status"] = "queued"
            job["_budgets"] = {}  # An explicit retry starts a fresh bounded recovery session.
            job["error"] = ""
            self._demand.setdefault(job_id, {}).update(mode="playing", at=time.monotonic())
            self._persist(job)
            self._enqueue(job)
            return self._public(job)

    def review(self, job_id, request):
        with self._lock:
            super().review(job_id, request)
            job = self._job(job_id)
            job["status"] = "queued" if all(c["status"] != "ready" or self._eligible(job, c) for c in job["chunks"]) else "needs_review"
            job.pop("audioUrl", None)
            self._persist(job)
            self._enqueue(job)
            return self._public(job)

    def audio_path(self, job_id, chunk_id=None):
        with self._lock:
            job = self._job(job_id)
            chunk = next((c for c in job["chunks"] if c["id"] == chunk_id), None)
            if chunk_id is None and (job.get("hasMoreText") or not all(self._eligible(job, c) for c in job["chunks"])) or chunk and not self._eligible(job, chunk):
                raise KeyError("This speech needs checking or listening review before playback.")
            return super().audio_path(job_id, chunk_id)

    def _maintenance(self):
        now = time.monotonic()
        if now - self._maintenance_at < 30:
            return
        self._maintenance_at = now
        if self._inflight or self._assembling:
            return
        # Only durable, inactive recordings are disposable. Active readers keep
        # their manifests via events/demand; reconnect reloads canonical disk data.
        with self._lock:
            for job in list(self._jobs.values()):
                self._discard_browser_reading(job)
            cold=[(self._access.get(identity,0),identity,job) for identity,job in self._jobs.items()
                  if job['status'] in STOPPED and now-max(self._access.get(identity,0),self._demand.get(identity,{}).get('at',0))>120]
            weights={}
            for _,identity,job in cold:
                try:weights[identity]=(self.root/'jobs'/identity/'manifest.json').stat().st_size*4+len(job.get('chunks',[]))*256
                except OSError:weights[identity]=0  # Preserve missing/unreadable recovery state.
            retained=sum(weights.values())
            for _,identity,job in sorted(cold):
                if len(self._jobs)<=32 and retained<=32*1024*1024:break
                if not weights[identity]:continue
                retained-=weights[identity]
                self._jobs.pop(identity,None);self._access.pop(identity,None)
                self._events.pop(identity,None);self._signatures.pop(identity,None);self._orders.pop(identity,None);self._demand.pop(identity,None)
        if now - self._last_work > 300:
            if self._serial.acquire(blocking=False):
                try:
                    self._close_worker()
                finally:
                    self._serial.release()
            if self._system_serial.acquire(blocking=False):
                try:
                    from .system_voices import shutdown
                    shutdown()
                finally:
                    self._system_serial.release()
            if self._qa_serial.acquire(blocking=False):
                try:
                    self._close_qa_worker()
                finally:
                    self._qa_serial.release()
        for name in ("worker.log", "verification-worker.log"):
            log = self.root / name
            try:
                if log.exists() and log.stat().st_size > 2_000_000 and now - self._last_work > 300:
                    os.replace(log, log.with_suffix(".previous.log"))
            except OSError:
                pass
        cache = (self.root / "cache").resolve()
        try:
            paths = sorted(cache.glob("*"), key=lambda p: p.stat().st_mtime)
            for path in list(paths):
                if ".tmp" in path.name and now - self._last_work > 300 and path.resolve().is_relative_to(cache):
                    path.unlink(missing_ok=True)
                    paths.remove(path)
            total = sum(p.stat().st_size for p in paths if p.is_file())
            for path in paths:
                if total <= 1_000_000_000:
                    break
                if path.is_file() and path.resolve().is_relative_to(cache):
                    total -= path.stat().st_size
                    path.unlink()
        except OSError:
            pass

    def shutdown(self):
        self._stopping.set()
        with self._event_condition:
            self._event_condition.notify_all()
        super().shutdown()
        self._pool.shutdown(wait=True, cancel_futures=True)
        self._exports.shutdown(wait=True, cancel_futures=True)
        self._prepared.shutdown(wait=True, cancel_futures=True)
        from .system_voices import shutdown
        shutdown()
        self._browser_scratch.cleanup()
