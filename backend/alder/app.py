"""Loopback API for Alder's desktop shell and browser development client."""
from __future__ import annotations

import base64
import asyncio
from contextlib import asynccontextmanager
import hmac
import importlib
import json
import mimetypes
import os
from pathlib import Path
import re
import tempfile
from zipfile import BadZipFile
from xml.etree.ElementTree import ParseError

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from . import __version__, language
from .models import ValidationError, now, text_document, uid, validate_project
from .store import ConflictError, Store
from .platform_runtime import default_data_dir
from .proofreading import ProofreadingService
from .performance import span, mark, operation, report as performance_report


ALLOWED_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://127.0.0.1:4173", "alder://app"}


def create_app(data_dir: Path | str | None = None, project_root: Path | str | None = None, session_token: str | None = None) -> FastAPI:
    with span("startup.storage"):
        store = Store(data_dir or default_data_dir())
    root = Path(project_root or os.environ.get("ALDER_PROJECT_ROOT") or Path(__file__).resolve().parents[2])
    token = session_token if session_token is not None else os.environ.get("ALDER_SESSION_TOKEN", "")
    from .deferred import DeferredService
    from .work_policy import WorkPolicy
    work_policy=WorkPolicy()
    def make_speech():
        from .speech_pipeline import SpeechPipeline as SpeechService
        return SpeechService(store.data_dir, root,policy=work_policy)
    speech = DeferredService(make_speech)
    proofreading = ProofreadingService(
        Path(os.environ.get("ALDER_RESOURCES_DIR", root / "resources")), store.data_dir,
        speech_busy=getattr(speech, "has_active_generation", None),policy=work_policy)
    from .document_opening import DocumentOpening
    opening = DocumentOpening(store)
    from .document_exports import DocumentExports
    exports = DocumentExports(store,policy=work_policy)
    shutdown_lock = asyncio.Lock()
    speech_stopped = False

    async def stop_speech():
        nonlocal speech_stopped
        async with shutdown_lock:
            already_stopped = speech_stopped
            if not speech_stopped:
                await run_in_threadpool(opening.shutdown)
                await run_in_threadpool(exports.shutdown)
                await run_in_threadpool(proofreading.shutdown)
                if speech:
                    try:
                        await run_in_threadpool(speech.shutdown)
                    except (ProcessLookupError, BrokenPipeError):
                        # A worker that has already exited cannot survive the parent.
                        pass
                speech_stopped = True
            return already_stopped

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        await stop_speech()

    app = FastAPI(title="Alder", version=__version__, lifespan=lifespan)
    app.state.store = store
    app.state.speech = speech
    app.state.proofreading = proofreading
    app.state.opening = opening
    app.state.exports = exports
    app.add_middleware(CORSMiddleware, allow_origins=sorted(ALLOWED_ORIGINS), allow_credentials=False,
                       allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"], allow_headers=["Authorization", "Content-Type", "X-Request-ID"])

    @app.middleware("http")
    async def protect_loopback(request: Request, call_next):
        origin = request.headers.get("origin")
        if origin and origin not in ALLOWED_ORIGINS and not (origin == "null" and token):
            return JSONResponse({"detail": "This origin is not allowed to access Alder."}, status_code=403)
        host = request.url.hostname
        if host not in {"127.0.0.1", "localhost", "::1", "testserver"}:
            return JSONResponse({"detail": "Alder accepts loopback connections only."}, status_code=403)
        if token and request.method != "OPTIONS":
            supplied = request.headers.get("authorization", "")
            supplied = supplied[7:] if supplied.startswith("Bearer ") else ""
            # Media elements cannot set Authorization. Restrict token URLs to GET.
            if not supplied and request.method == "GET":
                supplied = request.query_params.get("token", "")
            if not hmac.compare_digest(supplied, token):
                return JSONResponse({"detail": "An Alder desktop session is required."}, status_code=401)
        interactive=(request.method=='PUT' and re.fullmatch(r'/api/projects/[^/]+',request.url.path)) or (request.method in ('POST','DELETE') and re.fullmatch(r'/api/speech/jobs/[^/]+/(?:demand|cancel|stop)',request.url.path))
        if interactive:
            with work_policy.interactive(): response=await call_next(request)
        else: response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(ValidationError)
    async def invalid(_: Request, exc: ValidationError):
        return JSONResponse({"detail": str(exc)}, status_code=422)

    @app.exception_handler(ConflictError)
    async def conflict(_: Request, exc: ConflictError):
        return JSONResponse({"detail": str(exc), "current": exc.current}, status_code=409)

    @app.exception_handler(KeyError)
    async def missing(_: Request, exc: KeyError):
        return JSONResponse({"detail": str(exc).strip("'")}, status_code=404)

    def publication():
        try:
            return importlib.import_module("alder.publishing")
        except ImportError as exc:
            raise HTTPException(503, "The publishing component is unavailable in this build.") from exc

    def speech_service():
        try:
            speech.get()
        except (ImportError, RuntimeError, OSError) as exc:
            raise HTTPException(503, "Speech resources are unavailable in this build. " + str(exc)) from exc
        return speech

    async def body(request: Request) -> dict:
        if request.headers.get("content-length") and int(request.headers["content-length"]) > 45_000_000:
            raise HTTPException(413, "Request body exceeds 45 MB.")
        try:
            result = await request.json()
        except (ValueError, UnicodeDecodeError) as exc:
            raise HTTPException(400, "A JSON request body is required.") from exc
        if not isinstance(result, dict):
            raise HTTPException(422, "The request body must be a JSON object.")
        return result

    async def uploaded(upload: UploadFile, limit: int = 64 * 1024 * 1024) -> bytes:
        content = await upload.read(limit + 1)
        if len(content) > limit:
            raise HTTPException(413, "This file exceeds the supported size limit.")
        return content

    @app.get("/api/health")
    def health():
        # Store compatibility checks and archive recovery completed before routes
        # were registered. Optional resources must not gate document readiness.
        return {"status": "ok", "version": __version__, "dataDir": str(store.data_dir),
                "capabilities": {"projects": True, "autosave": True, "history": True}}

    @app.get("/api/performance")
    def performance():
        return {**performance_report(),'workPolicy':work_policy.report()}

    @app.post("/api/lifecycle/shutdown")
    async def shutdown(request: Request):
        # This operation is available only to a token-authenticated desktop
        # session. An unauthenticated browser-development server cannot stop it.
        if not token:
            raise HTTPException(403, "Shutdown requires an authenticated Alder desktop session.")
        supplied = request.headers.get("authorization", "")
        if not hmac.compare_digest(supplied, "Bearer " + token):
            raise HTTPException(401, "An Alder desktop session is required.")
        already_stopped = await stop_speech()
        # The desktop awaits this response, then terminates its captured service
        # process. SQLite remains available throughout worker cleanup.
        return {"status": "stopping", "alreadyStopped": already_stopped}

    @app.get("/api/fonts")
    def fonts():
        from .fonts import font_catalogue
        return font_catalogue()

    @app.get("/api/fonts/bundled/{filename}")
    def bundled_font(filename: str):
        from .fonts import bundled_directory
        if not re.fullmatch(r'LiberationSerif-(Regular|Bold|Italic|BoldItalic)\.ttf', filename):
            raise HTTPException(404, 'Unknown bundled font')
        target = bundled_directory() / filename
        if not target.is_file():
            raise HTTPException(404, 'The bundled document font is missing')
        return FileResponse(target, media_type='font/ttf')

    @app.get("/api/projects")
    def projects(openList: bool = False):
        return {"projects": store.list_projects(open_list=openList)}

    from .citation_sources import CitationSources
    source_library = CitationSources(store)

    @app.get('/api/citation-sources')
    def citation_sources():
        return {'sources':source_library.list()}

    @app.post('/api/citation-sources')
    async def save_citation_source(request: Request):
        data = await body(request)
        return await run_in_threadpool(source_library.save, data.get('source'), data.get('revision'))

    @app.post('/api/citation-sources/import')
    async def import_citation_sources(request: Request):
        data = await body(request)
        return await run_in_threadpool(source_library.import_items, data.get('items'))

    @app.post('/api/citation-sources/{identity}/remove')
    async def remove_citation_source(identity: str, request: Request):
        data = await body(request)
        return await run_in_threadpool(source_library.remove, identity, data.get('revision'))

    from .templates import Templates
    templates = Templates(store)

    @app.get('/api/stationery')
    def stationery_templates():
        from .stationery import PRESETS
        return {'presets': PRESETS}

    @app.post('/api/stationery/{identity}/create')
    async def create_stationery_document(identity: str, request: Request):
        from .stationery import create_stationery
        data = await body(request)
        try:
            project = create_stationery(identity, data.get('name'))
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        return await run_in_threadpool(store.insert, project)

    @app.get('/api/document-templates')
    def document_templates():
        return {'templates': templates.list()}

    @app.post('/api/projects/{project_id}/document-template')
    async def save_document_template(project_id: str, request: Request):
        data = await body(request)
        return await run_in_threadpool(templates.save, project_id, data.get('name'), data.get('content', True))

    @app.post('/api/document-templates/{identity}/create')
    async def create_from_template(identity: str, request: Request):
        data = await body(request)
        return await run_in_threadpool(templates.create, identity, data.get('name'))

    @app.delete('/api/document-templates/{identity}')
    def remove_document_template(identity: str):
        return templates.remove(identity)

    @app.post('/api/document-templates/{identity}/restore')
    def restore_document_template(identity: str):
        return templates.remove(identity, False)

    @app.post("/api/projects")
    async def new_project(request: Request):
        data = await body(request)
        return await run_in_threadpool(store.create, data.get("name"), data.get("template", "demo"))

    @app.post("/api/projects/open")
    async def open_project(request: Request):
        data = await body(request)
        if not isinstance(data.get("path"), str) or not data["path"].strip():
            raise ValidationError("Select an Alder project file to open.")
        return await run_in_threadpool(store.open_archive, data["path"])

    @app.post("/api/projects/open-file")
    async def open_project_file(file: UploadFile = File(...)):
        content = await uploaded(file)
        scratch = store.data_dir / "imports"
        scratch.mkdir(exist_ok=True)
        fd, temporary = tempfile.mkstemp(suffix=".alder", dir=scratch)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(content)
            return await run_in_threadpool(store.open_archive, temporary)
        finally:
            Path(temporary).unlink(missing_ok=True)

    @app.get("/api/projects/{project_id}")
    def project(project_id: str):
        return Response(store.project_payload(project_id), media_type="application/json")

    @app.post('/api/document-open-jobs/import')
    async def start_document_open(file: UploadFile = File(...)):
        return await run_in_threadpool(opening.start, file.filename, await uploaded(file))

    @app.get('/api/document-open-jobs/{identity}')
    def document_open_status(identity: str):
        return opening.get(identity)

    @app.delete('/api/document-open-jobs/{identity}')
    def cancel_document_open(identity: str):
        return opening.cancel(identity)

    @app.post('/api/document-open-jobs/{identity}/open')
    async def finish_document_open(identity: str):
        return JSONResponse(await run_in_threadpool(opening.commit, identity))

    @app.put("/api/projects/{project_id}")
    async def update(project_id: str, request: Request):
        with span('save.request-json'):
            data = await body(request)
        with operation(data.get('operationId')), span('save.request'):
            return await save_update(project_id, data)

    async def save_update(project_id: str, data):
        revision = data.get("expectedRevision")
        if not isinstance(revision, int) or isinstance(revision, bool):
            raise ValidationError("Every edit must include its expectedRevision integer.")
        source = data.get('project')
        if 'changes' in data:
            if source is not None: raise ValidationError('Choose a complete snapshot or incremental changes.')
            from .project_changes import apply_project_changes
            def update_changes():
                with span('save.base-read'):
                    current = store.get(project_id)
                if current['revision'] != revision:
                    raise ConflictError('A newer revision is already saved. Reload before applying this change.', current)
                with span('save.apply-changes'):
                    submitted = apply_project_changes(current, data['changes'],persistent=True)
                return submitted, store.update(project_id, submitted, revision,_base=current,_changes=data['changes'])
            source, saved = await run_in_threadpool(update_changes)
        else:
            saved = await run_in_threadpool(store.update, project_id, source, revision)
        if data.get('responseMode') == 'changes':
            from .save_changes import canonical_changes
            def corrections():
                with span('save.corrections'): return canonical_changes(source, saved)
            result = await run_in_threadpool(corrections)
            with span('save.response-json'): return JSONResponse(result)
        return JSONResponse(saved)

    @app.get("/api/projects/{project_id}/history")
    def history(project_id: str):
        return store.history_status(project_id)

    @app.post('/api/mail-merge/csv')
    async def mail_merge_csv(request: Request):
        from .mail_merge import read_csv
        data=await body(request)
        return await run_in_threadpool(read_csv,data.get('text'),data.get('delimiter',','))

    @app.post('/api/document-comparison')
    async def document_comparison(request: Request):
        from .document_comparison import compare_projects
        data=await body(request)
        if type(data.get('create',False)) is not bool:raise ValidationError('Choose preview or create comparison.')
        return await run_in_threadpool(compare_projects,store,data,data.get('create',False))

    @app.post('/api/projects/{project_id}/mail-merge')
    async def mail_merge_create(project_id: str, request: Request):
        from .mail_merge import create_documents
        return await run_in_threadpool(create_documents,store,project_id,await body(request))

    @app.get("/api/projects/{project_id}/versions")
    def versions(project_id: str):
        return store.versions(project_id)

    @app.post("/api/projects/{project_id}/versions/{sequence}/recover")
    def recover_version(project_id: str, sequence: int):
        return store.recover_version(project_id, sequence)

    @app.post("/api/projects/{project_id}/undo")
    def undo(project_id: str):
        return store.history_step(project_id, -1)

    @app.post("/api/projects/{project_id}/redo")
    def redo(project_id: str):
        return store.history_step(project_id, 1)

    @app.post("/api/projects/{project_id}/save")
    async def save(project_id: str, request: Request):
        data = await body(request)
        return {"path": str(await run_in_threadpool(store.save_archive, project_id, data.get("path")))}

    @app.get("/api/ideas")
    def ideas(q: str = "", category: str = "", projectId: str | None = None):
        extras = store.get(projectId)["ideas"] if projectId else []
        return {"ideas": language.search_ideas(q, category, extras)}

    @app.get("/api/lexicon")
    def lexicon(word: str = "", projectId: str | None = None):
        return language.lexicon(word, store.get(projectId) if projectId else None)

    @app.get("/api/complete")
    @app.get("/api/autocomplete")
    def complete(prefix: str = "", projectId: str | None = None, limit: int = 20):
        return {"suggestions": language.autocomplete(prefix, store.get(projectId) if projectId else None, limit)}

    @app.get("/api/language/capabilities")
    def language_capabilities():
        return language.capabilities()

    @app.post('/api/hyphenation')
    def hyphenate(payload: dict):
        from .hyphenation import break_words
        try:return break_words(payload)
        except ValueError as exc:raise HTTPException(status_code=422,detail=str(exc)) from exc

    @app.get("/api/proofreading/capabilities")
    def proofreading_capabilities():
        return proofreading.capabilities()

    @app.get("/api/proofreading/dictionary")
    def proofreading_dictionary():
        return {"words": proofreading.personal_words()}

    @app.put("/api/proofreading/dictionary")
    async def proofreading_save_dictionary(request: Request):
        data = await body(request)
        return {"words": await run_in_threadpool(proofreading.save_personal_words, data.get("words"))}

    @app.post("/api/proofreading/check")
    async def proofreading_check(request: Request):
        data = await body(request)
        def prepare():
            project = store.proofreading_context(data["projectId"]) if data.get("projectId") else None
            if "projectContext" in data:
                context = data["projectContext"]
                if not isinstance(context, dict) or set(context) != {"language", "dictionary", "ideas", "settings"}:
                    raise ValidationError("Invalid proofreading project context.")
                from .models import create_project
                candidate = create_project(template="blank")
                candidate.update({key: context[key] for key in ("language", "dictionary", "ideas")})
                if not isinstance(context["settings"], dict):
                    raise ValidationError("Invalid proofreading settings.")
                keys = {"customRules", "ignoredRules", "ignoredRuleIds", "rules", "longSentenceWords", "proofreadingDialect", "proofreadingStyle", "sentenceRevisionProfile"}
                if set(context["settings"]) - keys:
                    raise ValidationError("Invalid proofreading settings.")
                candidate["settings"].update(context["settings"])
                project = validate_project(candidate)
            return proofreading.start(data, project)
        return await run_in_threadpool(prepare)

    @app.get("/api/proofreading/jobs/{job_id}")
    def proofreading_job(job_id: str):
        return proofreading.get(job_id)

    @app.delete("/api/proofreading/jobs/{job_id}")
    def proofreading_cancel(job_id: str, finish_passage: bool = False):
        return proofreading.cancel(job_id, finish_passage=finish_passage)

    @app.get("/api/publishing/capabilities")
    def publishing_capabilities():
        return publication().capabilities()
    @app.post('/api/projects/{project_id}/plain-copy')
    def create_plain_copy(project_id: str):
        from .plain_text_workspaces import plain_copy
        return plain_copy(store, project_id)
    @app.get('/api/projects/{project_id}/txt-file-fingerprint')
    def txt_file_fingerprint(project_id: str):
        import hashlib
        import tempfile
        from .publishing import build_export
        project = store.get(project_id)
        if project.get('settings', {}).get('documentKind') != 'txt':
            raise HTTPException(422, 'Choose a TXT document.')
        from .plain_text_file import plain_project_bytes
        try:
            content = plain_project_bytes(project)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        if content is not None:
            return {'revision': project['revision'], 'digest': hashlib.sha256(content).hexdigest()}
        with tempfile.TemporaryDirectory(prefix='alder-txt-fingerprint-') as directory:
            try:
                result = build_export(project, 'txt', Path(directory))
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
            return {'revision': project['revision'], 'digest': hashlib.sha256(Path(result['path']).read_bytes()).hexdigest()}
    @app.post('/api/projects/{project_id}/txt-reopen')
    async def reopen_text_encoding(project_id: str, encoding: str, file: UploadFile = File(...)):
        from .plain_text_workspaces import reopen_text
        try:
            return await run_in_threadpool(reopen_text, store, project_id, await uploaded(file), encoding)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    @app.post('/api/text-files/prepare-replacement')
    async def prepare_text_file_replacement(request: Request):
        from .plain_text_edits import prepare_replacement
        try:
            return await run_in_threadpool(prepare_replacement, await body(request))
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.post("/api/analyze")
    async def analyze(request: Request):
        data = await body(request)
        p = store.get(data["projectId"]) if data.get("projectId") else None
        result = await run_in_threadpool(language.analyze, data.get("text", ""), p, data.get("rules"), data.get("ruleIds"))
        if p:
            result["sourceRevision"] = p["revision"]
        if "clipId" in data and p:
            c = next((c for c in p["clips"] if c["id"] == data["clipId"]), None)
            if c:
                result["clipRevision"] = c["revision"]
        return result

    @app.post("/api/transform")
    async def transform(request: Request):
        data = await body(request)
        return await run_in_threadpool(language.transform, data.get("text", ""), data.get("type", ""), data.get("settings"))

    @app.post("/api/projects/{project_id}/assets")
    async def upload_asset(project_id: str, file: UploadFile = File(...), register: bool = True):
        p = store.get(project_id)
        data = await uploaded(file)
        mime = file.content_type if file.content_type != 'application/octet-stream' else None
        asset = await run_in_threadpool(store.store_asset, project_id, file.filename or "asset", data, mime)
        if register:
            p["assets"].append(asset)
            updated = await run_in_threadpool(store.update, project_id, p, p["revision"])
            asset["projectRevision"] = updated["revision"]
        asset["url"] = f"/api/projects/{project_id}/assets/{asset['id']}"
        return asset

    @app.get("/api/projects/{project_id}/assets/{asset_id}")
    def get_asset(project_id: str, asset_id: str, crop: str | None = None):
        path, asset = store.asset_path(project_id, asset_id)
        trusted_image = asset.get("mime") in {"image/png", "image/jpeg", "image/webp", "image/gif"}
        if crop:
            from .image_crop import cached_crop, EDGES
            if not trusted_image:
                raise HTTPException(422, 'Only collected raster images can be cropped.')
            try:
                values = crop.split(',')
                if len(values) != 4:
                    raise ValueError('A crop needs four percentages.')
                cropped_path = cached_crop(path, dict(zip(EDGES, map(float, values))), store.data_dir / 'cache' / 'image-crops')
            except (ValueError, OSError) as exc:
                raise HTTPException(422, str(exc)) from exc
            return FileResponse(cropped_path, media_type='image/png' if cropped_path != path else asset['mime'], headers={'Content-Security-Policy': "sandbox; default-src 'none'"})
        return FileResponse(path, media_type=asset.get("mime", "application/octet-stream"), filename=asset["name"],
                            content_disposition_type="inline" if trusted_image else "attachment",
                            headers={"Content-Security-Policy": "sandbox; default-src 'none'"})

    @app.post("/api/projects/{project_id}/import")
    async def import_file(project_id: str, file: UploadFile = File(...)):
        p = store.get(project_id)
        content = await uploaded(file)
        suffix = Path(file.filename or "document.txt").suffix.lower()
        scratch = store.data_dir / "imports"
        scratch.mkdir(exist_ok=True)
        fd, file_path = tempfile.mkstemp(prefix="import-", suffix=suffix, dir=scratch)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(content)
            imported = await run_in_threadpool(publication().import_document, Path(file_path))
        except (ValueError, RuntimeError, BadZipFile, ParseError, KeyError) as exc:
            raise HTTPException(422, str(exc)) from exc
        finally:
            Path(file_path).unlink(missing_ok=True)
        if imported.get('chapters') and not p.get('book'):
            # Existing legacy prose remains in order when a structured book is
            # imported. Only the untouched blank-project placeholder is omitted.
            existing=publication().project_document(p)
            empty_placeholder=len(existing)==1 and len(existing[0]['blocks'])==1 and existing[0]['blocks'][0].get('type')=='paragraph' and not existing[0]['blocks'][0].get('content') and existing[0].get('title')=='Section 1'
            chapters=[] if empty_placeholder else [{'id':uid('chapter_'),'title':section.get('navigationTitle') or section.get('title') or 'Untitled chapter','role':section.get('role','chapter'),'matter':section.get('matter'),'showTitle':section.get('showTitle',True),'document':{'type':'doc','content':section['blocks'] or [{'type':'paragraph'}]},'include':True,'voiceId':None} for section in existing]
            p['book']={'version':1,'chapters':chapters}
        for asset in imported.get("assets", []):
            raw = base64.b64decode(asset["data"], validate=True)
            saved = await run_in_threadpool(store.store_asset, project_id, asset["name"], raw, asset.get("mime"), asset.get("id"))
            p["assets"].append(saved)
        if not p["tracks"]:
            p["tracks"].append({"id": uid("track_"), "name": "Imported", "role": "source", "color": "#96a5ff"})
        track = next((t for t in p["tracks"] if t.get("role") in {"reference", "source"}), p["tracks"][0])
        slot = max((c["slot"] for c in p["clips"] if c["trackId"] == track["id"]), default=-1) + 1
        clip_id = uid("clip_")
        p["clips"].append({"id": clip_id, "trackId": track["id"], "slot": slot,
                           "title": imported.get("title") or Path(file.filename).stem,
                           "document": imported.get("document") or text_document(imported.get("text", "")), "variants": [], "tags": ["imported"], **({"rawSource":imported["rawSource"], "rawFormat":imported["rawFormat"]} if imported.get("rawSource") else {})})
        if not p["sections"]:
            p["sections"].append({"id": uid("section_"), "title": "Imported text", "role": "chapter", "order": 0})
        section = p["sections"][-1]
        p["placements"].append({"id": uid("placement_"), "clipId": clip_id, "sectionId": section["id"],
                                "order": max((x["order"] for x in p["placements"] if x["sectionId"] == section["id"]), default=-1) + 1})
        p["lastImport"] = {"name": file.filename, "warnings": imported.get("warnings", []), "clipId": clip_id, "createdAt": now(), **({"pageSettings": imported["settings"]} if imported.get("settings") else {})}
        if imported.get('chapters'):p['lastImport']['bookStructure']=True
        if p.get("book"):
            if imported.get('chapters'):
                p['book']['chapters'].extend({**chapter,'id':uid('chapter_'),'include':True,'voiceId':None} for chapter in imported['chapters'])
            else:p["book"]["chapters"].append({"id": uid("chapter_"), "title": imported.get("title") or Path(file.filename).stem,
                "document": p["clips"][-1]["document"], "text": "", "include": True, "role": "chapter", "voiceId": None, **({"rawSource":imported["rawSource"], "rawFormat":imported["rawFormat"]} if imported.get("rawSource") else {})})
        return await run_in_threadpool(store.update, project_id, p, p["revision"])

    @app.get("/api/projects/{project_id}/preview", response_class=HTMLResponse)
    async def preview(project_id: str):
        p = store.get(project_id)
        html = await run_in_threadpool(publication().render_html, p, {"assetRoot": store.asset_dir(project_id)})
        return HTMLResponse(html, headers={"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data: 'self'; font-src data: 'self'; base-uri 'none'; frame-ancestors 'self' http://localhost:5173 http://127.0.0.1:5173 http://localhost:4173 http://127.0.0.1:4173 alder:"})

    @app.get("/api/speech/jobs/{job_id}/subtitles")
    async def reading_subtitles(job_id: str, format: str = "srt"):
        from .reading import subtitles
        job = speech.get_job(job_id)
        if job["status"] != "ready":
            raise ValidationError("Complete the narration before exporting timed text.")
        text = subtitles(job, format)
        return Response(text, media_type="text/plain; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="narration.{format}"'})

    @app.post("/api/projects/{project_id}/publication-layout")
    async def publication_layout(project_id: str, request: Request):
        from .publication_layout import prepare_layout
        data = await body(request)
        p = store.get(project_id)
        if data.get('project') is not None:
            from .models import validate_project
            p = validate_project(data['project'])
            if p['id'] != project_id: raise ValidationError('The layout snapshot belongs to another document.')
        options = dict(data.get('options') or {})
        options['assetRoot'] = store.asset_dir(project_id)
        try:
            import anyio
            import threading
            from .work_policy import background
            cancelled = threading.Event()
            async def observe_disconnect():
                while not cancelled.is_set():
                    if await request.is_disconnected():
                        cancelled.set()
                        return
                    await anyio.sleep(.05)
            def prepare():
                with background(work_policy, cancelled.is_set): return prepare_layout(p, options)
            observer = asyncio.create_task(observe_disconnect())
            try: layout = await run_in_threadpool(prepare)
            finally:
                observer.cancel()
                try: await observer
                except asyncio.CancelledError: pass
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        if data.get('ephemeral') is True: return layout
        export_id = uid('export_')
        directory = store.data_dir / 'exports' / export_id
        directory.mkdir(parents=True)
        manifest = {key: layout[key] for key in ('name', 'projectId', 'sourceRevision', 'sourceIdentity', 'warnings', 'chapterBlocks')}
        store._atomic_bytes(directory / 'layout.json', json.dumps(manifest, ensure_ascii=False).encode('utf-8'))
        return {**layout, 'id': export_id}

    @app.post("/api/exports/{export_id}/rendered-pdf")
    async def rendered_pdf(export_id: str, file: UploadFile = File(...), metadata: str = Form(...)):
        from .publication_layout import validate_rendered_pdf, validate_chapter_pages, output_name
        if not re.fullmatch(r'export_[a-f0-9]{32}', export_id):
            raise ValidationError('Invalid publication identity.')
        directory = store.data_dir / 'exports' / export_id
        if not (directory / 'layout.json').is_file(): raise KeyError('Publication snapshot does not exist.')
        manifest = json.loads((directory / 'layout.json').read_text('utf-8'))
        try:
            details = json.loads(metadata)
        except (ValueError, TypeError) as exc:
            raise ValidationError('Invalid publication metadata.') from exc
        if not isinstance(details, dict): raise ValidationError('Invalid publication metadata.')
        if details.get('sourceIdentity') != manifest['sourceIdentity']:
            raise ValidationError('The rendered document does not match its frozen publication snapshot.')
        data = await file.read(100 * 1024 * 1024 + 1)
        try:
            validation = await run_in_threadpool(validate_rendered_pdf, data, details.get('pages'), details.get('tagged') is True)
            chapter_pages = validate_chapter_pages(details.get('chapterPages'), manifest.get('chapterBlocks', []), details['pages'])
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        renderer_warnings = details.get('warnings', [])
        if not isinstance(renderer_warnings, list) or len(renderer_warnings) > 100 or any(not isinstance(w, str) or len(w) > 1000 for w in renderer_warnings):
            raise ValidationError('Invalid publication warnings.')
        manifest['warnings'] = list(dict.fromkeys([*manifest['warnings'], *renderer_warnings]))
        filename = output_name(manifest['name'])
        path = directory / filename
        if (directory / 'result.json').is_file():
            if path.read_bytes() == data:
                return json.loads((directory / 'result.json').read_text('utf-8'))
            raise HTTPException(409, 'This publication snapshot already has a verified PDF.')
        result = {**manifest, 'id': export_id, 'path': str(path.resolve()), 'filename': filename, 'mime': 'application/pdf',
                  'downloadUrl': f'/api/exports/{export_id}', 'validation': validation, 'chapterPages': chapter_pages}
        store._atomic_bytes(path, data)
        store._atomic_bytes(directory / 'result.json', json.dumps(result, ensure_ascii=False).encode('utf-8'))
        return result

    @app.post('/api/projects/{project_id}/export-jobs')
    async def start_export(project_id: str, request: Request):
        data = await body(request)
        return await run_in_threadpool(exports.start, project_id, data.get('format', 'txt'), data.get('options'), data.get('expectedRevision'))

    @app.get('/api/document-export-jobs/{identity}')
    def export_status(identity: str): return exports.get(identity)

    @app.delete('/api/document-export-jobs/{identity}')
    def cancel_export(identity: str): return exports.cancel(identity)

    @app.post('/api/document-export-jobs/{identity}/complete')
    def complete_export(identity: str): return exports.complete(identity)

    @app.post("/api/projects/{project_id}/export")
    async def export(project_id: str, request: Request):
        data = await body(request)
        p = store.get(project_id)
        if data.get('expectedRevision') is not None and data['expectedRevision'] != p['revision']:
            raise HTTPException(409, 'The document changed during export preparation. Export the current version again.')
        export_id = uid("export_")
        directory = store.data_dir / "exports" / export_id
        directory.mkdir(parents=True)
        options = dict(data.get("options") or {})
        options["assetRoot"] = store.asset_dir(project_id)
        try:
            result = await run_in_threadpool(publication().build_export, p, str(data.get("format", "txt")).lower(), directory, options)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(503, str(exc)) from exc
        path = Path(result["path"]).resolve()
        if not path.is_relative_to(directory.resolve()) or not path.is_file():
            raise HTTPException(500, "The export component returned an invalid file reference.")
        result.update({"id": export_id, "projectId": project_id, "sourceRevision": p["revision"], "downloadUrl": f"/api/exports/{export_id}"})
        store._atomic_bytes(directory / "result.json", json.dumps(result, default=str).encode("utf-8"))
        return result

    @app.post("/api/projects/{project_id}/definition-export")
    async def definition_export(project_id: str, request: Request):
        data = await body(request)
        p = store.get(project_id)
        entry = data.get("entry")
        if not isinstance(entry, dict):
            raise ValidationError("A definition card requires a dictionary entry.")
        export_id = uid("export_")
        directory = store.data_dir / "exports" / export_id
        directory.mkdir(parents=True)
        try:
            from .definition_cards import build_definition_export
            result = await run_in_threadpool(build_definition_export, entry, str(data.get("format", "png")).lower(), directory, data.get("options"))
        except ImportError as exc:
            raise HTTPException(503, "The definition-card component is unavailable in this build.") from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(503, str(exc)) from exc
        path = Path(result["path"]).resolve()
        if not path.is_relative_to(directory.resolve()) or not path.is_file():
            raise HTTPException(500, "The definition-card component returned an invalid file reference.")
        result.update({"id": export_id, "projectId": project_id, "sourceRevision": p["revision"], "downloadUrl": f"/api/exports/{export_id}"})
        store._atomic_bytes(directory / "result.json", json.dumps(result, default=str).encode("utf-8"))
        return result

    @app.get("/api/exports/{export_id}")
    def exported_file(export_id: str):
        if not re.fullmatch(r"export_[a-f0-9]{32}", export_id):
            raise KeyError("Export does not exist.")
        directory = (store.data_dir / "exports" / export_id).resolve()
        manifest = directory / "result.json"
        if not manifest.is_file():
            raise KeyError("Export does not exist.")
        result = json.loads(manifest.read_text("utf-8"))
        path = Path(result["path"]).resolve()
        if not path.is_relative_to(directory) or not path.is_file():
            raise KeyError("Export file is missing.")
        return FileResponse(path, media_type=result["mime"], filename=result["filename"])

    @app.post("/api/pronunciation/import")
    async def import_pronunciation(file: UploadFile = File(...)):
        from .pronunciation import import_rex
        if not (file.filename or "").lower().endswith(".rex"):
            raise HTTPException(422, "Choose a REX pronunciation dictionary.")
        try:
            return await run_in_threadpool(import_rex, await uploaded(file, 2 * 1024 * 1024), Path(file.filename).name)
        except (ValueError, UnicodeError) as exc: raise HTTPException(422, str(exc)) from exc

    @app.post("/api/pronunciation/editor")
    async def pronunciation_editor(request: Request):
        from .pronunciation import explain_pattern, replacement_parts
        data = await body(request)
        rule = data["rule"]
        if rule.get("syntax") != "rex":
            rule["syntax"] = "rex"
            rule["matchMode"] = "pattern" if rule.get("regex") else "whole"
            if rule.get("regex"):
                try:
                    rule["patternParts"] = explain_pattern(rule["word"])
                    replacement = re.sub(r"\\(?:g<(\d+)>|(\d+))", lambda m: "$"+(m[1] or m[2]), rule["spoken"])
                    rule["replacementParts"] = replacement_parts(replacement)
                except ValueError as exc: raise HTTPException(422,str(exc)) from exc
        return rule

    @app.post("/api/pronunciation/validate")
    async def validate_pronunciation(request: Request):
        from .pronunciation import validate_rule
        try: return validate_rule((await body(request))["rule"])
        except (ValueError, KeyError, TypeError) as exc: raise HTTPException(422, str(exc)) from exc

    @app.post("/api/pronunciation/preview")
    async def preview_pronunciation(request: Request):
        from .pronunciation import validate_rule
        from .speech import pronunciation_projection
        data = await body(request)
        try:
            text = data.get("text", "")
            if not isinstance(text,str) or len(text)>10000: raise ValueError("Test up to 10,000 characters.")
            rules = data.get("rules", [])
            for rule in rules: validate_rule(rule)
            spoken, mappings = await run_in_threadpool(pronunciation_projection, text, rules, data.get("voiceId", "default"))
            return {"spoken":spoken,"mappings":mappings}
        except (ValueError, KeyError, TypeError) as exc: raise HTTPException(422, str(exc)) from exc

    @app.get("/api/projects/{project_id}/pronunciation/rex")
    def export_pronunciation(project_id: str, dictionary: str = ""):
        from .pronunciation import export_rex
        rules = store.get(project_id)["pronunciation"]
        if dictionary: rules = [r for r in rules if r.get("dictionary", "My Rules") == dictionary]
        return Response(export_rex(rules), media_type="text/plain; charset=utf-8", headers={"Content-Disposition":'attachment; filename="pronunciation.rex"'})

    @app.post("/api/projects/{project_id}/pronunciation/test")
    async def test_pronunciation(project_id: str, request: Request):
        from .pronunciation import validate_rule
        data = await body(request)
        try:
            project = store.get(project_id)
            rules = data.get("rules", [])
            for rule in rules: validate_rule(rule)
            project["pronunciation"] = rules
            # Explicit audition rules are already selected by the editor, including
            # single-rule previews of dictionaries disabled for normal narration.
            project.setdefault("settings", {})["disabledPronunciationDictionaries"] = []
            text = data.get("text", "")
            if not isinstance(text,str) or not text.strip() or len(text)>1000: raise ValueError("Test between 1 and 1,000 characters.")
            return await run_in_threadpool(speech_service().submit, project, {"scope":"selection", "text":text,"voiceId":data.get("voiceId","default"),"format":"wav"})
        except (ValueError, KeyError, TypeError) as exc: raise HTTPException(422, str(exc)) from exc

    @app.get("/api/speech/capabilities")
    def speech_capabilities():
        try:
            return speech_service().capabilities()
        except HTTPException as exc:
            return {"available": False, "message": exc.detail}

    @app.get("/api/speech/voices")
    def voices(includeRemoved: bool = False, refresh: bool = False):
        service = speech_service()
        rows = service.voices(include_removed=includeRemoved, refresh=refresh)
        from .system_voices import status
        return {"voices": rows, "providers": status()}

    @app.put("/api/speech/voices/{voice_id}")
    async def update_voice(voice_id: str, request: Request):
        data = await body(request)
        try:
            return await run_in_threadpool(speech_service().update_voice, voice_id, name=data.get("name"), removed=data.get("removed"))
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.delete("/api/speech/voices/{voice_id}")
    async def remove_voice(voice_id: str):
        try:
            return await run_in_threadpool(speech_service().update_voice, voice_id, removed=True)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.post("/api/speech/voices")
    async def add_voice(file: UploadFile = File(...), name: str = Form("Reference voice")):
        content = await uploaded(file, 32 * 1024 * 1024)
        suffix = Path(file.filename or "reference.wav").suffix.lower()
        if suffix not in {".wav", ".mp3", ".flac", ".ogg", ".m4a"}:
            raise ValidationError("Choose a WAV, MP3, FLAC, OGG, or M4A voice reference.")
        fd, filename = tempfile.mkstemp(prefix="alder-voice-", suffix=suffix)
        try:
            with os.fdopen(fd, "wb") as out:
                out.write(content)
            return await run_in_threadpool(speech_service().add_voice, Path(filename), name)
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(422, str(exc)) from exc
        finally:
            Path(filename).unlink(missing_ok=True)

    @app.post("/api/projects/{project_id}/speech")
    async def submit_speech(project_id: str, request: Request):
        data = await body(request)
        try:
            return await run_in_threadpool(speech_service().submit, store.get(project_id), data)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(503, str(exc)) from exc

    @app.get("/api/projects/{project_id}/speech")
    def speech_jobs(project_id: str, summary: bool=False):
        p = store.get(project_id)
        jobs = speech_service().list_jobs(project_id, **({'summaries':True} if summary else {}))
        for job in jobs:
            job["stale"] = job.get("sourceRevision") != p["revision"]
        return {"jobs": jobs}

    @app.post("/api/speech/prepare")
    async def prepare_speech(request: Request):
        data = await body(request)
        try:
            return await run_in_threadpool(speech_service().prepare, data.get("voiceId", "default"))
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(503, str(exc)) from exc

    @app.post("/api/browser-speech")
    async def browser_speech(request: Request):
        if not token:
            raise HTTPException(403, "Browser reading requires the desktop connection.")
        data = await body(request)
        text, voice = data.get("text"), data.get("voiceId")
        if (not isinstance(text, str) or not text.strip() or len(text) > 16000
                or not isinstance(voice, str) or not 1 <= len(voice) <= 180):
            raise ValidationError("Choose an available voice and a passage up to 16,000 characters.")
        try:
            return await run_in_threadpool(
                speech_service().submit,
                {"id": "browser-reader", "revision": 0},
                {"text": text, "voiceId": voice, "scope": "selection", "format": "wav",
                 "interactive": True, "_browserReader": True},
            )
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.delete("/api/browser-speech/{job_id}")
    def close_browser_speech(job_id: str):
        if not token:
            raise HTTPException(403, "Browser reading requires the desktop connection.")
        speech_service().close_browser_reading(job_id)
        return {"ok": True}

    @app.get("/api/speech/jobs/{job_id}/events")
    async def speech_events(job_id: str, after: int = Query(0, ge=0), wait: float = Query(20, ge=0, le=20)):
        return await run_in_threadpool(speech_service().events, job_id, after, wait)

    @app.post("/api/speech/jobs/{job_id}/demand")
    async def speech_demand(job_id: str, request: Request):
        data = await body(request)
        try:
            return speech_service().demand(job_id, data)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.get("/api/speech/jobs/{job_id}")
    def speech_job(job_id: str):
        return speech_service().get_job(job_id)

    @app.post("/api/speech/jobs/{job_id}/cancel")
    def cancel_speech(job_id: str):
        return speech_service().cancel(job_id)

    @app.post("/api/speech/jobs/{job_id}/resume")
    def resume_speech(job_id: str):
        try:
            return speech_service().resume(job_id)
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(409, str(exc)) from exc

    @app.post("/api/speech/jobs/{job_id}/review")
    def review_speech(job_id: str, body: dict):
        try:
            return speech_service().review(job_id, body)
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(409, str(exc)) from exc

    @app.get("/api/speech/jobs/{job_id}/audio")
    def speech_audio(job_id: str):
        path = speech_service().audio_path(job_id)
        return FileResponse(path, media_type=mimetypes.guess_type(path.name)[0] or "application/octet-stream", filename=path.name, content_disposition_type="inline")

    @app.get("/api/speech/jobs/{job_id}/chunks/{chunk_id}")
    def speech_chunk(job_id: str, chunk_id: str):
        path = speech_service().audio_path(job_id, chunk_id)
        return FileResponse(path, media_type="audio/wav", filename=path.name, content_disposition_type="inline")

    return app


app = create_app()
